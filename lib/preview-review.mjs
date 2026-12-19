import {createHmac,timingSafeEqual} from 'node:crypto';
import {previewTicketStore} from './preview-turso.mjs';
const fixture=s=>typeof s==='string'&&/^fixture-[a-z0-9-]{1,70}$/.test(s);
const own=(x,k)=>Object.hasOwn(x,k);
function identity(header,env,now){
 try{
  if(typeof header!=='string'||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(header)||header.length>1500||!/^[A-Za-z0-9_-]{43}$/.test(env.CSM_REVIEWER_KEY??''))return null;
  const [h,p,s]=header.slice(7).split('.');
  const key=Buffer.from(env.CSM_REVIEWER_KEY,'base64url'), supplied=Buffer.from(s,'base64url');
  if(key.toString('base64url')!==env.CSM_REVIEWER_KEY||supplied.toString('base64url')!==s||!timingSafeEqual(supplied,createHmac('sha256',key).update(h+'.'+p).digest()))return null;
  const meta=JSON.parse(Buffer.from(h,'base64url')), claim=JSON.parse(Buffer.from(p,'base64url'));
  if(meta.alg!=='HS256'||meta.typ!=='JWT'||claim.iss!=='arrow-csm-review'||claim.aud!=='arrow-csm-preview-tickets'||!fixture(claim.sub)||!Number.isInteger(claim.iat)||!Number.isInteger(claim.exp)||claim.iat>now||claim.exp<=now||claim.exp-claim.iat>300)return null;
  const map=JSON.parse(env.CSM_REVIEWER_MEMBERS);
  if(!map||typeof map!=='object'||Array.isArray(map)||!own(map,claim.sub))return null;
  const m=map[claim.sub];
  return fixture(m?.tenantId)&&fixture(m?.principalId)&&['customer','agent'].includes(m?.role)?{tenantId:m.tenantId,principalId:m.principalId,role:m.role}:null;
 }catch{return null;}
}
async function json(req){
 if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']??''))throw Error('type');
 if(req.body!==undefined){const raw=typeof req.body==='string'?req.body:JSON.stringify(req.body);if(Buffer.byteLength(raw)>8192)throw Error('size');return JSON.parse(raw);}
 let n=0;const buf=[];
 for await(const chunk of req){const bytes=Buffer.from(chunk);n+=bytes.length;if(n>8192)throw Error('size');buf.push(bytes);}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(buf)));
}
const actionKeys={list:['action','category','cursor','queue'],read:['action','ticketId'],submit:['action','requestKey','category','subject','body'],claim:['action','ticketId'],resolve:['action','ticketId','note']};
export async function previewReview(req,{env=process.env,request=fetch,makeStore=previewTicketStore}={}){
 const host=env.CSM_PREVIEW_HOST;
 if(env.VERCEL_ENV!=='preview'||env.VERCEL_GIT_COMMIT_REF!=='review/private-ticket-queue'||env.CSM_PREVIEW_TICKETS!=='1'||!(/^[a-z0-9-]+\.vercel\.app$/).test(host??'')||req.headers.host!==host)return [404,{status:'unavailable'}];
 const caller=identity(req.headers.authorization,env,Math.floor(Date.now()/1000));
 if(!caller)return [401,{status:'unauthorized'}];
 if(req.method!=='POST')return [405,{status:'method_not_allowed'}];
 if(req.headers.origin&&req.headers.origin!=='https://'+host)return [403,{status:'forbidden'}];
 let x;try{x=await json(req);}catch{return [400,{status:'invalid'}];}
 if(!x||typeof x!=='object'||Array.isArray(x)||typeof x.action!=='string'||!own(actionKeys,x.action)||Object.keys(x).some(k=>!actionKeys[x.action].includes(k)))return [400,{status:'invalid'}];
 if(!['read','list'].includes(x.action)&&caller.role!==(x.action==='submit'?'customer':'agent'))return [403,{status:'forbidden'}];
 try{
  const store=makeStore({env,request});
  if(!store)return [503,{status:'unavailable'}];
  if(x.action==='list'){const list=await store.list(caller,x);return [list.status==='listed'?200:list.status==='invalid'?400:404,list];}
  if(x.action==='read'){const ticket=await store.read(caller,x.ticketId);return ticket?[200,{status:'found',ticket}]:[404,{status:'unavailable'}];}
  const result= x.action==='submit'?await store.submit(caller,x):x.action==='claim'?await store.claim(caller,x.ticketId):await store.resolve(caller,x.ticketId,x.note);
  return [{created:201,existing:200,claimed:200,resolved:200,invalid:400,conflict:409,unavailable:404}[result.status],result];
 }catch{return [503,{status:'unavailable'}];}
}
