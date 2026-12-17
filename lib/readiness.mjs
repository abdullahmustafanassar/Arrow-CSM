import {createHash,timingSafeEqual} from 'node:crypto';

const digest=value=>createHash('sha256').update(value).digest();
export function canProbe(header,secret){
 if(typeof secret!=='string'||!/^[A-Za-z0-9._~-]{32,256}$/.test(secret)||typeof header!=='string'||header.length>263)return false;
 return timingSafeEqual(digest(header),digest('Bearer '+secret));
}

export async function databaseReady(env,request=fetch){
 try {
  if(!env.TURSO_DATABASE_URL||!env.TURSO_AUTH_TOKEN)return false;
  const url=new URL(env.TURSO_DATABASE_URL.replace(/^libsql:\/\//,'https://'));
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash||!/^([a-z0-9-]+\.)+turso\.io$/i.test(url.hostname))return false;
  const res=await request(new URL('/v2/pipeline',url),{
   method:'POST',redirect:'error',cache:'no-store',
   headers:{authorization:'Bearer '+env.TURSO_AUTH_TOKEN,'content-type':'application/json'},
   body:JSON.stringify({requests:[{type:'execute',stmt:{sql:'SELECT 1'}},{type:'close'}]}),
   signal:AbortSignal.timeout(2500)
  });
  if(!res.ok)return false;
  const json=await res.json();
  const [check,end]=json.results??[];
  return check?.type==='ok'&&check.response?.type==='execute'&&check.response.result?.rows?.[0]?.[0]?.type==='integer'&&check.response.result.rows[0][0].value==='1'&&end?.type==='ok'&&end.response?.type==='close';
 } catch {return false;}
}
