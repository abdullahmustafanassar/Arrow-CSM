import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {previewTicketStore} from './lib/preview-turso.mjs';
const subject='Synthetic billing question';
const fixture={requestKey:'same-request',category:'billing',subject,body:'Fictional record'};
const env={VERCEL_ENV:'preview',CSM_STAGE_WRITES:'1',CSM_STAGE_TURSO_URL:'libsql://arrow-csm-staging-celestial-gemini-tptxf5.aws-eu-central-1.turso.io',CSM_STAGE_TURSO_HOST:'arrow-csm-staging-celestial-gemini-tptxf5.aws-eu-central-1.turso.io',CSM_PRODUCTION_TURSO_HOST:'arrow-csm-fictional.turso.io',CSM_STAGE_TURSO_TOKEN:'sample-test-token'};
const c={tenantId:'a',principalId:'customer'},a={tenantId:'a',principalId:'agent'},b={tenantId:'b',principalId:'agent'};
test('production, missing opt-in, wrong host, and production database never construct a writer',()=>{
 for (const patch of [{VERCEL_ENV:'production'},{VERCEL_ENV:'development'},{CSM_STAGE_WRITES:'0'},{CSM_STAGE_TURSO_URL:'libsql://arrow-csm-fictional.turso.io'},{CSM_PRODUCTION_TURSO_HOST:'arrow-csm-staging-celestial-gemini-tptxf5.aws-eu-central-1.turso.io'},{CSM_STAGE_TURSO_URL:'https://arrow-csm-staging-other.aws-eu-central-1.turso.io'},{CSM_STAGE_TURSO_HOST:''},{CSM_STAGE_TURSO_URL:'https://arrow-csm-staging-fictional.turso.io.evil.invalid'},{CSM_STAGE_TURSO_TOKEN:''},{CSM_PRODUCTION_TURSO_HOST:''}]){
  assert.equal(previewTicketStore({env:{...env,...patch},request:()=>assert.fail('network called')}),null);
 }
});
test('closest staging entry point runs ticket lifecycle through Turso protocol mock and SQLite',async t=>{
 const database=new DatabaseSync(':memory:');t.after(()=>database.close());database.exec(readFileSync(new URL('./migrations/0001_csm_tickets.sql',import.meta.url),'utf8'));
 database.exec("INSERT INTO csm_tenants VALUES('a'),('b');INSERT INTO csm_memberships VALUES('a','customer','customer',1),('a','agent','agent',1),('b','agent','agent',1)");
 let calls=0;let fail=false, oversized=false;
 const workflow=previewTicketStore({env,request:async (url,req)=>{
  calls++;assert.equal(url.href,'https://arrow-csm-staging-celestial-gemini-tptxf5.aws-eu-central-1.turso.io/v2/pipeline');assert.equal(req.redirect,'error');assert.equal(req.headers.authorization,'Bearer sample-test-token');
  const [fk,execute,close]=JSON.parse(req.body).requests;
  assert.equal(fk.stmt.sql,'PRAGMA foreign_keys = ON');assert.equal(close.type,'close');
  if(fail)return Response.json({results:[{}, {type:'error',error:{message:'do not expose vendor details'}},{}]});
  database.exec(fk.stmt.sql);
  const statement=database.prepare(execute.stmt.sql);
  const params=Object.fromEntries(execute.stmt.named_args.map(p=>{assert.equal(p.value.type,'text');return [p.name,p.value.value];}));
  const isRead=execute.stmt.sql.startsWith('SELECT');
  const cols=isRead?statement.columns().map(c=>({name:c.name})):[];
  const rows=isRead?statement.all(params).map(r=>cols.map(c=>r[c.name]===null?{type:'null'}:{type:'text',value:r[c.name]})):[];
  if(oversized)while(rows.length<22)rows.push(rows[0]);
  const affected_row_count=isRead?0:statement.run(params).changes;
  return Response.json({results:[{type:'ok',response:{type:'execute'}},{type:'ok',response:{type:'execute',result:{cols,rows,affected_row_count}}},{type:'ok',response:{type:'close'}}]});
 }});
 assert.deepEqual(await workflow.submit(null,fixture),{status:'unavailable'});assert.equal(calls,0);
 const created=await workflow.submit(c,fixture);assert.equal(created.status,'created');assert.equal((await workflow.submit(c,fixture)).ticketId,created.ticketId);
 const id=created.ticketId;assert.equal(await workflow.read(b,id),null);assert.equal((await workflow.claim(b,id)).status,'unavailable');assert.equal((await workflow.claim(a,id)).status,'claimed');assert.equal((await workflow.resolve(a,id,'Sample resolved')).status,'resolved');assert.equal((await workflow.read(c,id)).resolution,'Sample resolved');

 const customer={...c,role:'customer'}, agent={...a,role:'agent'};
 database.exec("INSERT INTO csm_memberships VALUES('a','customer-2','customer',1),('b','customer','customer',1)");
 const insert=database.prepare("INSERT INTO csm_tickets(tenant_id,ticket_id,customer_id,request_key,category,subject,body,created_at) VALUES(?,?,?,?,?,?,?,?)");
 for(let n=0;n<22;n++){
  const key='sample-'+String(n).padStart(2,'0');
  insert.run('a',key,'customer',key,'billing','Example '+n,'private body','2026-12-18 00:00:00');
 }
 insert.run('a','other-owner','customer-2','same','technical','Other','private body','2026-12-18 00:00:00');
 insert.run('b','sample-20','customer','same','billing','Other org','private body','2026-12-18 00:00:00');
 const page1=await workflow.list(agent,{category:'billing'});
 const page2=await workflow.list(agent,{category:'billing',cursor:page1.nextCursor});
 assert.equal(page1.tickets.length,20);assert.equal(page2.tickets.length,2);assert.equal(page2.nextCursor,null);
 assert.equal(new Set([...page1.tickets,...page2.tickets].map(t=>t.ticket_id)).size,22);
 assert.deepEqual(Object.keys(page1.tickets[0]),['ticket_id','category','subject','state','created_at']);
 assert.deepEqual((await workflow.list({...b,role:'agent'},{category:'billing'})).tickets.map(t=>t.subject),['Other org']);
 const myTickets=await workflow.list(customer);
 assert.equal(myTickets.tickets[0].ticket_id,id);
 assert.equal(myTickets.tickets[0].state,'resolved');
 assert.ok(myTickets.tickets.every(t=>t.subject!=='Other'));
 assert.deepEqual(await workflow.list(customer,{category:'billing'}),{status:'invalid'});
 assert.deepEqual(await workflow.list(agent,{category:'billing',cursor:{createdAt:'bad',ticketId:'sample-20'}}),{status:'invalid'});
 database.exec("UPDATE csm_memberships SET active=0 WHERE tenant_id='a' AND principal_id='agent'");
 assert.deepEqual((await workflow.list(agent,{category:'billing'})).tickets,[]);
 oversized=true;
 await assert.rejects(workflow.list({...b,role:'agent'},{category:'billing'}),{message:'Ticket storage unavailable'});
 oversized=false;
 fail=true;
 await assert.rejects(workflow.read(c,id),{message:'Ticket storage unavailable'});
 assert.equal(database.prepare('SELECT count(*) AS count FROM csm_ticket_history').get().count,27);
});
