// During rollout, only the test URLs and email callbacks offer the new method.
const url=new URL(location.href);
let incoming=url.searchParams.get('mode')==='signIn' ? url.href : '';
export const emailEnabled=!!incoming||url.searchParams.get('emailLogin')==='1';
const destination=new URL(location.pathname,location.origin);
if(emailEnabled)destination.searchParams.set('emailLogin','1');
if(incoming)history.replaceState(null,'',destination.href);

let open;
export function setupSignIn(auth,session){
  const google=()=>auth.signInWithPopup(session,new auth.GoogleAuthProvider());
  if(!emailEnabled){open=google;return}
  const panel=document.createElement('dialog');
  panel.id='dh-login-panel';
  panel.setAttribute('aria-labelledby','dh-login-title');
  panel.innerHTML=`
    <button type="button" aria-label="Close" class="dismiss">×</button>
    <h2 id="dh-login-title"></h2>
    <button type="button" class="google">Sign in with Google</button>
    <form>
      <label for="dh-email">Contributor email address</label>
      <input id="dh-email" type="email" required autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="254">
      <button type="submit"></button>
    </form>
    <p role="status" aria-live="polite"></p>
    <button class="again" type="button">Request a new link</button>`;
  document.body.append(panel);
  const get=s=>panel.querySelector(s);
  const email=get('input'),message=get('p'),submit=get('[type=submit]');
  let busy=false;
  function show(){
    get('h2').textContent=incoming?'Confirm your email':'Sign in';
    get('.google').hidden=!!incoming;
    get('.again').hidden=!incoming;
    submit.textContent=incoming?'Complete sign-in':'Email me a sign-in link';
    message.textContent=incoming?'Enter the address that received this link.':'Use the email address you registered with Liz. Open the link on the device where you want to sign in.';
    if(!panel.open)panel.showModal();
    if(incoming)email.focus();
  }
  function pending(value){
    busy=value;
    panel.querySelectorAll('button,input').forEach(el=>el.disabled=value);
  }
  open=show;
  get('.dismiss').onclick=()=>panel.close();
  panel.oncancel=e=>{if(busy)e.preventDefault()};
  panel.onclose=()=>{email.value='';message.textContent=''};
  get('.again').onclick=()=>{incoming='';show();email.focus()};
  get('.google').onclick=async()=>{
    pending(true);
    try{await google();panel.close()}
    catch{message.textContent='Google sign-in did not finish. Try again or use an email link.'}
    finally{pending(false)}
  };
  get('form').onsubmit=async e=>{
    e.preventDefault();
    if(busy)return;
    const address=email.value.trim();
    pending(true);
    message.textContent=incoming?'Checking the link…':'Requesting your link…';
    try{
      if(incoming){
        // Never accept the email address from the URL.
        await auth.signInWithEmailLink(session,address,incoming);
        incoming='';
        panel.close();
      }else{
        await auth.sendSignInLinkToEmail(session,address,{url:destination.href,handleCodeInApp:true});
        message.textContent='Check your inbox and spam folder. Open the newest link and confirm this email address. Never forward the link.';
        submit.textContent='Send another link';
      }
    }catch(err){
      if(err.code==='auth/too-many-requests')message.textContent='Too many attempts. Please wait before trying again.';
      else if(incoming)message.textContent='Check your email address. If the link has expired or was already used, request a new one.';
      else message.textContent='Unable to send a link. Try again later or use Google sign-in.';
    }finally{pending(false)}
  };
  if(incoming){
    if(!auth.isSignInWithEmailLink(session,incoming)){
      incoming='';show();message.textContent='The link is incomplete. Request a new sign-in link.';
    }else show();
  }
}
export function signInOptions(){return open()}
