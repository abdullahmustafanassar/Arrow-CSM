import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {checkHostedTicket} from './hosted-ticket-check.mjs';
import {STAGE} from './stage-migrate.mjs';
const env={VERCEL:'1',VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'ops/csm-staging-ticket-check',CSM_ONEOFF_TICKET_TOKEN:'local-fixture-not-a-real-token'};
function mock(t,{failResolve=false}={}){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec(readFileSync(new URL('../migrations/0001_csm_tickets.sql',import.meta.url),'utf8'));
 let baton;
 const seen=[];
 const request=async(url,opts)=>{
  assert.equal(url,STAGE.replace('libsql:','https:')+'/v2/pipeline');
  assert.equal(opts.redirect,'error');
  assert.equal(opts.headers.authorization,'Bearer '+env.CSM_ONEOFF_TICKET_TOKEN);
  const q=JSON.parse(opts.body);assert.equal(q.baton,baton);baton='transaction-fixture';
  const results=q.requests.map(r=>{
   if(r.type==='close'){baton=undefined;return {type:'ok',response:{type:'close'}};}
   const {sql,named_args}=r.stmt;seen.push(sql);
   if(failResolve&&sql.startsWith("UPDATE csm_tickets SET state='resolved'"))return {type:'error'};
   const stmt=db.prepare(sql);
   const args=named_args?[Object.fromEntries(named_args.map(p=>[p.name,p.value.value]))]:[];
   let cols=[],rows=[],affected_row_count=0;
   if(/^SELECT|^PRAGMA foreign_keys$/.test(sql)){
    cols=stmt.columns().map(({name})=>({name}));
    rows=stmt.all(...args).map(r=>cols.map(({name})=>{
     const value=r[name];return value===null?{type:'null'}:{type:typeof value==='number'?'integer':'text',value:String(value)};
    }));
   } else affected_row_count=Number(stmt.run(...args).changes);
   return {type:'ok',response:{type:'execute',result:{cols,rows,affected_row_count}}};
  });
  return Response.json({baton:baton??null,results});
 };
 return {db,seen,request,counts:()=>['tenants','memberships','tickets','ticket_history'].map(n=>db.prepare('SELECT count(*) AS n FROM csm_'+n).get().n)};
}
test('HTTP to real reviewer handler and adapter rolls back all four SQLite tables',async t=>{
 const x=mock(t);assert.match(await checkHostedTicket({env,request:x.request}),/all four tables empty/);
 assert.deepEqual(x.counts(),[0,0,0,0]);assert.ok(!x.seen.some(s=>/^(COMMIT|DROP)/.test(s)));assert.ok(x.seen.includes('ROLLBACK'));
});
test('stops before networking off the exact authorized preview branch',async()=>{
 for(const override of [{VERCEL:'0'},{VERCEL_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'main'},{CSM_ONEOFF_TICKET_TOKEN:''}])
  await assert.rejects(checkHostedTicket({env:{...env,...override},request:()=>assert.fail('network called')}),/not authorized/);
});
test('does not modify a populated database',async t=>{
 const x=mock(t);x.db.exec("INSERT INTO csm_tenants VALUES ('untouched')");
 await assert.rejects(checkHostedTicket({env,request:x.request}),/Refused staging database/);
 assert.deepEqual(x.counts(),[1,0,0,0]);assert.ok(!x.seen.some(s=>s.startsWith('INSERT')));
});
test('provider error after claim also rolls back fixture and audit rows',async t=>{
 const x=mock(t,{failResolve:true});
 await assert.rejects(checkHostedTicket({env,request:x.request}));
 assert.ok(x.seen.some(s=>s.startsWith("UPDATE csm_tickets SET state='resolved'")));
 assert.ok(x.seen.includes('ROLLBACK'));
 assert.deepEqual(x.counts(),[0,0,0,0]);
});
