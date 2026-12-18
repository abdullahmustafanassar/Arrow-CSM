import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import handler from './api/index.mjs';
test('HTTP smoke: landing, localized rewrite target, health, and disabled writes', async t=>{
const server=createServer(handler);
await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
const url='http://127.0.0.1:'+server.address().port;
for(const route of ['/','/api/index']){
const response=await fetch(url+route);assert.equal(response.status,200);const landing=await response.text();assert.doesNotMatch(landing,/googletagmanager|data-analytics-controls/);assert.match(landing,/Customer Service Management/);assert.match(landing,/<a href="\/ar">العربية<\/a>/);assert.match(response.headers.get('content-security-policy'),/form-action 'none'/);}
for(const route of ['/ar','/ar/','/api/index?lang=ar']){const response=await fetch(url+route);assert.match(await response.text(),/lang="ar" dir="rtl"/);}
for(const route of ['/healthz','/api/index?path=healthz']){const response=await fetch(url+route);assert.equal(response.status,200);assert.deepEqual(await response.json(),{status:'ok',service:'arrow-csm',stage:'public-shell',ticketIntake:false});}
assert.equal((await fetch(url+'/api/index',{method:'POST'})).status,405);assert.equal((await fetch(url+'/tickets')).status,404);
const response=await fetch(url+'/',{method:'HEAD'});assert.equal(response.status,200);assert.equal(await response.text(),'');
});

test('CSM serves only the two static analytics landings and retains health/readiness rewrites',()=>{
 const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
 const config=JSON.parse(read('./vercel.json'));
 assert.equal(config.trailingSlash,false);
 assert.equal(config.cleanUrls,undefined);
 assert.equal(config.outputDirectory,'public');
 assert.deepEqual(config.rewrites,[{source:'/ar',destination:'/ar.html'},{source:'/healthz',destination:'/api/index?path=healthz'},{source:'/readyz',destination:'/api/index?path=readyz'}]);
 for(const [route,file,locale] of [['/','index','en'],['/ar','ar','ar']]){
  const html=read('./public/'+file+'.html');
  assert.match(html,new RegExp('lang="'+locale+'"'));
  assert.match(html,/data-analytics-controls hidden/);
  const rules=config.headers.filter(rule=>rule.source===route);
  const policy=rule=>rule.headers.find(h=>h.key==='Content-Security-Policy').value;
  assert.match(policy(rules.find(rule=>rule.has)),/googletagmanager/);
  assert.doesNotMatch(policy(rules.find(rule=>rule.missing)),/googletagmanager|google-analytics/);
 }
});
