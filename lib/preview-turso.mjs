import {ticketStore} from './tickets.mjs';

function endpoint(env){
 if(env.VERCEL_ENV!=='preview'||env.CSM_STAGE_WRITES!=='1')return null;
 try{
  const url=new URL(env.CSM_STAGE_TURSO_URL.replace(/^libsql:\/\//,'https://'));
  const production=env.CSM_PRODUCTION_TURSO_HOST?.toLowerCase();
  const expected=env.CSM_STAGE_TURSO_HOST?.toLowerCase();
  if(!production||!/^([a-z0-9-]+\.)+turso\.io$/.test(production)||
     !expected||!/^arrow-csm-staging-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.turso\.io$/.test(expected)||url.hostname!==expected||
     url.hostname===production||url.protocol!=='https:'||
     url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash||
     !env.CSM_STAGE_TURSO_TOKEN)return null;
  return new URL('/v2/pipeline',url);
 }catch{return null;}
}

function decode(v){
 if(v?.type==='null')return null;
 if(v?.type==='text'&&typeof v.value==='string')return v.value;
 throw Error('Invalid ticket data');
}

// Not a request handler. Requires a trusted server-created session when used by an eventual preview route.
export function previewTicketStore({env=process.env,request=fetch}={}){
 const url=endpoint(env);
 if(!url)return null;
 return ticketStore({async execute({sql,args,maxRows=1}){
  try {
   if(maxRows!==1&&maxRows!==21)throw Error('Invalid ticket limit');
   const named_args=Object.entries(args).map(([name,value])=>({name,value:{type:'text',value}}));
   const requests=[
    {type:'execute',stmt:{sql:'PRAGMA foreign_keys = ON'}},
    {type:'execute',stmt:{sql,named_args}},
    {type:'close'}
   ];
   const response=await request(url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+env.CSM_STAGE_TURSO_TOKEN},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3500),body:JSON.stringify({requests})});
   if(!response.ok)throw Error('Provider request failed');
   const results=(await response.json()).results;
   if(!Array.isArray(results)||results.length!==3||results.some(item=>item.type!=='ok')||results[0].response?.type!=='execute'||results[1].response?.type!=='execute'||results[2].response?.type!=='close')throw Error('Provider pipeline failed');
   const result=results[1].response.result;
   if(!Array.isArray(result?.cols)||!Array.isArray(result?.rows)||result.rows.length>maxRows||!Number.isInteger(result.affected_row_count)||result.affected_row_count<0||result.affected_row_count>1)throw Error('Invalid provider result');
   const allowed=new Set(['ticket_id','category','subject','body','state','resolution','assignee_id','created_at']);
   const columns=result.cols.map(c=>c.name);
   if(columns.some(c=>!allowed.has(c))||new Set(columns).size!==columns.length)throw Error('Unexpected ticket fields');
   const rows=result.rows.map(row=>{
    if(!Array.isArray(row)||row.length!==columns.length)throw Error('Unexpected row');
    return Object.fromEntries(columns.map((column,i)=>[column,decode(row[i])]));
   });
   return {rowsAffected:result.affected_row_count,rows};
  }catch {
   throw Error('Ticket storage unavailable');
  }
 }});
}
