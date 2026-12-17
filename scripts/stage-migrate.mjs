import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

export const STAGE = 'libsql://arrow-csm-staging-celestial-gemini-tptxf5.aws-eu-central-1.turso.io';
const origin = STAGE.replace('libsql:', 'https:');
const digest = 'db4c4b1949276d5208cce7fc16002184816e18b83d530ef32e62fc9b33740b66';
const baseline = new URL('../migrations/0001_csm_tickets.sql', import.meta.url);
const schemaObjects = "SELECT count(*) FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'";
const counts = 'SELECT (SELECT count(*) FROM csm_tenants), (SELECT count(*) FROM csm_memberships), (SELECT count(*) FROM csm_tickets), (SELECT count(*) FROM csm_ticket_history)';
const execute = sql => ({type:'execute', stmt:{sql}});
const close = {type:'close'};
const stepBatch = sqls => ({type:'batch', batch:{steps:sqls.map((sql,i)=>({
  stmt:{sql, want_rows:true}, ...(i ? {condition:{type:'ok',step:i-1}} : {}),
}))}});
const values = response => response?.result?.rows?.[0]?.map(cell => cell.value);

export async function migrate({env=process.env, request=fetch}={}) {
  if (env.VERCEL || env.VERCEL_ENV || env.CI ||
    env.CSM_STAGE_TURSO_URL !== STAGE ||
    env.CSM_STAGE_MIGRATION !== 'apply-empty-csm-staging' ||
    !/^[A-Za-z0-9._-]{20,}$/.test(env.CSM_STAGE_MIGRATION_TOKEN ?? '')) {
    throw new Error('Staging migration not authorized for this exact URL and operator environment.');
  }
  const sql = await readFile(baseline, 'utf8');
  if (createHash('sha256').update(sql).digest('hex') !== digest) throw new Error('Reviewed schema checksum changed.');
  // The checksum pins this file's formatting, including trigger bodies.
  const statements = sql.replace(/^PRAGMA foreign_keys = ON;\n/, '').trim().split(/;\n(?=CREATE )/);
  if (statements.length !== 11) throw new Error('Unexpected reviewed schema shape.');
  let baton;
  async function pipe(requests) {
    let response;
    try {
      response = await request(origin+'/v2/pipeline', {
        method:'POST', redirect:'error', signal:AbortSignal.timeout(4500),
        headers:{Authorization:'Bearer '+env.CSM_STAGE_MIGRATION_TOKEN, 'Content-Type':'application/json'},
        body:JSON.stringify({baton,requests}),
      });
    } catch { throw new Error('Staging transport unavailable. Inspect schema before retrying.'); }
    if (!response.ok) throw new Error('Staging access failed (HTTP '+response.status+').');
    let body;
    try {body=await response.json();} catch {throw new Error('Invalid staging response.');}
    if (body.base_url != null && ![origin,origin+'/'].includes(body.base_url)) {
      throw new Error('Staging provider requested an unapproved host; no credential forwarded.');
    }
    baton = typeof body.baton==='string' && body.baton.length > 0 ? body.baton : undefined;
    if (requests.at(-1).type !== 'close' && !baton) throw new Error('Staging transaction continuity lost.');
    if (!Array.isArray(body.results) || body.results.length!==requests.length ||
        body.results.some((item,i)=>item?.type!=='ok'||item?.response?.type!==requests[i].type)) {
      throw new Error('Staging SQL execution rejected.');
    }
    return body.results.map(item=>item.response);
  }
  try {
    const [,fk,,existing] = await pipe(['PRAGMA foreign_keys = ON','PRAGMA foreign_keys','BEGIN IMMEDIATE',schemaObjects].map(execute));
    if (values(fk)?.[0]!=='1' || values(existing)?.[0]!=='0') throw new Error('Require foreign keys and an empty staging schema.');
    const [checked] = await pipe([stepBatch([
      ...statements,'SAVEPOINT fixture',
      "INSERT INTO csm_tenants VALUES ('fixture-stage')",
      "INSERT INTO csm_memberships VALUES ('fixture-stage','fixture-customer','customer',1),('fixture-stage','fixture-agent','agent',1)",
      "INSERT INTO csm_tickets(tenant_id,ticket_id,customer_id,request_key,category,subject,body) VALUES ('fixture-stage','fixture-ticket','fixture-customer','fixture-request','general','Synthetic','Synthetic')",
      "UPDATE csm_tickets SET state='claimed', assignee_id='fixture-agent' WHERE ticket_id='fixture-ticket'",
      "UPDATE csm_tickets SET state='resolved', resolution='Synthetic' WHERE ticket_id='fixture-ticket'",
      "SELECT group_concat(event, ',') FROM (SELECT event FROM csm_ticket_history ORDER BY CASE event WHEN 'open' THEN 1 WHEN 'claimed' THEN 2 ELSE 3 END)",
      'ROLLBACK TO fixture','RELEASE fixture',counts
    ])]);
    const {step_results:steps,step_errors:errors} = checked.result ?? {};
    if (!Array.isArray(steps) || !Array.isArray(errors) || steps.length!==statements.length+10 ||
        errors.length!==steps.length || steps.some(item=>!item) || errors.some(Boolean) ||
        values({result:steps.at(-4)})?.[0] !== 'open,claimed,resolved' ||
        values({result:steps.at(-1)})?.join(',') !== '0,0,0,0') throw new Error('Audit or fixture rollback verification failed.');
    await pipe([execute('COMMIT'),close]);
    const [persisted] = await pipe([execute(counts),close]);
    if (values(persisted)?.join(',') !== '0,0,0,0') throw new Error('Committed schema exists, but zero-row verification failed.');
    return 'Staging schema applied; all four tables empty; synthetic audit transitions verified and rolled back.';
  } catch(error) {
    if (baton) await pipe([execute('ROLLBACK'),close]).catch(()=>{});
    throw error;
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { console.log(await migrate()); }
  catch(error) { console.error(error.message); process.exitCode=1; }
}
