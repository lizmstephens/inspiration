// Pure decision function. The caller must serialise runs, reconcile replies,
// persist confirmed transitions and pass an authoritative public ID snapshot.
// All timestamps are epoch milliseconds. London date keys use YYYY-MM-DD.
function dhCollectivePlan_(rows, now, launching, londonDay, morning) {
  const day = londonDay(now), week = 7 * 86400000;
  const ids = new Set(), open = [], pending = [], ready = [], retire = [], review = [];
  const active = row => row.approved && !row.hold;
  const publishedToday = rows.some(r => r.publishedDay === day);
  let openedToday = false, sentToday = false;
  for (const row of rows) {
    if (!row.id || ids.has(row.id)) throw Error('Missing or duplicate discovery ID');
    ids.add(row.id);
    if (row.sentDay === day) sentToday = true;
    if (row.publishedDay || row.retired) continue;
    if (row.openedAt == null) {
      if (row.sentDay || row.closesAt != null) throw Error('Reconcile previous delivery for '+row.id);
      if (active(row) && (!row.notBefore || row.notBefore <= day)) pending.push(row);
      continue;
    }
    if (!Number.isFinite(row.openedAt) || row.openedAt > now ||
        !Number.isFinite(row.closesAt) || row.closesAt <= row.openedAt)
      throw Error('Invalid exploration dates for '+row.id);
    if (londonDay(row.openedAt) === day) openedToday = true;
    if (!active(row) || row.uncertain) {review.push(row.id);continue;}
    if (row.closesAt > now) {open.push(row);continue;}
    if (!row.reconciled) {review.push(row.id);continue;}
    const hasHuman = (row.responses||[]).some(c => c.kind==='human' && c.person &&
      c.authorized && c.approved && !c.test && !c.withdrawn && String(c.text||'').trim() &&
      Number.isFinite(c.at) && c.at < row.closesAt);
    if (hasHuman) ready.push(row);
    else retire.push(row.id);
  }
  if (open.length>7) throw Error('Too many active explorations');
  const byDeadline=(a,b)=>a.closesAt-b.closesAt||a.id.localeCompare(b.id);
  ready.sort(byDeadline);
  const publish = !publishedToday && ready.length ? ready.shift().id : null;
  const start = [];
  if (launching) {
    if (open.some(r=>r.launch)) throw Error('Resume existing launch plan');
    const missing = 7-open.length;
    if (pending.length < missing || review.length)
      return {blocked:true,shortfall:Math.max(0,missing-pending.length),review};
    const slots=Array.from({length:7},(_,i)=>morning(day,i+1));
    for(const row of open){
      const i=slots.findIndex(t=>londonDay(t)===londonDay(row.closesAt));
      if(i<0)throw Error('Check existing closing dates');
      slots.splice(i,1);
    }
    slots.forEach((closesAt,i)=>start.push({...pending[i],launch:true,openedAt:now,closesAt}));
  } else if (!openedToday && open.length<7 && pending.length && !review.length && now>=morning(day,0)){
    start.push({...pending[0],openedAt:now,closesAt:now+week});
  }
  const queue=open.concat(start).sort(byDeadline);
  // Only one invitation per London day. Never replay an earlier send.
  const candidate = !sentToday && now>=morning(day,0) && now<morning(day,0)+3600000 &&
    queue.find(r=>!r.sentDay && !r.deliveryUncertain && (!r.launch && londonDay(r.openedAt)===day));
  return {start,queue:queue.map(r=>r.id),publish,retire,review,waiting:ready.map(r=>r.id),
          invite:candidate?candidate.id:null,openingList:queue.filter(r=>r.launch && !r.sentDay && !r.deliveryUncertain).map(r=>r.id)};
}

// Read-only rollout audit. Does not trigger mail, writes or publication.
function auditCollectiveOpening() {
  const book=dhSpreadsheet(), zone='Europe/London';
  const day=t=>Utilities.formatDate(new Date(t),zone,'yyyy-MM-dd');
  const morning=(key,i)=>Utilities.parseDate(
    new Date(Date.parse(key+'T12:00:00Z')+i*86400000).toISOString().slice(0,10)+' 08:00',
    zone,'yyyy-MM-dd HH:mm').getTime();
  const response=UrlFetchApp.fetch('https://raw.githubusercontent.com/lizmstephens/inspiration/main/inspiration.json');
  const published=new Map(JSON.parse(response.getContentText()).map(d=>[d.id,d.date]));
  if(!published.size)throw Error('Cannot confirm public archive');
  const now=Date.now();
  const rows=dhReadRows('Discoveries').filter(d=>d.ID).map(d=>{
    const id=String(d.ID).trim();
    if(published.has(id))return {id,publishedDay:published.get(id)};
    const approved=String(d.Status).trim().toLowerCase()==='approved';
    const sent=d['First emailed at'];
    if(!sent)return {id,approved,notBefore:dhDate(d['Email Date'])};
    if(!(sent instanceof Date)||!d['Publication Date'])throw Error('Check prior delivery for '+id);
    return {id,approved,sentDay:day(sent),openedAt:sent.getTime(),
      closesAt:morning(dhDate(d['Publication Date']),0),reconciled:false};
  });
  const plan=dhCollectivePlan_(rows,now,true,day,morning);
  const summary={approvedUnpublished:rows.filter(r=>r.approved).length,
    pendingApproval:rows.filter(r=>!r.publishedDay&&!r.approved).length,
    shortfall:plan.shortfall||0,review:plan.review,blocked:!!plan.blocked,
    slots:(plan.start||[]).map(r=>[r.id,day(r.closesAt)]),
    triggers:ScriptApp.getProjectTriggers().map(t=>t.getHandlerFunction())};
  console.log(JSON.stringify(summary));
  return summary;
}
