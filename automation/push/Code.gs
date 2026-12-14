// Standalone project so changes to notification permissions cannot interrupt mail.
const project='hummingbird-4b053';
const documents='https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents/';
const publicFeed='https://lizmstephens.github.io/inspiration/inspiration.json';
function request_(url,method='get',body){
  const options={method,muteHttpExceptions:true,headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()}};
  if(body){options.contentType='application/json';options.payload=JSON.stringify(body);}
  const response=UrlFetchApp.fetch(url,options);
  const code=response.getResponseCode();
  const data=JSON.parse(response.getContentText()||'{}');
  if(code>=200&&code<300)return data;
  if(code===404&&method==='get')return null;
  if(data.error?.details?.some(x=>x.errorCode==='UNREGISTERED'))return {expired:true};
  throw Error('Push service HTTP '+code);
}
function list_(collection){
  let page='',rows=[];
  do{
    const result=request_(documents+collection+'?pageSize=250&pageToken='+encodeURIComponent(page));
    if(!result)throw Error('Collection unavailable');
    rows=rows.concat(result.documents||[]);
    page=result.nextPageToken;
  }while(page);
  return rows;
}
function events_(stories,queue,now,today){
  const published=new Set(stories.map(x=>x.id));
  const events=stories.filter(x=>x.id&&x.date===today).map(x=>({kind:'published',story:x.id,title:x.title}));
  for(const item of queue){
    if(item.id&&item.expiresAt>now&&!published.has(item.id))events.push({kind:'preview',story:item.id});
  }
  return events;
}
function hash_(str){
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,str)).slice(0,32);
}
function message_(event,key,token){
  const data={kind:event.kind,event:key};
  if(event.kind==='published'){data.story=event.story;data.title=String(event.title||'').slice(0,240);}
  return {message:{token,data,webpush:{headers:{TTL:'3600',Urgency:'normal',Topic:key}}}};
}
function checkPush(){
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(1000))return;
  try{
    const props=PropertiesService.getScriptProperties();
    const now=Date.now(),today=Utilities.formatDate(new Date(now),'Europe/London','yyyy-MM-dd');
    const stories=JSON.parse(UrlFetchApp.fetch(publicFeed+'?v='+Math.floor(now/600000)).getContentText());
    if(!Array.isArray(stories)||!stories.length)throw Error('Missing published feed');
    const preview=request_(documents+'contributorPreviews/current')?.fields;
    const queue=preview?.queue&&Date.parse(preview.expiresAt.timestampValue)>now?JSON.parse(preview.queue.stringValue):[];
    const events=events_(stories,queue,now,today);
    const enabled=props.getProperty('PUSH_ENABLED')==='yes'&&!!props.getProperty('BASELINE');
    for(const event of events){
      const key=hash_(event.kind+'/'+event.story);
      if(props.getProperty('done-'+key))continue;
      if(enabled)deliver_(event,key,props,now);
      props.setProperty('done-'+key,String(now));
      props.deleteProperty('pending-'+key);
    }
    props.setProperty('BASELINE',today);
    Logger.log('Checked '+events.length+' events. Delivery enabled '+enabled);
  }finally{lock.releaseLock();}
}
function deliver_(event,key,props,now){
  const pending='pending-'+key;
  const state=JSON.parse(props.getProperty(pending)||'null')||{start:now,done:[]};
  if(now-state.start>3600000)return;
  const active=new Set(list_('approvedContributors').filter(d=>d.fields.active?.booleanValue).map(d=>d.name.split('/').pop().toLowerCase()));
  let failures=0;
  for(const doc of list_('pushDevices')){
    const d=doc.fields,token=d.token.stringValue,id=hash_(token);
    if(!d[event.kind]?.booleanValue||!active.has(d.email.stringValue.toLowerCase())||
       Date.parse(d.updatedAt.timestampValue)>state.start||state.done.includes(id))continue;
    try{
      const result=request_('https://fcm.googleapis.com/v1/projects/'+project+'/messages:send','post',message_(event,key,token));
      if(result.expired)request_(documents+'pushDevices/'+doc.name.split('/').pop()+'?currentDocument.updateTime='+encodeURIComponent(doc.updateTime),'delete');
      state.done.push(id);
      props.setProperty(pending,JSON.stringify(state));
    }catch(e){failures++;}
  }
  if(failures)throw Error('Push delivery failures '+failures);
}

function enableNotifications(){
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('PUSH_ENABLED')==='yes')throw Error('Already enabled');
  request_('https://fcm.googleapis.com/v1/projects/'+project+'/messages:send','post',{
    validate_only:true,message:{topic:'dh-validation-only',data:{kind:'published',event:'validation'}}
  });
  Logger.log('Messaging dry run passed');
  list_('pushDevices');
  checkPush();
  if(!props.getProperty('BASELINE'))throw Error('No baseline');
  if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='checkPush')){
    ScriptApp.newTrigger('checkPush').timeBased().everyMinutes(10).create();
  }
  props.setProperty('PUSH_ENABLED','yes');
  Logger.log('Automatic notifications enabled');
}
