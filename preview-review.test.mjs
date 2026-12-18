import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {ticketStore} from './lib/tickets.mjs';
import {createHandler} from './api/index.mjs';

test('reviewer HTTP entry is preview-only and creates, routes, resolves real SQLite fixture tickets',async t=>{
 const host='fake-csm-review.vercel.app', key=Buffer.alloc(32,7), now=Math.floor(Date.now()/1000);
 const member=(tenant,role)=>({tenantId:'fixture-'+tenant,principalId:'fixture-'+role,role});
 const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'review/private-ticket-queue',CSM_PREVIEW_TICKETS:'1',CSM_PREVIEW_HOST:host,CSM_REVIEWER_KEY:key.toString('base64url'),CSM_REVIEWER_MEMBERS:JSON.stringify({'fixture-c':member('atlas','customer'),'fixture-a':member('atlas','agent'),'fixture-b':member('beacon','agent')})};
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(readFileSync(new URL('./migrations/0001_csm_tickets.sql',import.meta.url),'utf8'));
 db.exec("INSERT INTO csm_tenants VALUES('fixture-atlas'),('fixture-beacon');INSERT INTO csm_memberships VALUES('fixture-atlas','fixture-customer','customer',1),('fixture-atlas','fixture-agent','agent',1),('fixture-beacon','fixture-agent','agent',1)");
 const store=ticketStore({execute:({sql,args})=>{const s=db.prepare(sql);return sql.startsWith('SELECT')?{rows:s.all(args)}:{rowsAffected:s.run(args).changes};}});
 const server=createServer(createHandler({env,makeStore:()=>store}));await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const sign=(sub,patch={},k=key)=>{const p=encode({alg:'HS256',typ:'JWT'})+'.'+encode({iss:'arrow-csm-review',aud:'arrow-csm-preview-tickets',sub,iat:now-1,exp:now+60,...patch});return p+'.'+createHmac('sha256',k).update(p).digest('base64url');};
 const post=(token,x,hostname=host,path='/preview/tickets',method='POST',origin)=>new Promise((resolve,reject)=>{
  const body=JSON.stringify(x);
  const r=request({hostname:'127.0.0.1',port:server.address().port,path,method,headers:{host:hostname,...(origin?{origin}:{}),'content-type':'application/json','content-length':Buffer.byteLength(body),...(token?{authorization:'Bearer '+token}:{})}},res=>{
   const out=[];res.on('data',x=>out.push(x));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:out.length?JSON.parse(Buffer.concat(out)).valueOf():null}));
  });r.on('error',reject);r.end(body);
 });
 const input={action:'submit',requestKey:'new',category:'billing',subject:'Fictional request',body:'Test only'};
 const c=sign('fixture-c',{tenantId:'fixture-beacon',role:'agent'}),a=sign('fixture-a'),b=sign('fixture-b');
 env.VERCEL_ENV='production';assert.equal((await post(c,input,host,'/api/index?path=preview-tickets')).status,404);env.VERCEL_ENV='preview';
 env.VERCEL_GIT_COMMIT_REF='main';assert.equal((await post(c,input)).status,404);env.VERCEL_GIT_COMMIT_REF='review/private-ticket-queue';
 env.VERCEL_GIT_COMMIT_REF='review/durable-ticket-store';assert.equal((await post(c,{action:'list'})).status,404);env.VERCEL_GIT_COMMIT_REF='review/private-ticket-queue';
 env.CSM_PREVIEW_TICKETS='0';assert.equal((await post(c,input)).status,404);env.CSM_PREVIEW_TICKETS='1';
 assert.equal((await post(c,input,'other.vercel.app')).status,404);
 for(const bad of [null,sign('fixture-unknown'),sign('fixture-c',{exp:now-1}),sign('fixture-c',{exp:now+301}),sign('fixture-c',{aud:'other'}),sign('fixture-c',{},Buffer.alloc(32,4))])assert.equal((await post(bad,input)).status,401);
 assert.equal((await post(c,{...input,tenantId:'fixture-beacon'})).status,400);
 assert.equal((await post(a,input)).status,403);
 assert.equal((await post(c,{...input,body:'x'.repeat(8500)})).status,400);
 assert.equal((await post(null,{action:'list'})).status,401);
 assert.equal((await post(a,{action:'list'})).status,400);
 assert.equal((await post(c,{action:'list',tenantId:'fixture-beacon'})).status,400);
 for(const path of ['/preview/tickets','/api/index?path=preview-tickets']){
  const options=await post(c,null,host,path,'OPTIONS');
  assert.equal(options.status,405);assert.equal(options.headers.allow,'POST');
  assert.equal(options.headers['cache-control'],'no-store');
  assert.equal(options.headers['access-control-allow-origin'],undefined);
  const head=await post(c,null,host,path,'HEAD');
  assert.equal(head.status,405);assert.equal(head.headers.allow,'POST');assert.equal(head.body,null);
  const cross=await post(c,input,host,path,'POST','https://unrelated.example');
  assert.equal(cross.status,403);assert.equal(cross.headers['access-control-allow-origin'],undefined);
 }
 assert.equal(db.prepare('SELECT count(*) AS total FROM csm_tickets').get().total,0);
 const result=await post(c,input,host,'/api/index?path=preview-tickets','POST','https://'+host);assert.equal(result.status,201);const ticketId=result.body.ticketId;
 assert.equal((await post(c,input)).body.ticketId,ticketId);
 assert.equal((await post(c,{action:'list'})).body.tickets[0].ticket_id,ticketId);
 assert.equal((await post(a,{action:'list',category:'billing'})).body.tickets[0].ticket_id,ticketId);
 assert.deepEqual((await post(b,{action:'list',category:'billing'})).body.tickets,[]);
 assert.equal((await post(b,{action:'read',ticketId})).status,404);
 assert.equal((await post(b,{action:'claim',ticketId})).status,404);
 assert.equal((await post(a,{action:'claim',ticketId})).status,200);
 assert.deepEqual((await post(a,{action:'list',category:'billing'})).body.tickets,[]);
 assert.equal((await post(a,{action:'resolve',ticketId,note:'Fictional outcome'})).status,200);
 assert.equal((await post(c,{action:'read',ticketId},host,'/api/index?path=preview-tickets')).body.ticket.resolution,'Fictional outcome');
});
