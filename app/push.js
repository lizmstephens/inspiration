// One private registration per browser installation. No background permission prompts.
const localKey='dh-push-device-v1';
const load=()=>JSON.parse(localStorage.getItem(localKey)||'null');
const save=value=>localStorage.setItem(localKey,JSON.stringify(value));
const ios=()=>/iPad|iPhone|iPod/.test(navigator.userAgent)||
  (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);

export async function setupPush({instance,db,store,user,current,vapidKey}){
  if(!current())return;
  const section=document.getElementById('push');
  const status=document.getElementById('push-status');
  const buttons=[...section.querySelectorAll('button[data-push]')];
  const report=message=>{if(current())status.textContent=message};
  const lock=busy=>buttons.forEach(b=>b.disabled=busy);
  let device=load();
  const choices={published:false,preview:false};
  function paint(){
    if(!current())return;
    for(const b of buttons){
      const on=!!choices[b.dataset.push];
      b.setAttribute('aria-checked',String(on));
      b.textContent=on?'On':'Off';
    }
  }
  lock(true);
  paint();
  if(ios()&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches){
    report('On iPhone or iPad, use Safari’s Share menu to add Hummingbird to your Home Screen. Open it there to enable alerts on iOS 16.4 or later.');
    return;
  }
  if(!window.isSecureContext||!('Notification' in window)||!('serviceWorker' in navigator)||!('PushManager' in window)){
    report('This browser does not support push notifications.');return;
  }
  const sdk=await import('https://www.gstatic.com/firebasejs/12.0.0/firebase-messaging.js');
  if(!current())return;
  if(!await sdk.isSupported()){report('Notifications are unavailable in this browser.');return}
  if(!current())return;
  const messaging=sdk.getMessaging(instance);
  if(device&&device.uid!==user.uid){
    report('Another account has notifications set up on this device. Sign in to that account to turn them off first.');
    return;
  }
  const ref=id=>db.doc(store,'pushDevices',id);
  const blocked='Notifications are blocked. Allow them in your device or browser settings and reopen Preferences.';
  async function update(next){
    const active=next.published||next.preview;
    if(active){
      if(Notification.permission!=='granted'){
        const result=await Notification.requestPermission();
        if(result!=='granted'){report(result==='denied'?blocked:'Permission was not granted. No alerts enabled.');return;}
      }
      if(!current())return;
      await navigator.serviceWorker.register('./hummingbird-push.js',{scope:'./'});
      const serviceWorkerRegistration=await navigator.serviceWorker.ready;
      const token=await sdk.getToken(messaging,{serviceWorkerRegistration,vapidKey});
      if(!token||!current())throw Error('No registration');
      if(!device||device.uid!==user.uid){
        device={uid:user.uid,id:crypto.randomUUID()};
        save(device);
      }
      await db.setDoc(ref(device.id),{uid:user.uid,email:user.email,token,...next,updatedAt:db.serverTimestamp()});
    }else if(device?.uid===user.uid){
      await db.deleteDoc(ref(device.id));
      localStorage.removeItem(localKey);
      device=null;
      await sdk.deleteToken(messaging).catch(()=>{});
    }
    Object.assign(choices,next);paint();
    report(active?'Notification choices saved on this device.':'Notifications are off on this device.');
  }
  if(device?.uid===user.uid){
    const snapshot=await db.getDocFromServer(ref(device.id));
    if(!current())return;
    const record=snapshot.data();
    if(record){
      choices.published=record.published===true;
      choices.preview=record.preview===true;
      paint();
    }else{
      device=null;
      localStorage.removeItem(localKey);
    }
  }
  if(!current())return;
  report(Notification.permission==='denied'?blocked:'Alerts stay on this device when you sign out. Switch them off before sharing it.');
  for(const b of buttons)b.onclick=async()=>{
    if(!current())return;
    lock(true);
    const kind=b.dataset.push;
    try{await update({...choices,[kind]:!choices[kind]})}
    catch{report('Could not save the notification choice. Check your connection and try again.')}
    finally{if(current())lock(false)}
  };
  lock(false);
}
