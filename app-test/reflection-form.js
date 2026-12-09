import { firebaseConfig } from './firebase-config.js';
const dialog = document.createElement('dialog');
dialog.className = 'dh-reflection-dialog';
dialog.innerHTML = `<div class="dh-reflection-header"><h2>Add your reflection</h2><button type="button" class="dh-close" aria-label="Close">×</button></div>
<p class="dh-story"></p><p class="dh-account"></p>
<button type="button" class="dh-signin" hidden>Sign in with Google</button>
<button type="button" class="dh-signout" hidden>Sign out</button>
<form hidden>
<label>Display name <input name="displayName" maxlength="100" required autocomplete="name"></label>
<label>Your reflection <textarea name="reflection" rows="7" maxlength="12000" required placeholder="What did this story make you think about?"></textarea></label>
<label class="dh-consent"><input type="checkbox" name="consent" required> I agree that my name and reflection may be published in Daily Hummingbird after review. My email is used to identify my contribution and is not published.</label>
<button type="submit">Submit reflection</button>
</form><p class="dh-status" role="status" aria-live="polite"></p>`;
document.body.append(dialog);
const $ = (s) => dialog.querySelector(s);
const form = $('form'), signIn = $('.dh-signin'), signOut = $('.dh-signout'), status = $('.dh-status');
let story = null, user = null, backendPromise = null, busy = false, approval = null, authReady = false, checkGeneration = 0;
function setStatus(s){status.textContent=s}
function showAccount(){
  $('.dh-account').textContent=!authReady?'Checking sign-in…':!user?'Sign in with Google to contribute.':approval===null?'Checking contributor access…':approval===true?'Signed in as '+user.email:approval===false?'Daily Hummingbird is currently an invitation-only contributor community. You are welcome to explore the published journal.':'Unable to verify contributor access. Please try signing in again.';
  signIn.hidden=!authReady||!!user;signOut.hidden=!user;form.hidden=!user||approval!==true;
  if(user&&!form.elements.displayName.value)form.elements.displayName.value=user.displayName||'';
}
async function connect(){
  if(!firebaseConfig)throw new Error('Google sign-in is not configured yet.');
  if(!backendPromise)backendPromise=(async()=>{
    const version='12.0.0';
    const [app,auth,db]=await Promise.all(['app','auth','firestore'].map(x=>import('https://www.gstatic.com/firebasejs/'+version+'/firebase-'+x+'.js')));
    const a=app.initializeApp(firebaseConfig), authentication=auth.getAuth(a), firestore=db.getFirestore(a);
    auth.onAuthStateChanged(authentication,async u=>{
      const generation=++checkGeneration;
      if(user&&user.uid!==u?.uid)form.reset();
      user=u;approval=null;authReady=true;showAccount();
      if(!u)return;
      try{
        const invitation=await db.getDocFromServer(db.doc(firestore,'approvedContributors',u.email));
        if(generation!==checkGeneration)return;
        approval=invitation.exists()&&invitation.data().active===true;
      }catch(e){if(generation!==checkGeneration)return;approval='error'}
      showAccount();
    },()=>setStatus('Unable to check sign-in status.'));
    return {auth,db,authentication,firestore};
  })().catch(e=>{backendPromise=null;throw e});
  return backendPromise;
}
document.addEventListener('dh:add-reflection',async e=>{
  if(busy)return;
  const next=e.detail;
  if(story?.id!==next.id)form.reset();
  story=next;
  $('.dh-story').textContent=story.title;
  setStatus('');
  if(!dialog.open)dialog.showModal();
  if(!firebaseConfig){$('.dh-account').textContent='Online contributions are not enabled yet.';return}
  try{await connect();showAccount()}catch(e){setStatus('Sign-in is temporarily unavailable. Please try again.')}
});
$('.dh-close').addEventListener('click',()=>{if(!busy)dialog.close()});
dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
signIn.addEventListener('click',async()=>{
  signIn.disabled=true;setStatus('');
  try{const b=await connect();await b.auth.signInWithPopup(b.authentication,new b.auth.GoogleAuthProvider())}
  catch(e){setStatus('Google sign-in did not complete. Please try again or open the journal in your browser.')}
  finally{signIn.disabled=false}
});
signOut.addEventListener('click',async()=>{
  if(busy)return;
  try{const b=await connect();await b.auth.signOut(b.authentication);form.reset();setStatus('Signed out.')}
  catch(e){setStatus('Unable to sign out. Please try again.')}
});
form.addEventListener('submit',async e=>{
  e.preventDefault();if(busy||!story||!user||approval!==true)return;
  const name=form.elements.displayName.value.trim(), reflection=form.elements.reflection.value.trim();
  if(!name||!reflection){setStatus('Please enter your name and reflection.');return}
  busy=true;form.querySelector('button[type=submit]').disabled=true;signOut.disabled=true;setStatus('Submitting…');
  try{
    const b=await connect();
    await b.db.addDoc(b.db.collection(b.firestore,'reflectionSubmissions'),{uid:user.uid,email:user.email,name,storyId:String(story.id),reflection,consent:true,submittedAt:b.db.serverTimestamp()});
    form.reset();form.elements.displayName.value=user.displayName||name;
    setStatus('Thank you! Your reflection has been submitted for review.');
  }catch(e){setStatus('Your reflection could not be submitted. Your text is still here; please try again.')}
  finally{busy=false;form.querySelector('button[type=submit]').disabled=false;signOut.disabled=false}
});
