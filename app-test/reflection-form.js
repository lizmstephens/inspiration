import { firebaseConfig } from './firebase-config.js';
const dialog = document.createElement('dialog');
dialog.className = 'dh-reflection-dialog';
dialog.innerHTML = `<div class="dh-reflection-header"><h2>Add your reflection</h2><button type="button" class="dh-close" aria-label="Close">×</button></div>
<p class="dh-story"></p><div class="dh-discussion" hidden></div><p class="dh-account"></p>
<button type="button" class="dh-signin" hidden>Sign in with Google</button>
<button type="button" class="dh-signout" hidden>Sign out</button>
<form hidden>
<label>Display name <input name="displayName" maxlength="100" required autocomplete="name"></label>
<label><span class="dh-field-label">Your reflection</span> <textarea name="reflection" rows="7" maxlength="12000" required placeholder="What did this story make you think about?"></textarea></label>
<label class="dh-consent"><input type="checkbox" name="consent" required> <span class="dh-consent-copy">I agree that my name and contribution may be published in Daily Hummingbird after review. My email is used to identify my contribution and is not published.</span></label>
<button type="submit">Submit reflection</button>
</form><p class="dh-status" role="status" aria-live="polite"></p>`;
document.body.append(dialog);
const $ = (s) => dialog.querySelector(s);
const form = $('form'), signIn = $('.dh-signin'), signOut = $('.dh-signout'), status = $('.dh-status');
let story = null, user = null, backendPromise = null, busy = false, approval = null, authReady = false, checkGeneration = 0;
let landingStatus='', landingBusy=false, preview=null, previewStatus='Checking for your preview…', previewGeneration=0, previewExpiresTimer=null;
let previewContributed=false, contributionGeneration=0, checkedContribution=null;
function clearPreview(){++previewGeneration;clearTimeout(previewExpiresTimer);preview=null;previewContributed=false;previewStatus='Checking for your preview…';document.dispatchEvent(new Event('dh:clear-private-preview'));}
function setStatus(s){status.textContent=s}
function paintLanding(){
  document.querySelectorAll('.dh-welcome-account').forEach(panel=>{
    const get=s=>panel.querySelector(s);
    get('[data-dh-greeting]').textContent=user&&approval===true?'Welcome, '+(user.displayName||'contributor').split(/\s+/)[0]+'.':'Welcome to the journal.';
    get('[data-dh-access]').textContent=!authReady?'Checking sign-in…':!user?'Sign in to contribute your own reflections.':approval===null?'Checking contributor access…':approval===true?'':approval===false?'Contributions are currently by invitation only.':'Unable to verify contributor access.';
    get('[data-dh-login]').hidden=!authReady||!!user;
    get('[data-dh-logout]').hidden=!user;
    get('[data-dh-login]').disabled=landingBusy;
    get('[data-dh-logout]').disabled=landingBusy;
    get('[data-dh-account-status]').textContent=landingStatus;
    const section=panel.closest('.dh-welcome').querySelector('[data-dh-preview]');
    section.hidden=approval!==true;
    const button=section.querySelector('[data-dh-preview-open]');
    const valid=approval===true&&preview&&Date.now()<preview.expiresAt;
    button.hidden=!valid;
    section.querySelector('[data-dh-preview-title]').textContent=valid?preview.title:'';
    const message=section.querySelector('[data-dh-preview-status]');
    message.hidden=!!valid;
    message.textContent=previewStatus;
    section.querySelector('[data-dh-preview-contributed]').hidden=!valid||!previewContributed;
    section.querySelector('[data-dh-preview-action]').textContent=previewContributed?'Read or view your reflection →':'Read and reflect →';
  });
}
document.addEventListener('dh:landing-rendered',()=>{
  if(!document.querySelector('.dh-welcome-account'))return;
  paintLanding();
  if(approval===true&&!preview)loadPreview();
  connect().catch(()=>{landingStatus='Sign-in is temporarily unavailable. Please reload to try again.';paintLanding()});
});
async function loadPreview(){
  if(approval!==true||!user)return null;
  const generation=++previewGeneration;
  const uid=user.uid;
  try{
    const b=await connect();
    const snap=await b.db.getDocFromServer(b.db.doc(b.firestore,'contributorPreviews','current'));
    if(generation!==previewGeneration||user?.uid!==uid||approval!==true)return null;
    const d=snap.exists()?snap.data():null;
    const expiresAt=d?.expiresAt?.toMillis?.()||0;
    if(!d||!d.id||!d.title||!d.summary||expiresAt<=Date.now()){
      clearPreview();previewStatus='No unpublished discovery is available just now.';paintLanding();return null;
    }
    preview={id:String(d.id),title:String(d.title),date:String(d.date),summary:String(d.summary),discovery:String(d.discovery||''),source:String(d.source||''),expiresAt};
    clearTimeout(previewExpiresTimer);
    previewExpiresTimer=setTimeout(()=>{clearPreview();previewStatus='No unpublished discovery is available just now.';paintLanding()},Math.max(0,expiresAt-Date.now()));
    paintLanding();
    try{const own=await readOwnReflection(b,uid,user.email,preview.id);if(generation===previewGeneration&&user?.uid===uid){previewContributed=!!own;paintLanding()}}catch(_){}
    return generation===previewGeneration?preview:null;
  }catch(e){
    if(generation!==previewGeneration)return null;
    clearPreview();previewStatus='The private preview is not available yet.';paintLanding();return null;
  }
}
document.addEventListener('click',async e=>{
  const open=e.target.closest('[data-dh-preview-open]');
  if(open){
    e.preventDefault();
    if(landingBusy||approval!==true)return;
    landingBusy=true;open.disabled=true;
    try{const d=await loadPreview();if(d)document.dispatchEvent(new CustomEvent('dh:open-private-preview',{detail:d}));}
    finally{landingBusy=false;open.disabled=false;}
    return;
  }
  const btn=e.target.closest('[data-dh-login],[data-dh-logout]');
  if(!btn||landingBusy||busy)return;
  landingBusy=true;landingStatus='';paintLanding();
  try{
    const b=await connect();
    if(btn.hasAttribute('data-dh-login'))await b.auth.signInWithPopup(b.authentication,new b.auth.GoogleAuthProvider());
    else {await b.auth.signOut(b.authentication);form.reset();landingStatus='Signed out.';}
  }catch(e){landingStatus='Google sign-in or sign-out did not complete. Please try again in your browser.';}
  finally{landingBusy=false;paintLanding();}
});
function showAccount(){
  $('.dh-account').textContent=!authReady?'Checking sign-in…':!user?'Sign in with Google to contribute.':approval===null?'Checking contributor access…':approval===true?'Signed in as '+user.email:approval===false?'Daily Hummingbird is currently an invitation-only contributor community. You are welcome to explore the published journal.':'Unable to verify contributor access. Please try signing in again.';
  signIn.hidden=!authReady||!!user;signOut.hidden=!user;form.hidden=!user||approval!==true||!checkedContribution||checkedContribution.uid!==user.uid||checkedContribution.id!==story?.id||checkedContribution.mode!==story?.mode;
  if(user&&!form.elements.displayName.value)form.elements.displayName.value=user.displayName||'';
  paintLanding();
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
      user=u;approval=null;authReady=true;checkedContribution=null;++contributionGeneration;clearPreview();showAccount();
      if(!u){if(dialog.open&&story?.mode==='comment')prepareContribution();return;}
      try{
        const invitation=await db.getDocFromServer(db.doc(firestore,'approvedContributors',u.email));
        if(generation!==checkGeneration)return;
        approval=invitation.exists()&&invitation.data().active===true;
      }catch(e){if(generation!==checkGeneration)return;approval='error'}
      showAccount();
      if(approval===true)loadPreview();
      if(dialog.open&&story)prepareContribution();
    },()=>{clearPreview();approval='error';showAccount();setStatus('Unable to check sign-in status.');});
    return {auth,db,authentication,firestore};
  })().catch(e=>{backendPromise=null;throw e});
  return backendPromise;
}
// A private reflection is keyed by authenticated email and discovery, not by a random submission ID.
async function readOwnReflection(b,uid,email,id){
  const [mirror,request]=await Promise.all([
    b.db.getDocFromServer(b.db.doc(b.firestore,'myReflections',email,'stories',id)),
    b.db.getDocFromServer(b.db.doc(b.firestore,'blindReflectionRequests',email,'entries',id))
  ]);
  if(user?.uid!==uid)return null;
  const m=mirror.exists()?mirror.data():null;
  const r=request.exists()?request.data():null;
  if(r&&(!m||r.submittedAt?.toMillis?.()>(m.appRevisionAt?.toMillis?.()||0))){
    return {reflection:r.reflection,name:r.name,status:'Needs Review',pending:true};
  }
  return m;
}
async function prepareContribution(){
  if(!story||!dialog.open)return;
  const generation=++contributionGeneration;
  const current=story, uid=user?.uid, email=user?.email;
  checkedContribution=null;form.hidden=true;
  const comment=current.mode==='comment';
  $('.dh-reflection-header h2').textContent=comment?'Conversation':'Your reflection';
  $('.dh-field-label').textContent=comment?'Add a comment':'Your reflection';
  form.elements.reflection.placeholder=comment?'What would you like to add to the conversation?':'What did this story make you think about?';
  form.querySelector('button[type=submit]').textContent=comment?'Submit comment':'Submit reflection';
  const discussion=$('.dh-discussion');
  discussion.replaceChildren();discussion.hidden=!comment;
  setStatus('');
  let stage='Connecting to Firebase';
  try{
    const b=await connect();
    if(comment){
      stage='Reading published comments for '+current.id;
      const snap=await b.db.getDocsFromServer(b.db.collection(b.firestore,'publishedComments',current.id,'entries'));
      if(generation!==contributionGeneration)return;
      const entries=snap.docs.map(x=>x.data()).sort((a,b)=>(a.date||'').localeCompare(b.date||''));
      if(!entries.length){const p=document.createElement('p');p.textContent='No comments yet.';discussion.append(p)}
      for(const entry of entries){
        const a=document.createElement('article'),name=document.createElement('strong'),body=document.createElement('p');
        name.textContent=entry.name||'Contributor';body.textContent=entry.comment||'';
        a.append(name,body);discussion.append(a);
      }
    }
    if(!uid||approval!==true)return;
    stage='Checking contribution configuration';
    const config=await b.db.getDocFromServer(b.db.doc(b.firestore,'contributionConfig','current'));
    if(generation!==contributionGeneration||user?.uid!==uid||approval!==true)return;
    if(!config.exists()||config.data().ready!==true){setStatus('The new contribution system has not been enabled yet.');return;}
    if(!comment){
      if(!current.expiresAt||Date.now()>=current.expiresAt){setStatus('Independent reflections have closed for this story.');return;}
      stage='Reading your existing reflection';
      const existing=await readOwnReflection(b,uid,email,current.id);
      if(generation!==contributionGeneration||user?.uid!==uid||approval!==true)return;
      if(existing){
        form.elements.reflection.value=existing.reflection||'';
        if(existing.name)form.elements.displayName.value=existing.name;
        form.querySelector('button[type=submit]').textContent='Save revised reflection';
        setStatus('You have already contributed. '+(existing.pending?'Your latest version is awaiting synchronisation.':'Status: '+(existing.status||'Received')+'.')+' You can revise it until publication.');
        if(preview?.id===current.id){previewContributed=true;paintLanding();}
      }
    }
    checkedContribution={uid,id:current.id,mode:current.mode};
    showAccount();
  }catch(e){
    if(generation!==contributionGeneration)return;
    const code=e?.code||'unknown';
    console.warn('Daily Hummingbird contribution check:',stage,code);
    const hint=code==='permission-denied'?'Firebase refused access. Check the published Firestore rules and story registration.':code==='unavailable'?'Firebase could not be reached. Check your connection and try again.':'The contribution check did not complete.';
    setStatus(stage+' — '+code+'. '+hint);
  }
}
document.addEventListener('dh:add-reflection',async e=>{
  if(busy)return;
  const next=e.detail;
  if(story?.id!==next.id||story?.mode!==next.mode)form.reset();
  story=next;checkedContribution=null;form.hidden=true;
  $('.dh-story').textContent=story.title;
  if(!dialog.open)dialog.showModal();
  try{await connect();showAccount();await prepareContribution()}catch(e){setStatus('Sign-in is temporarily unavailable. Please try again.')}
});
document.addEventListener('dh:clear-private-preview',()=>{
  if(story?.mode==='reflection'&&dialog.open){checkedContribution=null;++contributionGeneration;form.hidden=true;dialog.close();form.reset();}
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
  try{const b=await connect();await b.auth.signOut(b.authentication);form.reset();setStatus('Signed out.');if(story?.mode==='comment'&&dialog.open)prepareContribution();}
  catch(e){setStatus('Unable to sign out. Please try again.')}
});
form.addEventListener('submit',async e=>{
  e.preventDefault();if(busy||!story||!user||approval!==true||!checkedContribution||checkedContribution.uid!==user.uid||checkedContribution.id!==story.id||checkedContribution.mode!==story.mode)return;
  const name=form.elements.displayName.value.trim(), reflection=form.elements.reflection.value.trim();
  if(!name||!reflection){setStatus('Please enter your name and contribution.');return}
  busy=true;form.querySelector('button[type=submit]').disabled=true;signOut.disabled=true;setStatus('Submitting…');
  try{
    const b=await connect();
    const data={uid:user.uid,email:user.email,name,storyId:String(story.id),consent:true,submittedAt:b.db.serverTimestamp()};
    if(story.mode==='comment'){
      await b.db.addDoc(b.db.collection(b.firestore,'commentRequests'),{...data,comment:reflection});
      form.reset();form.elements.displayName.value=user.displayName||name;
      setStatus('Thank you! Your comment is awaiting review.');
    }else{
      if(!story.expiresAt||Date.now()>=story.expiresAt)throw new Error('Reflection period closed');
      await b.db.setDoc(b.db.doc(b.firestore,'blindReflectionRequests',user.email,'entries',String(story.id)),{...data,reflection});
      form.elements.consent.checked=false;
      form.querySelector('button[type=submit]').textContent='Save revised reflection';
      if(preview?.id===story.id){previewContributed=true;paintLanding()}
      setStatus('Thank you! Your reflection is saved for review. You can revise it until publication.');
    }
  }catch(e){setStatus('Your contribution could not be submitted. Your text is still here; please try again.')}
  finally{busy=false;form.querySelector('button[type=submit]').disabled=false;signOut.disabled=false}
});
