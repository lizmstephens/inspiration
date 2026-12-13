// Install in the sender project alongside the dhc* Firestore helpers.
// Call for each active recipient immediately before sending a daily discovery.
// A missing preference is off. A service failure aborts rather than bypasses suppression.
function dailyEmailEnabled(email) {
  const path='dailyEmailPreferences/'+dhcSeg(String(email).trim());
  const result=UrlFetchApp.fetch(dhcBase()+'/'+path,{
    headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true
  });
  if(result.getResponseCode()===404)return false;
  if(result.getResponseCode()!==200)throw new Error('Check daily preferences before sending.');
  return dhcFields(JSON.parse(result.getContentText())).enabled===true;
}

// Call after the first successful real delivery for this ID inside the sender lock.
// Never call for tests, drafts, digests, or scheduled but unsent messages.
function recordDailyDelivery(sheet,id,when) {
  recordDiscoveryEvent_(sheet,id,when,'First emailed at');
}
function recordDailyPublication(sheet,id,when) {
  recordDiscoveryEvent_(sheet,id,when,'Published at');
}
function recordDiscoveryEvent_(sheet,id,when,column) {
  const rows=sheet.getDataRange().getValues(), headers=rows.shift();
  const key=headers.indexOf('ID'), col=headers.indexOf(column);
  const hits=rows.map((r,i)=>String(r[key]).trim()===String(id).trim()?i+2:null).filter(Boolean);
  if(!id||key<0||col<0||hits.length!==1||!(when instanceof Date)||!(when.getTime()<=Date.now()))
    throw new Error('Check discovery and delivery time.');
  const cell=sheet.getRange(hits[0],col+1);
  if(cell.isBlank()){
    cell.setValue(when).setNumberFormat('yyyy-mm-dd hh:mm:ss');
    SpreadsheetApp.flush();
  }
}
