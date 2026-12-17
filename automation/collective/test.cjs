const fs=require('fs'),assert=require('assert/strict');
eval(fs.readFileSync(__dirname+'/Collective.gs','utf8'));
const day=t=>new Date(t).toISOString().slice(0,10), D=86400000;
const am=(d,i)=>Date.parse(d+'T08:00Z')+i*D;
const now=Date.parse('2026-12-17T23:00Z');
const run=(rows,t=now,launch=true)=>dhCollectivePlan_(rows,t,launch,day,am);
const human={kind:'human',person:'editor',approved:true,authorized:true,text:'human',at:now-1};
let rows=[1,2].map(id=>({id:String(id),approved:true,openedAt:now-id*D,closesAt:am(day(now),id),sentDay:day(now-(id-1)*D),responses:[human],reconciled:true}));
rows.push(...Array.from({length:17},(_,i)=>({id:String(i+3),approved:false})));
assert.equal(run(rows).shortfall,5);
rows.slice(2).forEach(r=>r.approved=true);
let p=run(rows);assert.equal(p.start.length,5);assert.equal(p.invite,null);
function apply(p,t){
 for(const r of p.start)Object.assign(rows.find(x=>x.id===r.id),r,{reconciled:true});
 for(const row of rows){
 if(row.id===p.publish)row.publishedDay=day(t);
 if(p.retire.includes(row.id))row.retired=true;
 if(p.invite===row.id){assert(!row.sentDay);row.sentDay=day(t)}
 }}
apply(p,now);
for(let i=1;i<=12;i++){
 const t=am(day(now),i);
 p=run(rows,t,false);
 assert.equal(p.queue.length,7);assert.equal(p.start.length,1);
 assert.equal(p.start[0].closesAt,t+7*D);
 assert.equal(p.publish,i<3?String(i):null);
 assert.equal(p.retire.length,i<=2?0:1);
 assert.equal(p.invite,p.start[0].id);assert.equal(p.openingList.length,i===1?5:0);for(const r of rows)if(p.openingList.includes(r.id))r.sentDay=day(t);apply(p,t);
 const again=run(rows,t,false);assert(!again.invite&&!again.publish&&!again.start.length&&!again.retire.length);
}
for(const changes of [{test:true},{withdrawn:true},{kind:'AI'},{at:now},{authorized:false},{approved:false}]){
 const x={id:'x',approved:true,reconciled:true,openedAt:now-D,closesAt:now,responses:[{...human,...changes}]};
 assert.deepEqual(run([x],now,false).retire,['x']);
 assert.deepEqual(run([{...x,reconciled:false}],now,false).review,['x']);
}
console.log('Passed opening week, 12 daily cycles, duplicate runs, retirement and approval checks');
