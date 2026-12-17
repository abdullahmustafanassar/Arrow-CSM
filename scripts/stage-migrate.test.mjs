import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {migrate, STAGE} from './stage-migrate.mjs';

const env = {CSM_STAGE_TURSO_URL:STAGE, CSM_STAGE_MIGRATION:'apply-empty-csm-staging',CSM_STAGE_MIGRATION_TOKEN:'sample-only-never-a-secret'};
function mock(t, {base=null, failSql=null, loseBaton=false}={}) {
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 const submitted=[];
 let baton;
 const request=async (url, options)=>{
   assert.equal(url,STAGE.replace('libsql:','https:')+'/v2/pipeline');
   assert.equal(options.redirect,'error');
   assert.equal(options.headers.Authorization,'Bearer '+env.CSM_STAGE_MIGRATION_TOKEN);
   const body=JSON.parse(options.body);
   assert.equal(body.baton,baton);
   baton='sqlite-connection';
   const results = body.requests.map(req=>{
     if(req.type==='close'){baton=undefined;return {type:'ok',response:{type:'close'}};}
     if(req.type==='batch'){
       const result={step_results:[],step_errors:[]};
       req.batch.steps.forEach((step,i)=>{
         if(i && (step.condition?.type!=='ok'||step.condition.step!==i-1||!result.step_results[i-1])){
           result.step_results.push(null);result.step_errors.push(null);return;
         }
         try {result.step_results.push(run(step.stmt.sql));result.step_errors.push(null);}
         catch {result.step_results.push(null);result.step_errors.push({message:'mocked failure'});}
       });
       return {type:'ok',response:{type:'batch',result}};
     }
     try {return {type:'ok',response:{type:'execute',result:run(req.stmt.sql)}};}
     catch {return {type:'error'};}
   });
   function run(sql){
     submitted.push(sql);
       if(failSql && sql.includes(failSql))throw new Error('Mocked write failure');
       const rows=db.prepare(sql).all().map(row=>Object.values(row).map(value=>({value:String(value)})));
       return {rows};
   }
   return Response.json({base_url:base,baton:loseBaton?null:baton,results});
 };
 const objects=()=>db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'").get().n;
 return {db,request,submitted,objects};
}
test('normal migration verifies audit, rolls back fixtures, and leaves append-only triggers', async t=>{
 const m=mock(t);
 assert.match(await migrate({env,request:m.request}),/all four tables empty/);
 assert.equal(m.objects(),11);
 for(const name of ['tenants','memberships','tickets','ticket_history'])assert.equal(m.db.prepare('SELECT count(*) AS n FROM csm_'+name).get().n,0);
 assert.throws(()=>m.db.exec("INSERT INTO csm_memberships VALUES ('no-tenant','x','agent',1)"),/FOREIGN KEY/);
 m.db.exec("INSERT INTO csm_tenants VALUES('a'); INSERT INTO csm_memberships VALUES('a','x','customer',1); INSERT INTO csm_tickets(tenant_id,ticket_id,customer_id,request_key,category,subject,body) VALUES('a','t','x','r','general','a','b')");
 assert.throws(()=>m.db.exec('DELETE FROM csm_ticket_history'),/history cannot be deleted/);
 assert.throws(()=>m.db.exec("UPDATE csm_ticket_history SET actor_id='y'"),/history cannot be modified/);
});
test('production, unapproved URL and hosted execution denied before network', async ()=>{
 for(const change of [{CSM_STAGE_TURSO_URL:STAGE.replace('-staging','')},{CSM_STAGE_TURSO_URL:STAGE+'/foo'},{CSM_STAGE_TURSO_URL:STAGE+'@example.com'},{CSM_STAGE_MIGRATION:'no'},{CSM_STAGE_MIGRATION_TOKEN:''},{VERCEL_ENV:'preview'},{CI:'true'}])
   await assert.rejects(migrate({env:{...env,...change},request:()=>assert.fail('network called')}),/not authorized/);
});
test('existing schema and data left untouched', async t=>{
 const m=mock(t);
 m.db.exec("CREATE TABLE existing (value TEXT); INSERT INTO existing VALUES ('unchanged')");
 await assert.rejects(migrate({env,request:m.request}),/empty staging schema/);
 assert.equal(m.objects(),1);
 assert.equal(m.db.prepare("SELECT value FROM existing").get().value,'unchanged');
 assert.ok(!m.submitted.some(sql=>sql.startsWith('CREATE')));
});
test('DDL failure prevents commit and leaves original empty schema', async t=>{
 const m=mock(t,{failSql:'CREATE INDEX csm_customer_history'});
 await assert.rejects(migrate({env,request:m.request}),/verification failed/);
 assert.equal(m.objects(),0);
 assert.ok(!m.submitted.includes('COMMIT'));
 assert.ok(!m.submitted.includes('SAVEPOINT fixture'));
});
test('foreign provider host and missing baton stop before DDL', async t=>{
 for(const options of [{base:'https://example.com'},{loseBaton:true}]){
   const m=mock(t,options);
   await assert.rejects(migrate({env,request:m.request}),/unapproved host|continuity lost/);
   assert.ok(!m.submitted.some(sql=>sql.startsWith('CREATE')));
 }
});
