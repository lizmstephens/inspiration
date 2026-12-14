import { firebaseConfig } from './firebase-config.js';
const dialog = document.createElement('dialog');
dialog.className = 'dh-reflection-dialog';
dialog.innerHTML = `<div class="dh-reflection-header"><h2>Add your reflection</h2><button type="button" class="dh-close" aria-label="Close">×</button></div>
<p class="dh-story"></p><p class="dh-account"></p>
<button type="button" class="dh-signin" hidden>Sign in with Google</button>
<button type="button" class="dh-signout" hidden>Sign out</button>
<form hidden>
<div class="dh-disclosure">Your byline comes from your contributor record. <a href="privacy.html#choices" target="_blank" rel="noopener">Check your choices or request a different byline</a> before submitting. Please leave out private details about yourself or others.</div>
<label>Name for the editor <input name="displayName" maxlength="100" required autocomplete="name"></label>
<label><span class="dh-field-label">Your Independent Reflection</span> <textarea name="reflection" rows="7" maxlength="12000" required placeholder="What did this story make you think about?"></textarea></label>
<label class="dh-consent"><input type="checkbox" name="consent" required> <span class="dh-consent-copy">I agree to publication of this reflection with my contributor byline on the public Daily Hummingbird website. My sign-in email stays private. I can withdraw permission by contacting Liz.</span></label>
<button type="submit">Submit independent reflection</button>
</form><p class="dh-status" role="status" aria-live="polite"></p>`;
document.body.append(dialog);
const $ = (s) => dialog.querySelector(s);
const form = $('form'), signIn = $('.dh-signin'), signOut = $('.dh-signout'), status = $('.dh-status');
let story = null, user = null, backendPromise = null, busy = false, approval = null, authReady = false, checkGeneration = 0;
let landingStatus='', landingBusy=false, preview=null, previewStatus='Checking for your preview…', previewGeneration=0, previewExpiresTimer=null;
let previewContributed=false, contributionGeneration=0, checkedContribution=null;
let previews=[];
const week=document.createElement('dialog');
week.className='dh-reflection-dialog dh-week';
week.setAttribute('aria-labelledby','week-heading');
week.innerHTML='<form method="dialog"><button aria-label="Close previews">×</button></form><h2 id="week-heading">Your Preview Inspirations</h2><div></div><p role="status"></p>';
document.body.append(week);
const weekList=week.querySelector('div');
function publicationDay(iso){
  const d=new Date(iso+'T12:00:00Z'),day=d.getUTCDate();
  const suffix=day>=11&&day<=13?'th':({1:'st',2:'nd',3:'rd'}[day%10]||'th');
  return day+suffix+' '+d.toLocaleDateString('en-GB',{month:'long',timeZone:'UTC'});
}
function showWeek(){
  weekList.replaceChildren();
  week.querySelector('p').textContent='';
  const uid=user.uid,email=user.email;
  for(const item of previews){
    const button=document.createElement('button'),label=document.createElement('small');
    button.type='button';
    button.dataset.previewId=item.id;
    label.textContent='Publishes '+publicationDay(item.date);
    button.append(label,document.createTextNode(item.title));
    weekList.append(button);
    connect().then(b=>readOwnReflection(b,uid,email,item.id)).then(own=>{
      if(own&&user?.uid===uid&&button.isConnected)label.textContent+=' · Reflection saved';
    }).catch(()=>{});
  }
  week.showModal();
  week.scrollTop=0;
}
function clearPreview(){previews=[];week.close();weekList.replaceChildren();++previewGeneration;clearTimeout(previewExpiresTimer);preview=null;previewContributed=false;previewStatus='Checking for your preview…';document.dispatchEvent(new Event('dh:clear-private-preview'));}
function setStatus(s){status.textContent=s}
function paintLanding(){
  document.querySelectorAll('.dh-welcome-account').forEach(panel=>{
    const get=s=>panel.querySelector(s);
    const firstName=user?.displayName?.trim().split(/\s+/)[0];
    get('[data-dh-greeting]').textContent=firstName?'Welcome '+firstName:'Welcome';
    const invite=get('[data-dh-invite]');
    if(invite)invite.hidden=!authReady||!!user;
    get('[data-dh-access]').textContent=!authReady?'Checking sign-in…':!user?(invite?'':'Sign in for your contributor preview.'):approval===null?'Checking contributor access…':approval===true?'':approval===false?'Contributor access needs approval.':'Unable to verify contributor access.';
    const join=get('[data-dh-join]');
    if(join)join.hidden=approval===true;
    get('[data-dh-login]').hidden=!authReady||!!user;
    get('[data-dh-logout]').hidden=!user;
    get('[data-dh-login]').disabled=landingBusy;
    get('[data-dh-logout]').disabled=landingBusy;
    get('[data-dh-account-status]').textContent=landingStatus;
  });
  document.querySelectorAll('[data-dh-preview]').forEach(section=>{
    section.hidden=approval!==true;
    const button=section.querySelector('[data-dh-preview-open]');
    const valid=approval===true&&preview&&Date.now()<preview.expiresAt;
    button.hidden=!valid;
    const more=section.querySelector('[data-dh-week]');
    if(more){
      more.hidden=!valid||previews.length<2;
      more.textContent=valid?'View all '+previews.length+' previews →':'';
    }
    section.querySelector('.dh-caption').textContent=valid&&previews.length>1?'Next to be published':'Your Preview Inspiration';
    section.querySelector('[data-dh-preview-title]').textContent=valid?preview.title:'';
    const message=section.querySelector('[data-dh-preview-status]');
    message.hidden=!!valid;
    message.textContent=previewStatus;
    section.querySelector('[data-dh-preview-contributed]').hidden=!valid||!previewContributed;
  });
}
let publishedId;
document.addEventListener('dh:landing-rendered',event=>{
  publishedId=event.detail?.publishedId;
  updateSuggestAccess();
  if(!document.querySelector('.dh-welcome-account,[data-dh-preview]'))return;
  paintLanding();
  if(approval===true&&!preview)loadPreview();
  connect().catch(()=>{landingStatus='Sign-in is temporarily unavailable. Please reload to try again.';paintLanding()});
});
async function loadPreview(selectedId){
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
    const items=d.queue?JSON.parse(d.queue):[{...d,expiresAt}];
    previews=items.filter(x=>x.id&&x.title&&x.summary&&x.expiresAt>Date.now()).slice(0,7);
    if(!previews.length){clearPreview();paintLanding();return null}
    if(preview?.id!==previews[0].id)previewContributed=false;
    preview=previews[0];
    clearTimeout(previewExpiresTimer);
    previewExpiresTimer=setTimeout(()=>{clearPreview();previewStatus='No unpublished discovery is available just now.';paintLanding()},Math.max(0,expiresAt-Date.now()));
    paintLanding();
    try{const own=await readOwnReflection(b,uid,user.email,preview.id);if(generation===previewGeneration&&user?.uid===uid){previewContributed=!!own;paintLanding()}}catch(_){}
    return generation===previewGeneration?(selectedId?previews.find(x=>x.id===selectedId):preview):null;
  }catch(e){
    if(generation!==previewGeneration)return null;
    clearPreview();previewStatus='The private preview is not available yet.';paintLanding();return null;
  }
}
document.addEventListener('click',async e=>{
  const browse=e.target.closest('[data-dh-week]');
  const open=e.target.closest('[data-dh-preview-open],[data-preview-id]');
  if(browse){
    e.preventDefault();
    if(landingBusy||approval!==true)return;
    landingBusy=true;
    try{if(await loadPreview())showWeek()}finally{landingBusy=false}
    return;
  }
  if(open){
    e.preventDefault();
    if(landingBusy||approval!==true)return;
    landingBusy=true;open.disabled=true;
    try{
      const d=await loadPreview(open.dataset.previewId||preview?.id);
      if(d){week.close();document.dispatchEvent(new CustomEvent('dh:open-private-preview',{detail:d}))}
      else if(week.open)week.querySelector('p').textContent='This preview has closed. Reopen the list to refresh it.';
    }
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
  updateSuggestAccess();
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
      if(!u)return;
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
  $('.dh-reflection-header h2').textContent='Your Independent Reflection';
  $('.dh-field-label').textContent='Your Independent Reflection';
  form.elements.reflection.placeholder='What did this story make you think about?';
  form.querySelector('button[type=submit]').textContent='Submit independent reflection';
  setStatus('');
  let stage='Connecting to Firebase';
  try{
    const b=await connect();
    if(!uid||approval!==true)return;
    stage='Checking contribution configuration';
    const config=await b.db.getDocFromServer(b.db.doc(b.firestore,'contributionConfig','current'));
    if(generation!==contributionGeneration||user?.uid!==uid||approval!==true)return;
    if(!config.exists()||config.data().ready!==true){setStatus('The new contribution system has not been enabled yet.');return;}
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
  if(next?.mode!=='reflection')return;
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
  try{const b=await connect();await b.auth.signOut(b.authentication);form.reset();setStatus('Signed out.');}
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
    if(!story.expiresAt||Date.now()>=story.expiresAt)throw new Error('Reflection period closed');
    await b.db.setDoc(b.db.doc(b.firestore,'blindReflectionRequests',user.email,'entries',String(story.id)),{...data,reflection});
    form.elements.consent.checked=false;
    form.querySelector('button[type=submit]').textContent='Save revised reflection';
    if(preview?.id===story.id){previewContributed=true;paintLanding()}
    setStatus('Thank you! Your Independent Reflection is saved for review. You can revise it until publication.');
  }catch(e){setStatus('Your contribution could not be submitted. Your text is still here; please try again.')}
  finally{busy=false;form.querySelector('button[type=submit]').disabled=false;signOut.disabled=false}
});

// Only the link is shown in the Suggestions sheet.
const suggestButton=document.createElement('button');
suggestButton.type='button';
suggestButton.className='dh-caption dh-suggest-button';
suggestButton.textContent='Suggest your own Inspiration';
suggestButton.setAttribute('aria-haspopup','dialog');
const suggestion=document.createElement('dialog');
suggestion.className='dh-reflection-dialog dh-suggestion';
suggestion.setAttribute('aria-labelledby','suggest-title');
suggestion.innerHTML=`<div class="dh-reflection-header"><h2 id="suggest-title">Suggest your own Inspiration</h2>
<button type="button" class="dh-close" aria-label="Close">×</button></div>
<p>Share a public link only. Your suggestion is linked to your account and may be reviewed by AI. Please leave out personal information and access codes. <a href="privacy.html" target="_blank" rel="noopener">Privacy</a></p>
<form>
<label>Link<input type="url" name="source" maxlength="2048" placeholder="https://" required autofocus inputmode="url"></label>
<button type="submit">Submit suggestion</button>
<div class="dh-status" role="status"></div>
</form>`;
const proposal=suggestion.querySelector('form');
const notice=proposal.querySelector('[role=status]');
let proposer=null;
function updateSuggestAccess(){
  const uid=approval===true&&user?user.uid:null;
  if(uid!==proposer){
    suggestion.close();
    proposal.reset();
    proposal.elements.source.setCustomValidity('');
    notice.textContent='';
    proposer=uid;
  }
  if(!uid){suggestButton.remove();suggestion.remove();return}
  const daily=document.querySelector('#book .dh-daily');
  if(daily&&!daily.contains(suggestButton))daily.append(suggestButton);
  if(!suggestion.isConnected)document.body.append(suggestion);
}
function canSuggest(){return !!proposer&&user?.uid===proposer&&approval===true}
suggestButton.onclick=e=>{
  e.stopPropagation();
  if(canSuggest()){notice.textContent='';suggestion.showModal()}
};
suggestion.querySelector('.dh-close').onclick=()=>suggestion.close();
proposal.oninput=e=>{notice.textContent='';e.target.setCustomValidity('')};
const submitSuggestion=proposal.querySelector('button[type=submit]');
proposal.onsubmit=async e=>{
  e.preventDefault();
  if(!canSuggest()||submitSuggestion.disabled)return;
  const field=proposal.elements.source;
  let url;
  try{
    const raw=field.value.trim();
    const parsed=new URL(raw);
    if(!/^https?:\/\//i.test(raw)||/\s/.test(raw)||parsed.username||parsed.password||
       !parsed.hostname.includes('.')||parsed.href.length>2048)throw new Error();
    url=parsed.href;
  }catch{
    field.setCustomValidity('Please enter a single web link starting with https:// or http://.');
    field.reportValidity();
    return;
  }
  const uid=proposer;
  submitSuggestion.disabled=true;
  field.readOnly=true;
  notice.textContent='Submitting…';
  try{
    const b=await connect();
    if(!canSuggest()||uid!==proposer)return;
    if(!publishedId)throw new Error('No published discovery');
    // The existing contributor sync needs a published ID for routing.
    // A reserved submission ID separates links from legacy comments.
    const bucket=b.db.collection(b.firestore,'commentRequests');
    const ref=b.db.doc(bucket,'suggestion-'+b.db.doc(bucket).id);
    await b.db.setDoc(ref,{
      uid,email:user.email,name:'Discovery suggestion',storyId:String(publishedId),
      comment:url,consent:true,submittedAt:b.db.serverTimestamp()
    });
    if(uid!==proposer)return;
    proposal.reset();
    notice.textContent='Thank you! Your link has been submitted for consideration.';
  }catch{
    if(uid===proposer)notice.textContent='Your link could not be submitted. Please try again.';
  }finally{
    submitSuggestion.disabled=false;
    field.readOnly=false;
  }
};
