import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import handler from './api/index.mjs';
test('HTTP smoke: landing, localized rewrite target, health, and disabled writes', async t=>{
const server=createServer(handler);
await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
const url='http://127.0.0.1:'+server.address().port;
for(const route of ['/','/api/index']){
const response=await fetch(url+route);assert.equal(response.status,200);assert.match(await response.text(),/Customer Service Management/);assert.match(response.headers.get('content-security-policy'),/form-action 'none'/);}
for(const route of ['/ar/','/api/index?lang=ar']){const response=await fetch(url+route);assert.match(await response.text(),/lang="ar" dir="rtl"/);}
for(const route of ['/healthz','/api/index?path=healthz']){const response=await fetch(url+route);assert.equal(response.status,200);assert.deepEqual(await response.json(),{status:'ok',service:'arrow-csm',stage:'public-shell',ticketIntake:false});}
assert.equal((await fetch(url+'/api/index',{method:'POST'})).status,405);assert.equal((await fetch(url+'/tickets')).status,404);
const response=await fetch(url+'/',{method:'HEAD'});assert.equal(response.status,200);assert.equal(await response.text(),'');
});
