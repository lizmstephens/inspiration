const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const context=vm.createContext({Date,ScriptApp:{getOAuthToken:()=>''},DH_FIREBASE_PROJECT:'fixture',
 SpreadsheetApp:{flush(){}},UrlFetchApp:{fetch:()=>({getResponseCode:()=>context.code,getContentText:()=>JSON.stringify({fields:{enabled:{booleanValue:context.enabled}}})})}});
for(const path of ['app-test/setup/Contributions.gs','automation/DailyDelivery.gs'])
 vm.runInContext(fs.readFileSync(path,'utf8'),context);
for(const [code,enabled,result] of [[404,true,false],[200,false,false],[200,true,true]]){
 Object.assign(context,{code,enabled});
 assert.equal(context.dailyEmailEnabled('test@example.org'),result);
}
context.code=403;
assert.throws(()=>context.dailyEmailEnabled('test@example.org'));
let first;
const sheet={getDataRange:()=>({getValues:()=>[['ID','First emailed at'],['abc','']]}),
 getRange:()=>({isBlank:()=>!first,setValue:value=>{first=value;return {setNumberFormat(){}}}})};
context.recordDailyDelivery(sheet,'abc',new Date(100));
context.recordDailyDelivery(sheet,'abc',new Date(500));
assert.equal(first.getTime(),100);
assert.throws(()=>context.recordDailyDelivery(sheet,'missing',new Date()));
console.log('Email suppression and first successful send passed');
context.Utilities={parseDate:s=>new Date(s.replace(' ','T')+'Z')};
const now=Date.parse('2026-12-13T08:00:00Z');
const sample={Title:'Test','Original Story':'Private','First emailed at':new Date(now-3600000),
 Status:'Approved','Publication Date':'2026-12-15','AI Reflection':'Exclude', 'My Thoughts':'Exclude'};
const rows=['first','second','public','noemail','future','draft','closed','delayed'].map(ID=>({...sample,ID}));
rows[3]['First emailed at']='';
rows[4]['First emailed at']=new Date(now+1);
rows[5].Status='Draft';
rows[6]['Published at']=new Date(now-10);
rows[7]['Publication Date']='2026-12-13';
const {previews,registry}=context.dhcPreviewQueue(rows,new Set(['public']),now);
assert.deepEqual([...previews.keys()],['emailedPreviews/first','emailedPreviews/second','emailedPreviews/delayed']);
assert.equal(registry.get('closed').published,true);
assert(!JSON.stringify([...previews]).includes('Exclude'));
console.log('Queue eligibility, delayed publication and independent content passed');
