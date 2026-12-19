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
const choiceKey='dh-count-choice',lastKey='dh-last-activity',gap=30*60*1000;
let audience=null,generation=0,lastLocal=0,timer,queue=Promise.resolve();
const pending=new Map(),seen=new Set();
function note(kind,value){
 const label={book:'Notebook',story:'Story',reflection:'Reflection',source:'Explore Further'}[kind];
 window.dhCountCheck?.(label,value);
}
export function exclusion(){
 if(navigator.globalPrivacyControl)return 'Global Privacy Control enabled';
 if(navigator.webdriver)return 'Automated browser excluded';
 try{
  const choice=localStorage.getItem(choiceKey);
  if(choice==='off')return 'Counting switched off';
  if(navigator.doNotTrack==='1'&&choice!=='allow-dnt')return 'Do Not Track enabled';
 }catch{return 'Browser storage unavailable'}
 return '';
}
export function setCounting(on){
 if(on&&navigator.globalPrivacyControl)return;
 localStorage.setItem(choiceKey,on?(navigator.doNotTrack==='1'?'allow-dnt':'allow'):'off');
 if(!on)localStorage.removeItem(lastKey);
}
function forget(){
 generation++;pending.clear();seen.clear();lastLocal=0;clearTimeout(timer);
}
window.addEventListener('storage',e=>{if(!e.key||e.key===choiceKey)forget()});
function send(kind,id,group){
 note(kind,group==='out'?'Sending signed-out count':'Sending signed-in count');
 return fetch(endpoint+'/count',{method:'POST',mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',keepalive:true,body:[kind,group,id].join('|')})
 .then(r=>{note(kind,r.status===204?'Accepted by Cloudflare':'Server response '+r.status);return r.status===204})
 .catch(()=>{note(kind,'Network request failed or blocked');return false});
}
function record(kind,id,epoch){
 if(epoch!==generation||!audience||exclusion())return;
 const now=Date.now(),last=Number(localStorage.getItem(lastKey));
 const fresh=!last||now<last||now-last>=gap;
 if(fresh||now-lastLocal>=gap)seen.clear();
 lastLocal=now;
 localStorage.setItem(lastKey,String(now));
 clearTimeout(timer);
 timer=setTimeout(()=>{
  if(!exclusion()&&Number(localStorage.getItem(lastKey))===now)localStorage.removeItem(lastKey);
 },gap);
 if(fresh){
  send('book','',audience).then(ok=>{
   if(!ok&&!exclusion()&&Number(localStorage.getItem(lastKey))===now)localStorage.removeItem(lastKey);
  });
 }else if(!seen.has('book'))note('book','Already counted in this visit');
 seen.add('book');
 const key=kind+'|'+id;
 if(kind!=='book'&&!seen.has(key)){
  seen.add(key);
  send(kind,id,audience).then(ok=>{if(!ok)seen.delete(key)});
 }
}
function flush(){
 if(audience===null||document.visibilityState!=='visible')return;
 const epoch=generation;
 for(const [kind,id] of pending.values()){
  if(!audience){note(kind,'Editor account excluded');continue}
  const run=()=>record(kind,id,epoch);
  queue=queue.then(()=>navigator.locks?navigator.locks.request('dh-visit',run):run()).catch(()=>note(kind,'Counting unavailable'));
 }
 pending.clear();
}
export async function identify(user){
 const epoch=++generation;audience=null;
 const next=user?(await editor(user)?'':'in'):'out';
 if(epoch===generation){audience=next;window.dhCountCheck?.('Account',next==='out'?'Signed out':next?'Signed in':'Editor excluded');flush()}
}
export function count(kind,id=''){
 if(!endpoint||location.origin!=='https://thehummingbirds.net')return;
 const reason=exclusion();
 if(reason)return note(kind,reason);
 if(audience===null)note(kind,'Waiting for sign-in check');
 else if(document.visibilityState!=='visible')note(kind,'Waiting for visible tab');
 pending.set(kind+'|'+id,[kind,id]);flush();
}
document.addEventListener('visibilitychange',flush);
