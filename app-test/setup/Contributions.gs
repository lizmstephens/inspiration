/**
 * DAILY HUMMINGBIRD — independent reflections and moderated comments.
 * Add as Contributions.gs to the existing Firebase Sync Apps Script.
 * Call syncHummingbirdContributions() inside the existing locked sync function
 * after the legacy reflection import and the preview sync.
 * No private data or credentials live in GitHub.
 */
function dhcBase() {
  return 'https://firestore.googleapis.com/v1/projects/' +
    DH_FIREBASE_PROJECT + '/databases/(default)/documents';
}
const DHC_TZ = 'Europe/London';
const DHC_PUBLIC = 'https://raw.githubusercontent.com/lizmstephens/inspiration/main/inspiration.json';
const DHC_COMMENT_HEADERS = ['Date','Contributor','Discovery','Comment','Status','Validation Notes','Firebase Submission ID'];

function syncHummingbirdContributions() {
  const ss = SpreadsheetApp.openById(DH_SPREADSHEET_ID);
  const contributors = dhcRows(ss.getSheetByName('Contributors'));
  const active = contributors.filter(r => String(r.Active).trim().toLowerCase() === 'yes' && r.Email && r.Attribution);
  if (!active.length) throw new Error('No active contributors; sync stopped.');
  const byEmail = new Map(), byName = new Map();
  active.forEach(r => {
    const email = String(r.Email).trim(), name = String(r.Attribution).trim();
    if (byEmail.has(email.toLowerCase()) || byName.has(name.toLowerCase())) {
      throw new Error('Duplicate active contributor email or attribution. Resolve before syncing.');
    }
    byEmail.set(email.toLowerCase(), {email, name});
    byName.set(name.toLowerCase(), {email, name});
  });

  const publicData = JSON.parse(UrlFetchApp.fetch(DHC_PUBLIC, {muteHttpExceptions:false}).getContentText());
  if (!Array.isArray(publicData) || !publicData.length || !publicData.every(r => r.id)) {
    throw new Error('Public journal data could not be verified; sync stopped.');
  }
  const publicIds = new Set(publicData.map(r => String(r.id)));
  const registry = new Map(), schedules = new Map();
  // Actual public JSON, not a planned publication date, enables comments.
  publicIds.forEach(id => registry.set(id, {published:true}));
  dhcRows(ss.getSheetByName('Discoveries')).forEach(r => {
    const id = String(r.ID || '').trim();
    if (!id || String(r.Status).trim().toLowerCase() !== 'approved') return;
    const from = dhcDay(r['Email Date']), until = dhcDay(r['Publication Date']);
    if (!from || !until || from >= until) return;
    const reflectionFrom=Utilities.parseDate(from+' 08:00:00', DHC_TZ, 'yyyy-MM-dd HH:mm:ss');
    const reflectionUntil=Utilities.parseDate(until+' 00:00:00', DHC_TZ, 'yyyy-MM-dd HH:mm:ss');
    schedules.set(id,{from:reflectionFrom.getTime(),until:reflectionUntil.getTime()});
    if (!registry.has(id)) registry.set(id,{published:false,reflectionFrom,reflectionUntil});
  });
  dhcReconcile('story', new Map(Array.from(registry, ([id,v]) => ['contributionStories/'+dhcSeg(id), v])));

  const reflections = ss.getSheetByName('Reflections');
  const rh = reflections.getRange(1,1,1,8).getValues()[0];
  const expected = ['Date','Contributor','Discovery','Reflection','Status','Validation Notes','Firebase Submission ID'];
  if (!expected.every((x,i) => rh[i]===x)) throw new Error('Unexpected Reflections headers; no data imported.');
  if (rh[7] && rh[7]!=='Last app revision') throw new Error('Reflections column H is already in use.');
  if (!rh[7]) reflections.getRange(1,8).setValue('Last app revision');

  const rows = dhcReflectionIndex(reflections);
  // Only replace a reflection with a newer version, never append a second
  // reflection for the same contributor/story. Preserve legacy submission IDs.
  byEmail.forEach(person => {
    const path = 'blindReflectionRequests/'+dhcSeg(person.email)+'/entries';
    dhcList(path).forEach(doc => {
      const v = dhcFields(doc), id = String(v.storyId || ''), submitted = dhcTime(v.submittedAt);
      if (!id || !submitted || String(v.email).toLowerCase()!==person.email.toLowerCase() ||
          v.consent!==true || !String(v.reflection||'').trim() || !registry.has(id)) return;
      // Validate against the original schedule even when a queued reflection
      // arrives for import just after publication.
      const discovery = schedules.get(id);
      if (!discovery || submitted < discovery.from || submitted >= discovery.until) return;
      const key = dhcKey(person.name,id), existing = rows.get(key);
      if (existing && submitted <= dhcTime(existing.values[7])) return;
      if (existing && submitted < dhcTime(existing.values[0])) {
        // A later email reply has already superseded this app revision.
        reflections.getRange(existing.row,8).setValue(new Date(submitted));
        existing.values[7]=new Date(submitted);
        return;
      }
      const validation = dhcValidateReflection(v.reflection);
      const values = [
        new Date(submitted),dhcSafe(person.name),dhcSafe(id),dhcSafe(v.reflection),
        validation.status,validation.notes || 'Submitted or revised via Hummingbird app',
        existing ? existing.values[6] : '',new Date(submitted)
      ];
      if (existing) {
        reflections.getRange(existing.row,1,1,8).setValues([values]);
        existing.values=values;
      } else {
        reflections.appendRow(values);
        rows.set(key,{row:reflections.getLastRow(),values});
      }
    });
  });

  // Mirror only a contributor's own reflection, using their verified email
  // as the private path. Never publish email addresses or pending reflections.
  const mirrors = new Map();
  dhcReflectionIndex(reflections).forEach(item => {
    const v = item.values, person = byName.get(String(v[1]).trim().toLowerCase());
    if (!person || !v[2] || !v[3]) return;
    const data = {name:person.name,reflection:String(v[3]),status:String(v[4]||'Received')};
    const revision = dhcTime(v[7]);
    if (revision) data.appRevisionAt = new Date(revision);
    mirrors.set('myReflections/'+dhcSeg(person.email)+'/stories/'+dhcSeg(v[2]), data);
  });
  dhcReconcile('mirror', mirrors);

  let comments = ss.getSheetByName('Comments');
  if (!comments) {
    comments = ss.insertSheet('Comments');
    comments.getRange(1,1,1,DHC_COMMENT_HEADERS.length).setValues([DHC_COMMENT_HEADERS]);
    comments.setFrozenRows(1);
  }
  const ch = comments.getRange(1,1,1,7).getValues()[0];
  if (!DHC_COMMENT_HEADERS.every((x,i) => ch[i]===x)) throw new Error('Unexpected Comments headers.');
  const known = new Set(dhcRows(comments).map(r => String(r['Firebase Submission ID']||'')).filter(Boolean));
  dhcList('commentRequests').forEach(doc => {
    const id = decodeURIComponent(doc.name.split('/').pop());
    if (known.has(id)) return;
    const v = dhcFields(doc), person = byEmail.get(String(v.email).trim().toLowerCase());
    if (!person || !publicIds.has(String(v.storyId)) || v.consent!==true ||
        !dhcTime(v.submittedAt) || !String(v.comment||'').trim()) return;
    comments.appendRow([new Date(dhcTime(v.submittedAt)),dhcSafe(person.name),dhcSafe(v.storyId),
      dhcSafe(v.comment),'Needs Review','Submitted via Hummingbird app',id]);
    known.add(id);
  });

  // Only approved comments appear publicly. A change to status or deletion
  // withdraws the public copy at the next successful sync.
  const published = new Map();
  dhcRows(comments).forEach(r => {
    // The Suggestions tab filters these rows by ID. Never publish them.
    if (String(r['Firebase Submission ID']||'').startsWith('suggestion-')) return;
    const story = String(r.Discovery || '').trim();
    if (!publicIds.has(story) || String(r.Status).trim().toLowerCase()!=='approved' || !r.Comment || !r.Contributor) return;
    const date = dhcTime(r.Date);
    const id = r['Firebase Submission ID'] ? 'app-'+String(r['Firebase Submission ID']) :
      'other-'+dhcHash(JSON.stringify([date,r.Contributor,story,r.Comment]));
    published.set('publishedComments/'+dhcSeg(story)+'/entries/'+dhcSeg(id), {
      name:String(r.Contributor),comment:String(r.Comment),date:date?new Date(date).toISOString():''
    });
  });
  dhcReconcile('comment', published);
  SpreadsheetApp.flush();
  dhcPut('contributionConfig/current',{ready:true});
  Logger.log('Independent reflections and comments synchronised.');
}

function dhcRows(sheet) {
  if (!sheet) throw new Error('Required spreadsheet tab is missing.');
  const v = sheet.getDataRange().getValues(), headers = v.shift();
  return v.map(row => Object.fromEntries(headers.map((h,i)=>[String(h),row[i]])));
}
function dhcKey(name,id) {
  return JSON.stringify([String(name).trim().toLowerCase(),String(id).trim()]);
}
function dhcReflectionIndex(sheet) {
  const v = sheet.getDataRange().getValues(), result = new Map();
  v.slice(1).forEach((row,i) => {
    if (!row[1] || !row[2]) return;
    const k = dhcKey(row[1],row[2]);
    if (result.has(k)) throw new Error('Duplicate contributor/discovery rows in Reflections. Review before syncing.');
    result.set(k,{row:i+2,values:row});
  });
  return result;
}
function dhcDay(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v,DHC_TZ,'yyyy-MM-dd');
  const s=String(v||'').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  return m ? (m[3].length===2?'20'+m[3]:m[3])+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0') : '';
}
function dhcTime(v) {
  if (!v) return 0;
  const n=v instanceof Date?v.getTime():Date.parse(v);
  return Number.isFinite(n)?n:0;
}
function dhcSafe(v) {
  const s=String(v||'');
  return /^\s*[=+\-@]/.test(s)?"'"+s:s;
}
function dhcSeg(v) {
  const s=String(v||'').trim();
  if (!s || s==='.' || s==='..' || s.includes('/')) throw new Error('Invalid document identifier.');
  return encodeURIComponent(s);
}
function dhcHash(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text)).replace(/=+$/,'');
}
function dhcApi(path,method,body) {
  const options={method:method||'get',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true};
  if (body!==undefined) {options.contentType='application/json';options.payload=JSON.stringify(body);}
  const response=UrlFetchApp.fetch(dhcBase()+'/'+path,options);
  const code=response.getResponseCode();
  if (code===404 && method==='delete') return {};
  if (code<200 || code>=300) throw new Error('Firestore request failed ('+code+') for '+path.split('/')[0]);
  const text=response.getContentText();
  return text?JSON.parse(text):{};
}
function dhcList(path) {
  let token='',out=[];
  do {
    const r=dhcApi(path+'?pageSize=300'+(token?'&pageToken='+encodeURIComponent(token):''));
    out=out.concat(r.documents||[]);token=r.nextPageToken||'';
  } while(token);
  return out;
}
function dhcFields(doc) {
  return Object.fromEntries(Object.entries(doc.fields||{}).map(([k,v])=>[
    k, v.stringValue!==undefined?v.stringValue:v.timestampValue!==undefined?v.timestampValue:v.booleanValue
  ]));
}
function dhcPut(path,data) {
  const fields={};
  Object.entries(data).forEach(([k,v]) => {
    fields[k]=v instanceof Date?{timestampValue:v.toISOString()}:typeof v==='boolean'?{booleanValue:v}:{stringValue:String(v)};
  });
  dhcApi(path,'patch',{fields});
}
function dhcReconcile(group, desired) {
  // Store only hashes (not reflection text) in Apps Script properties.
  // This avoids rewriting every document on the five-minute trigger.
  const props=PropertiesService.getScriptProperties(), prefix='DHC|'+group+'|', old=props.getProperties();
  desired.forEach((v,path) => {
    const k=prefix+path, hash=dhcHash(JSON.stringify(v));
    if (old[k]!==hash) {dhcPut(path,v);props.setProperty(k,hash);}
  });
  Object.keys(old).filter(k=>k.startsWith(prefix)).forEach(k=>{
    const path=k.slice(prefix.length);
    if (!desired.has(path)) {dhcApi(path,'delete');props.deleteProperty(k);}
  });
}

// Keep aligned with dhValidateReflection in the email project.
function dhcValidateReflection(reflection) {

  const text = String(reflection || '').trim();
  const warnings = [];

  if (!text) {
    warnings.push('Empty reflection');
  }

  // Email addresses.
  if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text)) {
    warnings.push('Contains an email address');
  }

  // Telephone numbers, including UK and international formats.
  if (/(?:\+?\d[\d\s().-]{8,}\d)/.test(text)) {
    warnings.push('Possible telephone number');
  }

  // Common automatic email signatures.
  if (/sent from my (iphone|ipad|android|mobile)/i.test(text)) {
    warnings.push('Possible automatic email signature');
  }

  // Common sign-offs at the end of an email.
  if (/(?:^|\n)\s*(kind regards|best regards|warm regards|regards|cheers|sincerely|many thanks)[,!]?\s*$/im.test(text)) {
    warnings.push('Possible email sign-off');
  }

  // Email headers or quoted-message markers.
  if (/(?:^|\n)\s*(from:|to:|subject:|sent:|on .+wrote:|>)/im.test(text)) {
    warnings.push('Possible quoted email content');
  }

  // Unusually long responses.
  if (text.length > 1500) {
    warnings.push('Unusually long reflection');
  }

  return {
    status: warnings.length ? 'Needs Review' : 'Approved',
    notes: warnings.join('; ')
  };
}
