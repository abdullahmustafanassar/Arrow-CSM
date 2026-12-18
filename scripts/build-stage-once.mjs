import { mkdir, writeFile } from 'node:fs/promises';
import { STAGE, migrate } from './stage-migrate.mjs';

if(process.env.VERCEL !== '1' || process.env.VERCEL_ENV !== 'preview' ||
   process.env.VERCEL_GIT_COMMIT_REF !== 'ops/csm-staging-migrate-once') {
  console.error('Migration runner refused: only the dedicated Vercel Preview branch may run.');
  process.exitCode = 1;
} else {
  const token=process.env.CSM_ONEOFF_STAGE_TOKEN;
  if (!token) {
    console.log('Migration not requested: staging token unset.');
  } else {
    try {
      console.log(await migrate({env:{CSM_STAGE_TURSO_URL:STAGE,CSM_STAGE_MIGRATION:'apply-empty-csm-staging',CSM_STAGE_MIGRATION_TOKEN:token}}));
    } catch (error) {
      console.error(error.message);
      process.exitCode=1;
    }
  }
  if (!process.exitCode) {
    await mkdir('csm-stage-output',{recursive:true});
    await writeFile('csm-stage-output/index.html','<!doctype html><title>CSM staging</title><p>Restricted staging build.</p>');
  }
}
