const assert=require('node:assert/strict');
const code=require('fs').readFileSync(require('node:path').join(__dirname, '../mac/journal.js'),'utf8');
const test=eval(code.slice(0,code.indexOf("  let monthCursor=")).replace("document.getElementById('little-day')",'{}')+`
return {add:(d,t)=>rows.push([d,t,'活动']),set:r=>rows=r,bounds,aggregate,shift,minutes,parts,iso};})()`);
const {set,aggregate,iso,bounds,minutes,shift}=test;
const first=Date.parse('2026-05-31T00:00:00Z')/86400000, next=first+1;
for(const [s,m] of [['0700',420],['07:30',450],['7:30',450],['7',420],['23：30',1410],['00:00',0],['23:59',1439],['00:60',NaN],['27',NaN],['',NaN]])assert.equal(minutes(s),m);
set([[first*1440+1410,450,'睡觉'],[next*1440+420,20,'玩手机'],[next*1440+720,40,'玩手机']]);
for(const p of ['day','week','month']){
 assert.equal(aggregate(first,p).total,30);
 assert.deepEqual(aggregate(next,p).groups,[{n:'睡觉',m:420,avg:420},{n:'玩手机',m:60,avg:60}]);
 assert.equal(aggregate(next,p).total,480);
}
assert.deepEqual(bounds(Date.parse('2026-12-31')/86400000,'week').map(iso),['2026-12-28','2027-01-04']);
assert.equal(iso(shift(Date.parse('2024-01-31')/86400000,'month',1)),'2024-02-29');
set(Array.from({length:12000},(_,i)=>[first*1440+i*60,60,'测试']));
assert.equal(aggregate(next,'month').total,30*1440);
assert.equal(aggregate(next,'week').total,7*1440);
console.log('Production JS aggregation, civil times and month/year tests passed');
