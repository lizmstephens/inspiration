import {setupSignIn,signInOptions,emailEnabled} from './sign-in.js?v=1';
import {firebaseConfig} from './firebase-config.js?v=push1';
const el=id=>document.getElementById(id);
const buttons=[...document.querySelectorAll('[role=switch]:not([data-push])')];
const say=text=>el('status').textContent=text;
const display=(button,value)=>{
  button.setAttribute('aria-checked',String(value));
  button.textContent=value?'On':'Off';
};
async function start(){
  const [app,auth,db]=await Promise.all(['app','auth','firestore'].map(x=>import('https://www.gstatic.com/firebasejs/12.0.0/firebase-'+x+'.js')));
  const instance=app.initializeApp(firebaseConfig), session=auth.getAuth(instance), store=db.getFirestore(instance);
  setupSignIn(auth,session);
  if(emailEnabled)el('login').textContent='Sign in';
  let generation=0;
  el('login').onclick=async()=>{
    try{await signInOptions()}
    catch{say('Sign-in did not complete. Try again or email Liz below.')}
  };
  el('logout').onclick=async()=>{
    try{await auth.signOut(session)}catch{say('Unable to sign out. Please retry.')}
  };
  auth.onAuthStateChanged(session,async user=>{
    const token=++generation;
    const current=()=>token===generation&&session.currentUser?.uid===user?.uid;
    el('settings').hidden=true;
    el('push').hidden=true;
    el('deletion').open=false;
    el('pause').hidden=false;
    const credit=el('credit');
    credit.textContent=user?'Checking the name on your reflections…':'Sign in to see the name used for your reflections.';
    if(user){
      db.getDocFromServer(db.doc(store,'approvedContributors',user.email)).then(snapshot=>{
        if(!current())return;
        const record=snapshot.data();
        const name=record?.active===true && typeof record.byline==='string' && record.byline.trim();
        credit.textContent=name?'Your reflections are currently credited to ':'Your publishing name is unavailable. Please ask Liz to check it.';
        if(name){
          const label=document.createElement('strong');
          label.textContent=name;
          credit.append(label,'.');
        }
      }).catch(()=>{if(current())credit.textContent='Could not load your publishing name. Reload or ask Liz to check it.'});
    }
    el('login').hidden=!!user;
    el('logout').hidden=!user;
    el('account').textContent=user?'Signed in as '+user.email:'Sign in with your registered email address to manage your choices.';
    if(!user){say('');return}
    say('Loading preferences…');
    try{
      const refs=buttons.map(b=>db.doc(store,b.id,user.email));
      const docs=await Promise.all(refs.map(ref=>db.getDocFromServer(ref)));
      if(!current())return;
      buttons.forEach((button,i)=>{
        display(button,docs[i].data()?.enabled===true);
        button.disabled=false;
        button.onclick=async()=>{
          if(!current())return;
          const enabled=button.getAttribute('aria-checked')!=='true';
          buttons.forEach(b=>b.disabled=true);
          say('Saving…');
          try{
            await db.setDoc(refs[i],{enabled,updatedAt:db.serverTimestamp()});
            if(!current())return;
            display(button,enabled);
            say(button.getAttribute('aria-label')+' saved as '+button.textContent.toLowerCase()+'.');
          }catch{if(current())say('Could not save this choice. Please retry or contact Liz.')}
          finally{if(current())buttons.forEach(b=>b.disabled=false)}
        };
      });
      el('settings').hidden=false;
      if(firebaseConfig.pushPublicKey){
        el('push').hidden=false;
        import('./push.js').then(({setupPush})=>setupPush({instance,db,store,user,current,vapidKey:firebaseConfig.pushPublicKey}))
          .catch(()=>{if(current())el('push-status').textContent='Notifications are unavailable. Please reopen Preferences.'});
      }
      el('pause').hidden=true;
      say('');
    }catch(e){if(current())say(e.code==='permission-denied'?'Use an active contributor account or ask Liz for help.':'Cannot load preferences. Please reload or email Liz.')}
  },()=>say('Please reload or use the email links below.'));
}
start().catch(()=>say('Sign-in is unavailable. Please reload or email Liz below.'));
