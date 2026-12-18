import {mkdir,writeFile} from 'node:fs/promises';
import {checkHostedTicket} from './hosted-ticket-check.mjs';
if(process.env.VERCEL!=='1'||process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='ops/csm-staging-ticket-check')throw Error('This build is restricted to its exact staging Preview branch.');
if(process.env.CSM_ONEOFF_TICKET_TOKEN){
 try{console.log(await checkHostedTicket());}
 catch{console.error('Staging ticket check failed. Verify that the staging tables are empty before retrying.');process.exit(1);}
}else console.log('Staging ticket check not requested: preview credential unset.');
await mkdir('csm-check-output',{recursive:true});
await writeFile('csm-check-output/index.html','<!doctype html><html lang="en"><title>Arrow CSM staging check</title><p>Staging verification build only. No application routes.</p></html>');
