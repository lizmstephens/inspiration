import {firebaseConfig} from './firebase-config.js';
const el=id=>document.getElementById(id);
const buttons=[...document.querySelectorAll('[role=switch]')];
const say=text=>el('status').textContent=text;
const display=(button,value)=>{
  button.setAttribute('aria-checked',String(value));
  button.textContent=value?'On':'Off';
};
async function start(){
  const [app,auth,db]=await Promise.all(['app','auth','firestore'].map(x=>import('https://www.gstatic.com/firebasejs/12.0.0/firebase-'+x+'.js')));
  const instance=app.initializeApp(firebaseConfig), session=auth.getAuth(instance), store=db.getFirestore(instance);
  let generation=0;
  el('login').onclick=async()=>{
    try{await auth.signInWithPopup(session,new auth.GoogleAuthProvider())}
    catch{say('Sign-in did not complete. Try again or email Liz below.')}
  };
  el('logout').onclick=async()=>{
    try{await auth.signOut(session)}catch{say('Unable to sign out. Please retry.')}
  };
  auth.onAuthStateChanged(session,async user=>{
    const token=++generation;
    const current=()=>token===generation&&session.currentUser?.uid===user?.uid;
    el('settings').hidden=true;
    el('login').hidden=!!user;
    el('logout').hidden=!user;
    el('account').textContent=user?'Signed in as '+user.email:'Sign in with your registered Google account to manage your choices.';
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
      say('');
    }catch(e){if(current())say(e.code==='permission-denied'?'Use an active contributor account or ask Liz for help.':'Cannot load preferences. Please reload or email Liz.')}
  },()=>say('Please reload or use the email links below.'));
}
start().catch(()=>say('Sign-in is unavailable. Please reload or email Liz below.'));
