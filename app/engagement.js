// No persistent identifiers. This set lasts only until the document unloads.
const endpoint='https://hummingbird-counts.elisabethmstephens.workers.dev';
const owners=['7a9e188b3092d6620e2f14e2731eeb10d8b304b85d6468a5015cc5db1c00e057','82300c1c724c2a70d4194488e0eb781d3d6bb56f93827c1aba678a3be51ee82b'];
export async function editor(user){
 if(!user?.email)return false;
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(user.email.toLowerCase()));
 return owners.includes(Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''));
}
export async function report(user){
 if(!endpoint)throw Error('Counters are not connected yet.');
 if(!await editor(user))throw Error('Sign in to the notebook with an editor account, then reload.');
 const token=await user.getIdToken();
 const res=await fetch(endpoint+'/report',{headers:{Authorization:'Bearer '+token},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'});
 if(!res.ok)throw Error('Private totals unavailable.');
 return res.json();
}
const seen=new Set(),pending=new Map();
let audience=null,generation=0;
function flush(){
 if(audience===null||document.visibilityState!=='visible')return;
 for(const [key,[kind,id]] of pending){
  if(audience)fetch(endpoint+'/count',{method:'POST',mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',keepalive:true,body:[kind,audience,id].join('|')}).catch(()=>{});
  seen.add(key);
 }
 pending.clear();
}
export async function identify(user){
 const epoch=++generation;audience=null;
 const next=user?(await editor(user)?'':'in'):'out';
 if(epoch===generation){audience=next;flush()}
}
export function count(kind,id=''){
 if(!endpoint||location.origin!=='https://thehummingbirds.net'||navigator.globalPrivacyControl||navigator.doNotTrack==='1'||navigator.webdriver)return;
 const key=kind+'|'+id;
 if(!seen.has(key))pending.set(key,[kind,id]);
 flush();
}
document.addEventListener('visibilitychange',flush);
