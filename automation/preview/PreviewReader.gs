// Add to Daily Hummingbirds, alongside Code.gs. No mail or changes to the spreadsheet.
function installPreviewReader() {
  syncPreviewReader();
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'syncPreviewReader')) {
    ScriptApp.newTrigger('syncPreviewReader').timeBased().everyMinutes(15).create();
  }
}

function syncPreviewReader() {
  const base = 'projects/hummingbird-4b053/databases/(default)/documents';
  const request = (path, body) => {
    const options = {headers: {Authorization:'Bearer ' + ScriptApp.getOAuthToken()}, muteHttpExceptions:true};
    if (body) Object.assign(options, {method:'post', contentType:'application/json', payload:JSON.stringify(body)});
    const response = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/' + base + path, options);
    const code = response.getResponseCode();
    if (code === 404 && !body) return null;
    if (code !== 200) throw Error('Preview reader sync failed, HTTP ' + code);
    return JSON.parse(response.getContentText());
  };
  const current = request('/contributorPreviews/current');
  if (!current) return;
  const fields = current.fields;
  const deadline = Date.parse(fields.expiresAt.timestampValue);
  if (!(deadline > Date.now())) return;
  const queue = fields.queue ? JSON.parse(fields.queue.stringValue) :
    [{id:fields.id.stringValue,expiresAt:deadline}];
  const stories = new Map(dhReadRows('Discoveries').map(r => [String(r.ID).trim(),r]));
  const counts = Object.create(null);
  const writes = [];
  for (const item of queue.slice(0,7)) {
    const id = String(item.id || '');
    const row = stories.get(id);
    const until = Math.min(deadline,Number(item.expiresAt));
    if (!row || !/^[a-zA-Z0-9_-]{1,80}$/.test(id) || !(until > Date.now())) continue;
    counts[id] = {integerValue:'0'};
    writes.push({update:{name:base + '/previewResponses/' + id,fields:{
      discovery:{stringValue:String(row['AI Reflection'] || '').trim()},
      thoughts:{stringValue:String(row['My Thoughts'] || '').trim()},
      expiresAt:{timestampValue:new Date(until).toISOString()}
    }}});
  }
  // Read only the editorial columns used to count approved responses.
  const sheet = dhSpreadsheet().getSheetByName('Reflections');
  const headers = sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0].map(v=>String(v).trim());
  const size = sheet.getLastRow()-1;
  const column = name => {
    const i = headers.indexOf(name);
    if (i < 0) throw Error('Missing reflection column ' + name);
    return size ? sheet.getRange(2,i+1,size,1).getValues().map(r=>String(r[0]).trim()) : [];
  };
  const ids = column('Discovery'), states = column('Status'), authors = column('Contributor');
  ids.forEach((id,i) => {
    if (counts[id] && authors[i] && states[i].toLowerCase()==='approved') {
      counts[id].integerValue=String(Number(counts[id].integerValue)+1);
    }
  });
  writes.push({update:{name:base+'/previewStats/current',fields:{
    counts:{mapValue:{fields:counts}},expiresAt:{timestampValue:new Date(deadline).toISOString()}
  }}});
  const key='DH_PREVIEW_READER_DIGEST';
  const props=PropertiesService.getScriptProperties();
  const hash=Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(writes)));
  if (props.getProperty(key)===hash) return;
  request(':commit',{writes});
  props.setProperty(key,hash);
}
