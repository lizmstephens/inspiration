import {setupSignIn,signInOptions} from './sign-in.js?v=2';
import { firebaseConfig } from './firebase-config.js';
const dialog = document.createElement('dialog');
dialog.className = 'dh-reflection-dialog';
dialog.innerHTML = `<div class="dh-reflection-header"><h2>Add your reflection</h2><button type="button" class="dh-close" aria-label="Close">×</button></div>
<p class="dh-story"></p><p class="dh-account"></p>
<button type="button" class="dh-signin" hidden>Sign in</button>
<form hidden>
<div class="dh-disclosure"><span class="dh-byline"></span> <a href="preferences.html#credit" target="_blank" rel="noopener">Change Preferences</a></div>
<label><span class="dh-field-label">Your Independent Reflection</span> <textarea name="reflection" rows="7" maxlength="12000" required placeholder="What did this story make you think about? Please leave out private details about yourself or others."></textarea></label>
<label class="dh-consent"><input type="checkbox" name="consent" required> <span class="dh-consent-copy">I agree to publication of this reflection with my contributor byline on the public Daily Hummingbird website. My sign-in email stays private. I can withdraw permission by contacting Liz.</span></label>
<button type="submit">Submit independent reflection</button>
</form><div class="dh-responses" hidden></div><p class="dh-status" role="status" aria-live="polite"></p>`;
document.body.append(dialog);
const $ = (s) => dialog.querySelector(s);
const form = $('form'), signIn = $('.dh-signin'), status = $('.dh-status');
let story = null, user = null, backendPromise = null, busy = false, approval = null, authReady = false, checkGeneration = 0;
let byline='';
let landingStatus='', landingBusy=false, preview=null, previewStatus='Checking for your preview…', previewGeneration=0, previewExpiresTimer=null;
let previewContributed=false, contributionGeneration=0, checkedContribution=null;
let previews=[];
const savedChecks=new WeakMap();
const londonDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'});
function countdown(day,now=new Date()){
  const remaining=(Date.parse(day)-Date.parse(londonDay.format(now)))/86400000;
  if(!Number.isInteger(remaining))return 'Date to be confirmed';
  return remaining<=0?'Ready for publication':remaining===1?'1 day to go':remaining+' days to go';
}
function rankedQueue(items,now=Date.now()){
  if(!items.every(x=>Number.isFinite(x.openedAt)))return items.map(item=>({item}));
  return items.map(item=>{
    const days=Math.max(0,Math.ceil((item.openedAt+5*86400000-now)/86400000));
    const score=item.rankCount;
    const ready=!days&&score>0;
    const label=days?days+(days===1?' day to go':' days to go'):
      ready?'Ready for publication':score===0?'Awaiting reflections':'Checking reflections';
    return {item,score,days,ready,label};
  }).sort((a,b)=>Number(b.ready)-Number(a.ready)||
    (a.ready?b.score-a.score:a.days-b.days)||a.item.openedAt-b.item.openedAt);
}
function refreshCountdowns(){
  if(document.hidden||!previews.length)return;
  const rows=rankedQueue(previews);
  const visible=[...document.querySelectorAll('[data-dh-queue] time')];
  if(visible.some((el,i)=>el.textContent!==(rows[i%rows.length].label||countdown(el.dateTime))))paintLanding();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCountdowns()});
setInterval(refreshCountdowns,60000);
const responses=$('.dh-responses');
function clearResponses(){
  responses.hidden=true;
  responses.replaceChildren();
}
// Called only after the server confirms an existing reflection or accepts a write.
// Firestore separately checks ownership and the publication deadline.
async function offerResponses(b,current,uid,generation){
  try{
    const snapshot=await b.db.getDocFromServer(b.db.doc(b.firestore,'previewResponses',current.id));
    if(!snapshot.exists()||generation!==contributionGeneration||user?.uid!==uid||
       !dialog.open||current!==story||approval!==true||current.expiresAt<=Date.now())return;
    const {discovery='',thoughts=''}=snapshot.data();
    clearResponses();
    for(const [voice,text] of [['AI',discovery],['Liz',thoughts]]){
      if(!text.trim())continue;
      const button=document.createElement('button');
      button.type='button';
      button.textContent='Read '+voice+'’s reflection';
      button.onclick=()=>{
        if(user?.uid!==uid||current!==story||current.expiresAt<=Date.now())return;
        dialog.close();
        document.dispatchEvent(new CustomEvent('dh:read-response',{detail:{id:current.id,discovery,thoughts,voice}}));
      };
      responses.append(button);
      responses.hidden=false;
    }
  }catch{ /* The reader is optional and must never block submissions. */ }
}
async function loadCounts(b,generation){
  try{
    const snapshot=await b.db.getDocFromServer(b.db.doc(b.firestore,'previewStats','current'));
    if(generation!==previewGeneration||!snapshot.exists())return;
    const {counts,ranking}=snapshot.data();
    for(const item of previews){
      const n=counts?.[item.id], score=ranking?.[item.id];
      if(Number.isSafeInteger(score)&&score>=0)item.rankCount=score;
      if(Number.isSafeInteger(n)&&n>=0)item.reflectionCount=n;
    }
    paintLanding();
  }catch{ /* Omit unknown counts, never report a false zero. */ }
}
function clearPreview(){clearResponses();previews=[];++previewGeneration;clearTimeout(previewExpiresTimer);preview=null;previewContributed=false;previewStatus='Checking for your preview…';document.dispatchEvent(new Event('dh:clear-private-preview'));}
function setStatus(s){status.textContent=s}
// Fit the actual titles, including after the handwriting font loads.
const fitDaily=new ResizeObserver(entries=>{
  for(const {target:page} of entries){
    const list=page.querySelector('.dh-daily');
    if(!list||!page.clientHeight)continue;
    list.style.zoom='';
    if(!list.querySelector('[data-dh-queue] button'))continue;
    // Spend spare height on separation before reducing the type size.
    for(let gap=16;gap>=4;gap-=2){
      list.style.setProperty('--entry-gap',gap+'px');
      if(page.scrollHeight<=page.clientHeight+1)break;
    }
    const initial=parseFloat(getComputedStyle(list).zoom)||1;
    for(let scale=initial;page.scrollHeight>page.clientHeight+1&&scale>.71;){
      scale=Math.max(.7,scale-.04);
      list.style.zoom=scale;
    }
  }
});
function paintLanding(){
  fitDaily.disconnect();
  document.querySelectorAll('.dh-welcome-account').forEach(panel=>{
    const get=s=>panel.querySelector(s);
    const firstName=user?.displayName?.trim().split(/\s+/)[0];
    get('[data-dh-greeting]').textContent=firstName?'Welcome '+firstName:'Welcome';
    const invite=get('[data-dh-invite]');
    if(invite)invite.hidden=!authReady||!!user;
    get('[data-dh-access]').textContent=!authReady?'Checking sign-in…':!user?(invite?'':'Sign in for your contributor preview.'):approval===null?'Checking contributor access…':approval===true?'':approval===false?'Contributor access needs approval.':'Unable to verify contributor access.';
    const join=get('[data-dh-join]');
    if(join)join.hidden=!authReady||!!user&&approval===null||approval===true;
    get('[data-dh-login]').hidden=!authReady||!!user;
    get('[data-dh-logout]').hidden=!user;
    get('[data-dh-login]').disabled=landingBusy;
    get('[data-dh-logout]').disabled=landingBusy;
    get('[data-dh-account-status]').textContent=landingStatus;
  });
  document.querySelectorAll('[data-dh-preview]').forEach(section=>{
    section.closest('.dh-daily')?.toggleAttribute('data-checking-access',!authReady||!!user&&approval===null);
    section.hidden=approval!==true;
    const page=section.closest('.page-inner');
    if(page)fitDaily.observe(page);
    const queue=section.querySelector('[data-dh-queue]');
    const message=section.querySelector('[data-dh-preview-status]');
    const valid=approval===true&&preview&&Date.now()<preview.expiresAt;
    message.hidden=!!valid;
    message.textContent=previewStatus;
    queue.replaceChildren();
    const heading=section.querySelector('h2');
    heading.hidden=false;
    if(!valid)return;
    heading.textContent="Collective Explorations";
    let position=0;
    for(const {item,label,ready} of rankedQueue(previews)){
      const button=document.createElement('button');
      button.type='button';
      button.className='dh-row';
      button.dataset.previewId=item.id;
      const date=document.createElement('time'),title=document.createElement('strong');
      date.dateTime=label?new Date(item.openedAt+5*86400000).toISOString():item.date;
      date.textContent=label||countdown(item.date);
      title.textContent=(ready?++position+'. ':'')+item.title;
      const total=document.createElement('small');
      const n=item.reflectionCount;
      const known=Number.isSafeInteger(n)&&n>=0;
      total.textContent=!known?'':n===0?'No reflections yet':n===1?'1 reflection':n+' reflections';
      button.append(title,total,date);
      queue.append(button);
      const saved=()=>{
        if(!button.isConnected)return;
        total.textContent=item.awaitingReview||!known||n===0?'Your reflection saved':n===1?'1 reflection – just yours':n+' reflections – including yours';
      };
      if(item===preview){if(previewContributed)saved()}
      else{
        const {uid,email}=user;
        if(!savedChecks.has(item))savedChecks.set(item,connect().then(b=>readOwnReflection(b,uid,email,item.id)).then(Boolean).catch(()=>false));
        savedChecks.get(item).then(own=>{if(own&&user?.uid===uid)saved()});
      }
    }
  });
}
document.fonts.ready.then(()=>{if(document.querySelector('[data-dh-queue] button'))paintLanding()});
let publishedId;
document.addEventListener('dh:landing-rendered',event=>{
  publishedId=event.detail?.publishedId;
  updateSuggestAccess();
  if(!document.querySelector('.dh-welcome-account,[data-dh-preview]'))return;
  paintLanding();
  if(approval===true&&!preview&&document.querySelector('[data-dh-preview]'))warmPreview();
  connect().catch(()=>{landingStatus='Sign-in is temporarily unavailable. Please reload to try again.';paintLanding()});
});
let warming;
// Refresh a notebook left open across the daily selection.
let lastQueueRead=0;
function refreshQueue(){
  if(!document.hidden && approval===true && !dialog.open && Date.now()-lastQueueRead>=900000)loadPreview();
}
document.addEventListener('visibilitychange',refreshQueue);
setInterval(refreshQueue,900000);
function warmPreview(){
  if(warming?.uid===user?.uid && warming.generation===previewGeneration)return;
  const pending=loadPreview();
  const current=warming={uid:user?.uid,generation:previewGeneration};
  pending.finally(()=>{if(warming===current)warming=null});
}
async function loadPreview(selectedId){
  if(approval!==true||!user)return null;
  lastQueueRead=Date.now();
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
    loadCounts(b,generation);
    clearTimeout(previewExpiresTimer);
    previewExpiresTimer=setTimeout(()=>{clearPreview();previewStatus='No unpublished discovery is available just now.';paintLanding()},Math.max(0,expiresAt-Date.now()));
    paintLanding();
    try{const own=await readOwnReflection(b,uid,user.email,preview.id);if(generation===previewGeneration&&user?.uid===uid){previewContributed=!!own;paintLanding()}}catch(_){}
    if(generation!==previewGeneration)return null;
    if(!selectedId)return preview;
    const item=previews.find(x=>x.id===selectedId);
    if(!item)return null;
    const responded=item===preview?previewContributed:await savedChecks.get(item);
    return generation===previewGeneration?{...item,responded:!!responded}:null;
  }catch(e){
    if(generation!==previewGeneration)return null;
    clearPreview();previewStatus='The private preview is not available yet.';paintLanding();return null;
  }
}
document.addEventListener('click',async e=>{
  const open=e.target.closest('[data-preview-id]');
  if(open){
    e.preventDefault();
    if(landingBusy||approval!==true)return;
    landingBusy=true;open.disabled=true;
    try{
      const d=await loadPreview(open.dataset.previewId||preview?.id);
      if(d){document.dispatchEvent(new CustomEvent('dh:open-private-preview',{detail:d}))}
      else{
        const status=document.querySelector('[data-dh-preview-status]');
        if(status){status.hidden=false;status.textContent='This preview has closed.'}
      }
    }
    finally{landingBusy=false;open.disabled=false;}
    return;
  }
  const btn=e.target.closest('[data-dh-login],[data-dh-logout]');
  if(!btn||landingBusy||busy)return;
  landingBusy=true;landingStatus='';paintLanding();
  try{
    const b=await connect();
    if(btn.hasAttribute('data-dh-login'))await signInOptions();
    else {await b.auth.signOut(b.authentication);form.reset();landingStatus='Signed out.';}
  }catch(e){landingStatus='Google sign-in or sign-out did not complete. Please try again in your browser.';}
  finally{landingBusy=false;paintLanding();}
});
function showAccount(){
  updateSuggestAccess();
  $('.dh-account').textContent=!authReady?'Checking sign-in…':!user?'Sign in to contribute.':approval===null?'Checking contributor access…':approval===true?'':approval===false?'Daily Hummingbird is currently an invitation-only contributor community. You are welcome to explore the published journal.':'Unable to verify contributor access. Please try signing in again.';
  $('.dh-byline').textContent=byline?'Your byline is '+byline+'.':'Your byline is unavailable. Please check your preferences before submitting.';
  signIn.hidden=!authReady||!!user;form.hidden=!user||approval!==true||!checkedContribution||checkedContribution.uid!==user.uid||checkedContribution.id!==story?.id||checkedContribution.mode!==story?.mode;
  paintLanding();
}
async function connect(){
  if(!firebaseConfig)throw new Error('Google sign-in is not configured yet.');
  if(!backendPromise)backendPromise=(async()=>{
    const version='12.0.0';
    const [app,auth,db]=await Promise.all(['app','auth','firestore'].map(x=>import('https://www.gstatic.com/firebasejs/'+version+'/firebase-'+x+'.js')));
    const a=app.initializeApp(firebaseConfig), authentication=auth.getAuth(a), firestore=db.getFirestore(a);
    setupSignIn(auth,authentication);
    auth.onAuthStateChanged(authentication,async u=>{
      const generation=++checkGeneration;
      if(user&&user.uid!==u?.uid)form.reset();
      user=u;byline='';approval=null;authReady=true;checkedContribution=null;++contributionGeneration;clearPreview();showAccount();
      if(!u)return;
      try{
        const invitation=await db.getDocFromServer(db.doc(firestore,'approvedContributors',u.email));
        if(generation!==checkGeneration)return;
        const record=invitation.exists()?invitation.data():null;
        approval=record?.active===true;
        if(approval&&typeof record.byline==='string')byline=record.byline.trim();
      }catch(e){if(generation!==checkGeneration)return;approval='error'}
      showAccount();
      if(approval===true)warmPreview();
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
    return {reflection:r.reflection,name:r.name,status:'Pending',pending:true};
  }
  return m;
}
async function prepareContribution(){
  if(!story||!dialog.open)return;
  clearResponses();
  const generation=++contributionGeneration;
  const current=story, uid=user?.uid, email=user?.email;
  checkedContribution=null;form.hidden=true;
  $('.dh-reflection-header h2').textContent='Your Independent Reflection';
  $('.dh-field-label').textContent='Your Independent Reflection';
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
      offerResponses(b,current,uid,generation);
      form.elements.reflection.value=existing.reflection||'';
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
  try{const b=await connect();await signInOptions()}
  catch(e){setStatus('Google sign-in did not complete. Please try again or open the journal in your browser.')}
  finally{signIn.disabled=false}
});
form.addEventListener('submit',async e=>{
  e.preventDefault();if(busy||!story||!user||approval!==true||!checkedContribution||checkedContribution.uid!==user.uid||checkedContribution.id!==story.id||checkedContribution.mode!==story.mode)return;
  const name=byline, reflection=form.elements.reflection.value.trim();
  if(!name||name.length>100){setStatus('Please ask Liz to check your byline before submitting.');return}
  if(!reflection){setStatus('Please enter your reflection.');return}
  busy=true;form.querySelector('button[type=submit]').disabled=true;setStatus('Submitting…');
  try{
    const b=await connect();
    const submittedStory=story,submittedUser=user.uid;
    const data={uid:user.uid,email:user.email,name,storyId:String(story.id),consent:true,submittedAt:b.db.serverTimestamp()};
    if(!story.expiresAt||Date.now()>=story.expiresAt)throw new Error('Reflection period closed');
    await b.db.setDoc(b.db.doc(b.firestore,'blindReflectionRequests',user.email,'entries',String(story.id)),{...data,reflection});
    if(user?.uid!==submittedUser||story!==submittedStory||approval!==true)return;
    offerResponses(b,story,submittedUser,contributionGeneration);
    form.elements.consent.checked=false;
    form.querySelector('button[type=submit]').textContent='Save revised reflection';
    const savedItem=previews.find(item=>item.id===story.id);
    if(savedItem){
      savedChecks.set(savedItem,Promise.resolve(true));
      // A submission awaiting synchronisation is not yet part of the approved total.
      savedItem.awaitingReview=true;
    }
    if(preview?.id===story.id)previewContributed=true;
    paintLanding();
    setStatus('Thank you! Your Independent Reflection has been saved. We’ll check it automatically and flag any concerns for review. You can revise it until publication.');
  }catch(e){setStatus('Your contribution could not be submitted. Your text is still here; please try again.')}
  finally{busy=false;form.querySelector('button[type=submit]').disabled=false}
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

// Restore the session on the cover. Never block public navigation on Firebase.
connect().catch(()=>{landingStatus='Sign-in is temporarily unavailable. Please reload to try again.';paintLanding()});
