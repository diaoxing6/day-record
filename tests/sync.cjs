'use strict';
const assert=require('node:assert/strict');
const {empty,apply,merge,view,resolve,encode}=require('../mac/sync.js');
const A='mac-01', B='phone-02', C='ipad-03';
const data=s=>view(s).rows;
const same=(x,y)=>assert.equal(encode(x),encode(y));
const stable=s=>{
  same(merge(s,s),s);
  same(merge(empty(),JSON.parse(encode(s))),s);
  same(apply(s,data(s),A),s);
};
const checkMerge=(a,b)=>{
  const m=merge(a,b);
  same(m,merge(b,a));
  same(m,merge(m,a));
  same(m,merge(m,b));
  stable(m);
  return m;
};
const sleep=[-30,480,'睡觉'], phone=[450,30,'玩手机'], work=[480,210,'工作'];
const init=apply(empty(),[sleep],A), baseline=encode(init);
const mac=apply(init,[sleep,work],A), mobile=apply(init,[sleep,phone],B);
const both=checkMerge(mac,mobile);
assert.equal(encode(init),baseline);
assert.deepEqual(view(both),{rows:[sleep,phone,work],conflicts:[]});
const deleted=apply(both,[phone,work],B);
assert.deepEqual(data(checkMerge(deleted,mac)),[phone,work]);
assert.deepEqual(data(checkMerge(deleted,mobile)),[phone,work]);
const removed=apply(deleted,[],A);
same(merge(removed,both),removed);
assert.deepEqual(data(removed),[]);
stable(removed);

// A changed start time should retain its ID across devices, even after moving days.
const moved=[1450,30,'阅读'], moving=apply(both,[sleep,work,moved],A);
const renamed=[450,30,'通勤'], renaming=apply(both,[sleep,renamed,work],B);
const differing=checkMerge(moving,renaming);
let inspection=view(differing);
assert.equal(inspection.rows.length,3);
assert.equal(inspection.conflicts.length,1);
assert.deepEqual(inspection.conflicts[0].row,moved);
assert.deepEqual(inspection.conflicts[0].against,[renamed]);
const chooseMoved=resolve(differing,inspection.conflicts[0].id,true,A);
const chooseRenamed=resolve(differing,inspection.conflicts[0].id,false,B);
assert.deepEqual(view(chooseMoved),{rows:[sleep,work,moved],conflicts:[]});
assert.deepEqual(view(chooseRenamed),{rows:[sleep,renamed,work],conflicts:[]});
for(const winner of [chooseMoved,chooseRenamed]) {
  stable(winner);
  same(merge(winner,differing),winner);
  assert.throws(()=>resolve(winner,inspection.conflicts[0].id,true,A));
}
assert.equal(view(checkMerge(chooseMoved,chooseRenamed)).conflicts.length,1);
const replacement=apply(both,[[0,400,'休息'],phone,work],A);
const deleteEdit=checkMerge(deleted,replacement);
inspection=view(deleteEdit);
assert.deepEqual(inspection.rows,[phone,work]);
assert.equal(inspection.conflicts.length,1);
assert.deepEqual(inspection.conflicts[0].against,[]);
for(const accept of [true,false]) {
  const decision=resolve(deleteEdit,inspection.conflicts[0].id,accept,C);
  assert.deepEqual(view(decision),{rows:accept?data(replacement):[phone,work],conflicts:[]});
  same(merge(decision,deleted),decision);
  same(merge(decision,replacement),decision);
}
const unchanged=checkMerge(apply(init,[sleep,phone],A),apply(init,[sleep,phone],B));
assert.deepEqual(view(unchanged),{rows:[sleep,phone],conflicts:[]});
const dedupEdit=apply(unchanged,[sleep,renamed],A);
assert.deepEqual(view(checkMerge(dedupEdit,unchanged)),{rows:[sleep,renamed],conflicts:[]});
assert.deepEqual(view(checkMerge(apply(unchanged,[sleep],B),unchanged)),{rows:[sleep],conflicts:[]});

// Cross-midnight overlap. The alternate blocks two otherwise valid entries.
const long=[1430,100,'睡觉'], short1=[1430,30,'散步'], short2=[1460,60,'通勤'];
const overlap=checkMerge(apply(empty(),[long],A),apply(empty(),[short1,short2],B));
inspection=view(overlap);
assert.deepEqual(inspection.rows,[short1,short2]);
assert.deepEqual(inspection.conflicts[0].against,[short1,short2]);
for (const keep of [true,false]) {
  const chosen=resolve(overlap,inspection.conflicts[0].id,keep,B);
  assert.deepEqual(view(chosen),{rows:keep?[long]:[short1,short2],conflicts:[]});
  same(merge(chosen,overlap),chosen);
}
// Three independent edits, one decision at a time.
const alternate=apply(both,[sleep,[450,30,'步行'],work],C);
const three=checkMerge(differing,alternate);
same(three,merge(moving,merge(renaming,alternate)));
assert.equal(view(three).conflicts.length,2);
const one=resolve(three,view(three).conflicts[0].id,false,A);
assert.equal(view(one).conflicts.length,1);
same(merge(one,three),one);

// Reject malformed snapshots and prevent mutation of caller-owned objects.
const clone=()=>JSON.parse(baseline);
const badRows=[undefined,null,[],[0,0,'睡觉'],[0,1440,'睡觉'],[0,1.5,'睡觉'],[0,1,''],[0,1,'   '],
  [0,1,'\uFEFF'],[0,1,'\n'],[0,1,'\x00X'],[0,1,'a'.repeat(25)],[0,1,'😀'.repeat(13)],[0,1,'\uDFFF'],
  [-36816481,1,'睡觉'],[68374079,2,'睡觉'],[Infinity,1,'睡觉'],[true,1,'睡觉'],['0',1,'睡觉'],[0,1,{}],
  [0,1,'x',3]];
for(const bad of badRows) {
  assert.throws(()=>apply(empty(),[bad],A));
  const s=clone();
  s.records[0][4]=bad;
  assert.throws(()=>merge(init,s));
}
for(const mutator of [
  s=>s.format='wrong',s=>s.devices[0][1]=0,s=>s.devices[0][0]='a/../x',
  s=>s.records[0][0]=-1,s=>s.records[0][3]=2,s=>s.records.push(s.records[0]),
  s=>s.devices.push(s.devices[0]),s=>s.records[0].push('x'),s=>s.devices[0][1]=Infinity,
  s=>s.records=[],s=>s.devices={},s=>s.records[0][2]='0',s=>s.records[0][2]=true
]) {
  const s=clone();mutator(s);
  assert.throws(()=>merge(init,s));
}
assert.throws(()=>merge(init,apply(empty(),[phone],A)));
assert.throws(()=>apply(empty(),[phone,sleep],A));
assert.throws(()=>apply(empty(),[sleep,[449,1,'喝水']],A));
assert.throws(()=>apply(empty(),[sleep],'__proto__'));
const special=[[-36816480,1,'😀'.repeat(12)],[68374079,1,'<>&"']];
assert.deepEqual(data(apply(empty(),special,A)),special);
const mutableInput=clone(), imported=merge(empty(),mutableInput);
mutableInput.records[0][4][2]='edited';
view(imported).rows[0][2]='edited';
assert.equal(encode(imported),baseline);
assert.equal(encode(init),baseline);

// Exercise multi-device merges with arbitrarily delayed deliveries.
let seed=8372;
const random=n=>{seed=(seed*1664525+1013904223)>>>0;return seed%n;};
const devices=[A,B,C], snapshots=[empty(),empty(),empty()], history=[];
for(let step=0;step<250;step++) {
  const index=random(3), device=devices[index], state=snapshots[index];
  const {rows,conflicts}=view(state);
  let result=state;
  if(history.length && random(4)===0) result=merge(state,history[random(history.length)]);
  else if(conflicts.length && random(3)===0)
    result=resolve(state,conflicts[random(conflicts.length)].id,!!random(2),device);
  else {
    const time=random(25)*60;
    const row=rows.find(r=>r[0]===time);
    if(row && random(2)) rows.splice(rows.indexOf(row),1);
    else if(row) row[2]='学习'+step;
    else rows.push([time,60,'阅读'+step]);
    result=apply(state,rows.sort((a,b)=>a[0]-b[0]),device);
  }
  history.push(result); snapshots[index]=result;
  stable(result);
  const [x,y,z]=snapshots;
  same(merge(merge(x,y),z),merge(z,merge(y,x)));
  const shown=view(result).rows;
  for(let i=1;i<shown.length;i++) assert.ok(shown[i-1][0]+shown[i-1][1]<=shown[i][0]);
}
const final=snapshots.reduce(merge,empty());
for(const old of history) same(merge(final,old),final);

const series=Array.from({length:12000},(_,i)=>[i*60,60,'测试']);
const t=Date.now();
const large=apply(empty(),series,A);
const serialized=encode(large);
const received=merge(empty(),JSON.parse(serialized));
assert.deepEqual(view(received),{rows:series,conflicts:[]});
console.log('DaySync merge and conflict tests passed. 12,000 entries, '+Buffer.byteLength(serialized)+' bytes, '+(Date.now()-t)+' ms for apply/encode/merge/view.');
