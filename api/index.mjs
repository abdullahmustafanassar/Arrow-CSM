import {previewReview} from '../lib/preview-review.mjs';
import {canProbe,databaseReady} from '../lib/readiness.mjs';
const escapes={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const e=s=>s.replace(/[&<>"']/g,c=>escapes[c]);
const en={lang:'en',dir:'ltr',title:'Arrow CSM',status:'In development',heading:'Customer Service Management',intro:'Track customer requests from intake to resolution in one workspace.',features:['Ticket intake and queues','Routing and service levels','Customer self-service','Knowledge base and reporting'],note:'This page introduces Arrow CSM. Sign-in and ticket submission are not available yet.',switch:'العربية'};
const ar={lang:'ar',dir:'rtl',title:'Arrow CSM',status:'قيد التطوير',heading:'إدارة خدمة العملاء',intro:'تابع طلبات العملاء من الاستلام إلى الحل في مساحة عمل واحدة.',features:['استقبال التذاكر وقوائم الانتظار','التوجيه ومستويات الخدمة','الخدمة الذاتية للعملاء','قاعدة المعرفة والتقارير'],note:'هذه الصفحة للتعريف بالمنتج. تسجيل الدخول وإرسال التذاكر غير متاحين بعد.',switch:'English'};
const routes=new Map([['/',en],['/ar',ar],['/ar/',ar],['/api/index',en],['/api/index?lang=ar',ar]]);
const headers={'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(), geolocation=()'};
function html(c){return '<!doctype html><html lang="'+c.lang+'" dir="'+c.dir+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="'+e(c.intro)+'"><title>'+e(c.title)+' | '+e(c.heading)+'</title><style>:root{color-scheme:light dark}body{font:1.0625rem/1.65 system-ui,sans-serif;margin:0;color:#231744;background:#f7f2ff}main{width:min(52rem,calc(100% - 2.5rem));margin:4rem auto;padding-block:1rem}header{display:flex;justify-content:space-between;align-items:center;gap:1rem}a{color:inherit}h1{font-size:clamp(2.3rem,7vw,4rem);line-height:1.1;margin-block:.5rem}ul{padding-inline-start:1.35rem}.status{font-weight:700;color:#6130a4}@media(prefers-color-scheme:dark){body{background:#151020;color:#f4edff}.status{color:#c5a7fb}}</style></head><body><main><header><strong>'+e(c.title)+'</strong><a href="'+(c.lang==='en'?'/ar/':'/')+'">'+e(c.switch)+'</a></header><p class="status">'+e(c.status)+'</p><h1>'+e(c.heading)+'</h1><p>'+e(c.intro)+'</p><ul>'+c.features.map(s=>'<li>'+e(s)+'</li>').join('')+'</ul><p>'+e(c.note)+'</p></main></body></html>';}
export function createHandler({env=process.env,request=fetch,makeStore}={}){return async function handler(req,res){
  const send=(status,type,body,allowed='GET, HEAD')=>{res.writeHead(status,{...headers,'Content-Type':type,...(status===405?{Allow:allowed}:{})});res.end(req.method==='HEAD'?undefined:body)};
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/preview/tickets'||(url.pathname==='/api/index'&&url.searchParams.get('path')==='preview-tickets')){
    const [status,result]=await previewReview(req,{env,request,makeStore});
    return send(status,'application/json; charset=utf-8',JSON.stringify(result),'POST');
  }
  if(!['GET','HEAD'].includes(req.method))return send(405,'text/plain; charset=utf-8','Method not allowed');
  if(url.pathname==='/healthz'||(url.pathname==='/api/index'&&url.searchParams.get('path')==='healthz'))return send(200,'application/json; charset=utf-8','{"status":"ok","service":"arrow-csm","stage":"public-shell","ticketIntake":false}');
  if(url.pathname==='/readyz'||(url.pathname==='/api/index'&&url.searchParams.get('path')==='readyz')){
    if(!canProbe(req.headers.authorization,env.CSM_READINESS_TOKEN))return send(404,'text/plain; charset=utf-8','Not found');
    const ready=await databaseReady(env,request);
    return send(ready?200:503,'application/json; charset=utf-8',ready?'{"status":"ready"}':'{"status":"not_ready"}');
  }
  const c=routes.get(url.pathname+(url.pathname==='/api/index'&&url.searchParams.get('lang')==='ar'?'?lang=ar':''));
  if(!c)return send(404,'text/plain; charset=utf-8','Not found');
  return send(200,'text/html; charset=utf-8',html(c));
};}
export default createHandler();
