import assert from 'node:assert/strict';
import {createHmac,randomBytes} from 'node:crypto';
import {createServer,request as httpRequest} from 'node:http';
import {createHandler} from '../api/index.mjs';
import {STAGE} from './stage-migrate.mjs';

const origin=STAGE.replace('libsql:', 'https:');
const path=origin+'/v2/pipeline';
const databaseHost=new URL(origin).hostname;
const productionHost=databaseHost.replace('arrow-csm-staging-', 'arrow-csm-');
const previewHost='arrow-csm-ticket-check.vercel.app';
const counts='SELECT (SELECT count(*) FROM csm_tenants), (SELECT count(*) FROM csm_memberships), (SELECT count(*) FROM csm_tickets), (SELECT count(*) FROM csm_ticket_history)';
const stmt=sql=>({type:'execute',stmt:{sql}});
const row=entry=>entry?.result?.rows?.[0]?.map(cell=>cell.value);
const empty=result=>row(result)?.join(',')==='0,0,0,0';
const summary='Staging ticket HTTP workflow passed; roles, tenant separation, and audit verified; all four tables empty after rollback.';

export async function checkHostedTicket({env=process.env,request=fetch}={}){
 if(env.VERCEL!=='1'||env.VERCEL_ENV!=='preview'||env.VERCEL_GIT_COMMIT_REF!=='ops/csm-staging-ticket-check'||!/^[A-Za-z0-9._-]{20,}$/.test(env.CSM_ONEOFF_TICKET_TOKEN??''))throw Error('Staging ticket check is not authorized.');
 const token=env.CSM_ONEOFF_TICKET_TOKEN;
 let baton,server,passed=false;
 async function pipe(requests){
  const closing=requests.at(-1)?.type==='close';
  const response=await request(path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(4500),body:JSON.stringify({baton,requests})});
  if(!response.ok)throw Error('Staging transport rejected the request.');
  const p=await response.json();
  if(typeof p.baton==='string'&&p.baton)baton=p.baton;
  if(p.base_url!=null&&![origin,origin+'/'].includes(p.base_url))throw Error('Unexpected provider host.');
  if(closing?p.baton!=null:!p.baton)throw Error('Unexpected transaction continuity.');
  if(!Array.isArray(p.results)||p.results.length!==requests.length||p.results.some((r,i)=>r?.type!=='ok'||r.response?.type!==requests[i].type))throw Error('Staging SQL operation rejected.');
  if(closing)baton=undefined;
  return p.results;
 }
 // Preserve the real adapter's statement and result handling. Only its
 // per-call connection close is virtualized so test rows stay uncommitted.
 async function transactionTransport(url,options){
  if(String(url)!==path||options?.headers?.authorization!=='Bearer '+token||!baton)throw Error('Unexpected adapter transport.');
  const q=JSON.parse(options.body)?.requests;
  if(q?.length!==3||q[0]?.type!=='execute'||q[0]?.stmt?.sql!=='PRAGMA foreign_keys = ON'||q[1]?.type!=='execute'||q[2]?.type!=='close')throw Error('Unexpected adapter pipeline.');
  const results=await pipe(q.slice(0,2));
  return Response.json({results:[...results,{type:'ok',response:{type:'close'}}]});
 }
 const close={type:'close'};
 try{
  const [,fk,,before]=await pipe(['PRAGMA foreign_keys = ON','PRAGMA foreign_keys','BEGIN IMMEDIATE',counts].map(stmt));
  if(row(fk.response)?.[0]!=='1'||!empty(before.response))throw Error('Refused staging database with records or without foreign keys.');
  const run=randomBytes(10).toString('hex');
  const member=(company,role)=>({tenantId:'fixture-'+run+'-'+company,principalId:'fixture-'+role,role});
  const members={'fixture-customer':member('one','customer'),'fixture-agent':member('one','agent'),'fixture-other':member('two','agent')};
  const [c,a,b]=Object.values(members);
  const q=s=>"'"+s+"'"; // values exclusively from random hex and fixed fixture labels
  await pipe([stmt('INSERT INTO csm_tenants VALUES('+q(c.tenantId)+'),('+q(b.tenantId)+')'),
   stmt('INSERT INTO csm_memberships VALUES '+[c,a,b].map(x=>'('+[x.tenantId,x.principalId,x.role].map(q).join(',')+',1)').join(','))]);
  const key=randomBytes(32);
  const handler=createHandler({env:{VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'review/durable-ticket-store',
    CSM_PREVIEW_TICKETS:'1',CSM_PREVIEW_HOST:previewHost,CSM_REVIEWER_KEY:key.toString('base64url'),
    CSM_REVIEWER_MEMBERS:JSON.stringify(members),CSM_STAGE_WRITES:'1',CSM_STAGE_TURSO_URL:STAGE,
    CSM_STAGE_TURSO_HOST:databaseHost,CSM_PRODUCTION_TURSO_HOST:productionHost,CSM_STAGE_TURSO_TOKEN:token},
    request:transactionTransport});
  server=createServer(handler);
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
  function sign(sub){
   const iat=Math.floor(Date.now()/1000);
   const p=b64({alg:'HS256',typ:'JWT'})+'.'+b64({iss:'arrow-csm-review',aud:'arrow-csm-preview-tickets',sub,iat,exp:iat+60});
   return p+'.'+createHmac('sha256',key).update(p).digest('base64url');
  }
  const post=(sub,data)=>new Promise((resolve,reject)=>{
   const body=JSON.stringify(data);
   const req=httpRequest({hostname:'127.0.0.1',port:server.address().port,method:'POST',path:'/preview/tickets',
    headers:{host:previewHost,'content-type':'application/json','content-length':Buffer.byteLength(body),
    ...(sub?{authorization:'Bearer '+sign(sub)}:{})}},res=>{
     let text='';res.setEncoding('utf8');res.on('data',chunk=>text+=chunk);
     res.on('end',()=>{try{resolve([res.statusCode,JSON.parse(text)]);}catch{reject(Error('Non-JSON reviewer response.'));}});
    });req.on('error',reject);req.setTimeout(6000,()=>req.destroy(Error('Reviewer request timeout.')));req.end(body);
  });
  const input={action:'submit',requestKey:'check-'+run,category:'technical',subject:'Synthetic preview smoke test',body:'Fictional QA input'};
  assert.equal((await post(null,input))[0],401);
  assert.equal((await post('fixture-agent',input))[0],403);
  const [status,{ticketId}]=await post('fixture-customer',input);
  assert.equal(status,201);assert.match(ticketId,/^[a-zA-Z0-9-]+$/);
  assert.equal((await post('fixture-customer',input))[1].ticketId,ticketId);
  assert.equal((await post('fixture-other',{action:'read',ticketId}))[0],404);
  assert.equal((await post('fixture-other',{action:'claim',ticketId}))[0],404);
  assert.equal((await post('fixture-agent',{action:'claim',ticketId}))[0],200);
  assert.equal((await post('fixture-agent',{action:'resolve',ticketId,note:'Fictional test resolution'}))[0],200);
  const [readStatus, read]=await post('fixture-customer',{action:'read',ticketId});
  assert.equal(readStatus,200);assert.equal(read.ticket.resolution,'Fictional test resolution');
  const [audit]=await pipe([stmt("SELECT group_concat(event, ',') FROM (SELECT event FROM csm_ticket_history ORDER BY CASE event WHEN 'open' THEN 1 WHEN 'claimed' THEN 2 ELSE 3 END)")]);
  if(row(audit.response)?.[0]!=='open,claimed,resolved')throw Error('Expected three audit transitions.');
  passed=true;
 }finally{
  if(server?.listening)await new Promise(r=>server.close(r));
  if(baton)await pipe([stmt('ROLLBACK'),close]);
 }
 if(!passed)throw Error('Staging ticket check incomplete.');
 const [after]=await pipe([stmt(counts),close]);
 if(!empty(after.response))throw Error('Staging rollback could not be verified.');
 return summary;
}
