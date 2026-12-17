const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const properties=new Map(),sent=[],handlers={};
const props={getProperty:k=>properties.get(k),setProperty:(k,v)=>properties.set(k,v),deleteProperty:k=>properties.delete(k)};
const today='2026-12-14', stories=[{id:'old',title:'Earlier',date:today}];
const queue=[];
const device=(token,published,preview,email='member')=>({fields:{published:{booleanValue:published},preview:{booleanValue:preview},token:{stringValue:token},email:{stringValue:email},updatedAt:{timestampValue:'2026-01-01'}}});
const context=vm.createContext({
  PropertiesService:{getScriptProperties:()=>props},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
  Logger:{log(){}},Utilities:{formatDate:()=>today,base64EncodeWebSafe:x=>x.toString('base64url'),DigestAlgorithm:{},computeDigest:(_,s)=>crypto.createHash('sha256').update(s).digest()},
  UrlFetchApp:{fetch:()=>({getContentText:()=>JSON.stringify(stories)})}
});
vm.runInContext(fs.readFileSync(__dirname+'/Code.gs','utf8'),context);
context.list_=name=>name==='approvedContributors'?[{name:'member',fields:{active:{booleanValue:true}}}]:
 [device('one',true,false),device('two',false,true),device('one',true,false),device('inactive',true,true,'other'),device('off',false,false)];
context.request_=(url,method,body)=>{
 if(method==='post'){sent.push(body.message);return {}}
 return {fields:{queue:{stringValue:JSON.stringify(queue)},expiresAt:{timestampValue:'2099-01-01'}}}
};
props.setProperty('PUSH_ENABLED','yes');
context.checkPush();assert.equal(sent.length,0);
stories.push({id:'new',title:'New story',date:today});
queue.push({id:'secret',title:'Private title',expiresAt:Date.now()+600000},{id:'expired',expiresAt:0});
context.checkPush();context.checkPush();
assert.deepEqual(sent.map(x=>x.token),['one','two']);
assert(!JSON.stringify(sent[1]).includes('secret'));assert(!JSON.stringify(sent[1]).includes('Private title'));
let note,url;
vm.runInNewContext(fs.readFileSync(__dirname+'/../../hummingbird-push.js','utf8'),{URL,self:{
 location:{href:'https://example.org/inspiration/hummingbird-push.js'},
 addEventListener:(k,v)=>handlers[k]=v,registration:{showNotification:(title,opts)=>note=opts},clients:{openWindow:v=>url=v}}});
for(const message of sent){
 handlers.push({data:{json:()=>message},waitUntil(){}});
 assert.equal(note.badge,'https://example.org/inspiration/assets/hummingbird-badge-96.png');
 assert.equal(note.icon,'https://example.org/inspiration/assets/launcher-round-192.png');
 handlers.notificationclick({notification:{...note,close(){}},waitUntil(){}});
 assert.equal(new URL(url).searchParams.get('alert'),message.data.kind);
 assert.equal(new URL(url).searchParams.get('id'),message.data.story||null);
}
console.log('Passed baseline, duplicate, consent, access, expiry, privacy and tap tests');
async function testPreferences(){
 const writes=[],storage=new Map();
 const buttons=['published','preview'].map(push=>({dataset:{push},setAttribute(){}}));
 let clicks=0,removed=false;
 const browser=vm.createContext({
  crypto,Notification:{permission:'default',requestPermission:async()=>{clicks++;return 'granted'}},
  navigator:{userAgent:'Android',serviceWorker:{register:async()=>{},ready:Promise.resolve({})}},
  document:{getElementById:()=>({querySelectorAll:()=>buttons})},
  sdk:{isSupported:async()=>true,getMessaging:()=>({}),getToken:async()=> 'sample',deleteToken:async()=>true},
  window:{isSecureContext:true,Notification:{},PushManager:{}},
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
 });
 vm.runInContext(fs.readFileSync(__dirname+'/../../app/push.js','utf8').replace('export async','async').replace(/const sdk=await import\(.*?\);/,''),browser);
 await browser.setupPush({current:()=>true,user:{uid:'1',email:'test@example.invalid'},db:{
 doc:()=>({}),serverTimestamp:()=>1,setDoc:async(_,d)=>writes.push(d),deleteDoc:async()=>{removed=true}}});
 assert.equal(clicks,0);assert.equal(writes.length,0);
 await buttons[0].onclick();assert.equal(clicks,1);assert(writes[0].published&&!writes[0].preview);
 browser.Notification.permission='granted';
 await buttons[1].onclick();assert(writes[1].preview&&writes[1].published);
 await buttons[0].onclick();assert(writes[2].preview&&!writes[2].published);
 await buttons[1].onclick();assert(removed);assert.equal(storage.size,0);
 console.log('Passed device permission and independent opt-in and removal tests');
}
testPreferences().catch(e=>{console.error(e);process.exitCode=1});
