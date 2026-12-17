import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHandler} from './api/index.mjs';
const response=result=>new Response(JSON.stringify(result),{status:200,headers:{'Content-Type':'application/json'}});
const ok={results:[{type:'ok',response:{type:'execute',result:{rows:[[{type:'integer',value:'1'}]]}}},{type:'ok',response:{type:'close'}}]};
test('readiness is private, fail-closed and issues only SELECT 1',async t=>{
 const env={CSM_READINESS_TOKEN:'fake-csm-health-token-01234567890123',TURSO_DATABASE_URL:'libsql://mock-db.turso.io',TURSO_AUTH_TOKEN:'fake-db-token'};
 let count=0;let state='ok';
 const api=createHandler({env,request:async (where,data)=>{
  count+=1;assert.equal(where.href,'https://mock-db.turso.io/v2/pipeline');assert.equal(data.method,'POST');assert.equal(data.redirect,'error');assert.equal(data.headers.authorization,'Bearer fake-db-token');
  assert.deepEqual(JSON.parse(data.body),{requests:[{type:'execute',stmt:{sql:'SELECT 1'}},{type:'close'}]});
  if(state==='error')return response({results:[{type:'error',error:{message:'Sensitive vendor details'}}]});
  if(state==='denied')return new Response('Sensitive vendor details',{status:401});
  if(state==='fail')throw Error('Sensitive connection failure');
  return response(ok);
 }});
 const server=createServer(api);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const base='http://127.0.0.1:'+server.address().port;
 const get=(path,token)=>fetch(base+path,{headers:token?{authorization:'Bearer '+token}:{}});
 assert.equal((await get('/readyz')).status,404);
 assert.equal((await get('/api/index?path=readyz','invalid')).status,404);
 assert.equal((await get('/healthz')).status,200);
 assert.equal(count,0);
 for(const path of ['/readyz','/api/index?path=readyz']){
 const res=await get(path,env.CSM_READINESS_TOKEN);assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');assert.deepEqual(await res.json(),{status:'ready'});
 }
 for(const failure of ['error','denied','fail']){
 state=failure;const res=await get('/readyz',env.CSM_READINESS_TOKEN);assert.equal(res.status,503);assert.equal(await res.text(),'{"status":"not_ready"}');
 }
 const before=count;env.TURSO_DATABASE_URL='https://mock-db.turso.io.evil.invalid';
 assert.equal((await get('/readyz',env.CSM_READINESS_TOKEN)).status,503);assert.equal(count,before);
 delete env.TURSO_AUTH_TOKEN;assert.equal((await get('/readyz',env.CSM_READINESS_TOKEN)).status,503);assert.equal(count,before);
});
