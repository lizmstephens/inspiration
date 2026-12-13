import { firebaseConfig } from './firebase-config.js';
const dialog = document.createElement('dialog');
dialog.className = 'dh-reflection-dialog';
dialog.innerHTML = `<div class="dh-reflection-header"><h2>Add your reflection</h2><button type="button" class="dh-close" aria-label="Close">×</button></div>
<p class="dh-story"></p><p class="dh-account"></p>
<button type="button" class="dh-signin" hidden>Sign in with Google</button>
<button type="button" class="dh-signout" hidden>Sign out</button>
<form hidden>
<a href="privacy.html" target="_blank" rel="noopener">How we use your reflection</a><label>Display name <input name="displayName" maxlength="100" required autocomplete="name"></label>
<label><span class="dh-field-label">Your Independent Reflection</span> <textarea name="reflection" rows="7" maxlength="12000" required placeholder="What did this story make you think about?"></textarea></label>
<label class="dh-consent"><input type="checkbox" name="consent" required> <span class="dh-consent-copy">I agree that my name and contribution may be published in Daily Hummingbird after review. My email is used to identify my contribution and is not published.</span></label>
<button type="submit">Submit independent reflection</button>
</form><p class="dh-status" role="status" aria-live="polite"></p>`;
document.body.append(dialog);
const $ = (s) => dialog.querySelector(s);
const form = $('form'), signIn = $('.dh-signin'), signOut = $('.dh-signout'), status = $('.dh-status');
let story = null, user = null, backendPromise = null, busy = false, approval = null, authReady = false, checkGeneration = 0;
let landingStatus='', landingBusy=false, preview=null, previewStatus='Checking for your preview…', previewGeneration=0, previewExpiresTimer=null;
let contributionGeneration=0, checkedContribution=null;
let queue=[], publicIds=new Set(), daily=null, saving=false, mailStatus='', mailGeneration=0;
function clearPreview(){
  ++previewGeneration;
  clearTimeout(previewExpiresTimer);
  preview=null;
  queue=[];
  previewStatus='Checking for previews…';
  document.dispatchEvent(new Event('dh:clear-private-preview'));
}
function markSaved(id){
  const item=queue.find(x=>x.id===id);
  if(item){item.saved=true;paintLanding()}
}
function paintMail(panel){
  const area=panel.querySelector('[data-mail]'), button=area.querySelector('button');
  area.hidden=approval!==true;
  button.hidden=daily===null;
  button.disabled=saving;
  button.setAttribute('role','switch');
  button.setAttribute('aria-label','Daily emails');
  button.setAttribute('aria-checked',String(daily===true));
  button.textContent='Daily emails · '+(daily?'On':'Off');
  area.querySelector('small').textContent=mailStatus;
  area.querySelector('a').hidden=daily!==null;
}
async function loadPreferenceOnReturn(){
  const uid=user?.uid;
  if(!uid||saving)return;
  const b=await connect();
  if(user?.uid===uid&&!saving&&approval===true)await loadMail(b,uid);
}
async function loadMail(b,uid){
  const version=++mailGeneration;
  try{
    const ref=b.db.doc(b.firestore,'dailyEmailPreferences',user.email);
    const result=await b.db.getDocFromServer(ref);
    if(version!==mailGeneration||user?.uid!==uid||approval!==true)return;
    daily=result.exists()?result.data().enabled===true:false;
    mailStatus='';
  }catch{
    if(version!==mailGeneration)return;
    daily=null;mailStatus='Email settings unavailable.';
  }
  paintLanding();
}
document.addEventListener('click',async event=>{
  if(!event.target.closest('[data-daily]')||approval!==true||daily===null||saving)return;
  const version=++mailGeneration, uid=user.uid, enabled=!daily;
  saving=true;mailStatus='Saving…';paintLanding();
  try{
    const b=await connect();
    if(version!==mailGeneration||user?.uid!==uid||approval!==true)return;
    await b.db.setDoc(b.db.doc(b.firestore,'dailyEmailPreferences',user.email),
      {enabled,updatedAt:b.db.serverTimestamp()});
    if(version!==mailGeneration)return;
    daily=enabled;mailStatus=enabled?'Daily emails on.':'Daily emails off. You still have preview access.';
  }catch{
    if(version===mailGeneration)mailStatus='Could not save. Please try again.';
  }finally{
    if(version===mailGeneration){saving=false;paintLanding()}
  }
});
function setStatus(s){status.textContent=s}
function paintLanding(){
  document.querySelectorAll('.dh-welcome-account').forEach(panel=>{
    paintMail(panel);
    const get=s=>panel.querySelector(s);
    const firstName=user?.displayName?.trim().split(/\s+/)[0];
    get('[data-dh-greeting]').textContent=firstName?'Welcome '+firstName:'Welcome';
    get('[data-dh-access]').textContent=!authReady?'Checking sign-in…':!user?'Sign in for your contributor preview.':approval===null?'Checking contributor access…':approval===true?'':approval===false?'Contributions are currently by invitation only.':'Unable to verify contributor access.';
    get('[data-dh-login]').hidden=!authReady||!!user;
    get('[data-dh-logout]').hidden=!user;
    get('[data-dh-login]').disabled=landingBusy;
    get('[data-dh-logout]').disabled=landingBusy;
    get('[data-dh-account-status]').textContent=landingStatus;
  });
  document.querySelectorAll('[data-dh-preview]').forEach(section=>{
    section.hidden=approval!==true;
    const list=section.querySelector('[data-queue]');
    list.replaceChildren();
    const items=approval===true?queue.filter(valid):[];
    section.querySelector('[data-queue-heading]').textContent=items.length>1?'Your Preview Inspirations':'Your Preview Inspiration';
    for(const d of items){
      const button=section.querySelector('template').content.firstElementChild.cloneNode(true);
      button.dataset.dhPreviewOpen=d.id;
      button.querySelector('span').textContent=d.title;
      const note=button.querySelector('small');
      const due=d.planned?new Date(d.planned+'T12:00:00Z'):null;
      const day=due?.getUTCDate();
      const suffix=day>=11&&day<=13?'th':({1:'st',2:'nd',3:'rd'}[day%10]||'th');
      const label=due&&due.getTime()>=Date.now()-43200000
        ?'Publication planned for '+day+suffix+' '+due.toLocaleString('en-GB',{month:'long',timeZone:'UTC'})
        :'Open until publication';
      note.textContent=(d.saved?'Reflection saved · ':'')+label;
      list.append(button);
    }
    section.querySelector('[data-dh-preview-status]').textContent=previewStatus;

  });
}
let publishedId;
document.addEventListener('dh:landing-rendered',event=>{
  publishedId=event.detail?.publishedId;
  publicIds=new Set(event.detail?.publicIds||[]);
  updateSuggestAccess();
  if(!document.querySelector('.dh-welcome-account,[data-dh-preview]'))return;
  paintLanding();
  if(approval===true&&!landingBusy){loadPreview();loadPreferenceOnReturn()}
  connect().catch(()=>{landingStatus='Sign-in is temporarily unavailable. Please reload to try again.';paintLanding()});
});
function valid(d){
  return d?.id&&d.title&&d.summary&&!publicIds.has(d.id)&&d.expiresAt>Date.now();
}
async function loadPreview(selected){
  if(approval!==true||!user)return null;
  const generation=++previewGeneration;
  const {uid,email}=user;
  const current=()=>generation===previewGeneration&&user?.uid===uid&&approval===true;
  try{
    const b=await connect();
    const read=async(group,key)=>{
      const snap=await b.db.getDocFromServer(b.db.doc(b.firestore,group,key));
      return snap.exists()?snap.data():null;
    };
    const index=await read('contributionConfig','queue');
    if(!index)throw new Error('No queue');
    if(!current())return null;
    const ids=[...new Set(JSON.parse(index.ids))];
    const results=await Promise.allSettled(ids.map(async key=>{
      const d=await read('emailedPreviews',key);
      if(!d||key!==d.id)return null;
      const item={id:String(d.id),title:d.title,date:d.date,summary:d.summary,source:d.source||'',planned:d.planned,expiresAt:d.expiresAt?.toMillis?.()||0};
      if(!valid(item)||!current())return null;
      try{item.saved=!!await readOwnReflection(b,uid,email,item.id)}catch{}
      return item;
    }));
    if(!current())return null;
    const previous=queue;
    queue=results.map(r=>r.value).filter(valid).sort((a,b)=>a.expiresAt-b.expiresAt);
    preview=queue[0]||null;
    previewStatus=results.some(r=>r.status==='rejected')?'Some previews are unavailable.':preview?'':'No emailed discoveries are awaiting publication.';
    for(const old of previous){
      if(!queue.some(d=>d.id===old.id))
        document.dispatchEvent(new CustomEvent('dh:clear-private-preview',{detail:{id:old.id}}));
    }
    clearTimeout(previewExpiresTimer);
    if(preview){
      const remaining=preview.expiresAt-Date.now();
      previewExpiresTimer=setTimeout(()=>loadPreview(),Math.min(2147483647,Math.max(0,remaining)));
    }
    if(story){
      const refreshed=queue.find(d=>d.id===story.id);
      if(refreshed)story.expiresAt=refreshed.expiresAt;
    }
    paintLanding();
    return queue.find(d=>d.id===selected)||null;
  }catch{
    if(current()){clearPreview();previewStatus='Could not load previews.';paintLanding()}
    return null;
  }
}
document.addEventListener('click',async e=>{
  const open=e.target.closest('[data-dh-preview-open]');
  if(open){
    e.preventDefault();
    if(landingBusy||approval!==true)return;
    landingBusy=true;open.disabled=true;
    try{const d=await loadPreview(open.dataset.dhPreviewOpen);if(d)document.dispatchEvent(new CustomEvent('dh:open-private-preview',{detail:d}));}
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
      ++mailGeneration;daily=null;saving=false;mailStatus='';
      user=u;approval=null;authReady=true;checkedContribution=null;++contributionGeneration;clearPreview();showAccount();
      if(!u)return;
      try{
        const invitation=await db.getDocFromServer(db.doc(firestore,'approvedContributors',u.email));
        if(generation!==checkGeneration)return;
        approval=invitation.exists()&&invitation.data().active===true;
      }catch(e){if(generation!==checkGeneration)return;approval='error'}
      showAccount();
      if(approval===true){loadPreview();loadMail({db,firestore},u.uid)}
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
      markSaved(current.id);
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
  const available=queue.find(d=>d.id===next.id&&valid(d));
  if(!available){setStatus('Preview unavailable.');return}
  story={...next,expiresAt:available.expiresAt};checkedContribution=null;form.hidden=true;
  $('.dh-story').textContent=story.title;
  if(!dialog.open)dialog.showModal();
  try{await connect();showAccount();await prepareContribution()}catch(e){setStatus('Sign-in is temporarily unavailable. Please try again.')}
});
document.addEventListener('dh:clear-private-preview',event=>{
  if(event.detail?.id&&event.detail.id!==story?.id)return;
  if(story?.mode==='reflection'){checkedContribution=null;++contributionGeneration;form.hidden=true;dialog.close();form.reset();story=null;$('.dh-story').textContent='';}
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
    markSaved(story.id);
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
<p>Our AI will consider your link for a future discovery. <a href="privacy.html" target="_blank" rel="noopener">Privacy</a></p>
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
