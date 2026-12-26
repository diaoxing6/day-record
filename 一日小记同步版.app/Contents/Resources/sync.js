/*
 * Each installation publishes the latest state it knows. A logical entry has a
 * stable creation ID and one or more live revisions. Revision IDs are pairs of
 * device ID and logical counter. No wall clock or iCloud modification date is
 * used to order changes. A null value denotes a deletion.
 *
 * A device's counter covers all earlier revisions from that installation.
 * A missing revision is superseded only if this counter proves it was seen.
 * Concurrent changes survive as separate alternatives until a person decides.
 */
(() => {
  'use strict';
  const FORMAT = 'one-day-sync/1';
  const FIRST = -36816480, END = 68374080, DAY = 1440;
  const empty = () => ({format: FORMAT, devices: [], records: []});
  const bad = (message = '同步文件格式无效，已保留本机记录。') => {throw new Error(message);};
  const deviceOK = d => typeof d === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(d);
  const counterOK = n => Number.isSafeInteger(n) && n > 0 && n < 2 ** 48;
  const tag = (device, number) => device + ':' + number;
  const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
  const byRevision = (a,b) => a.seq-b.seq || compare(a.device,b.device);
  const equals = (x,y) => x === y || (x !== null && y !== null && x[0] === y[0] && x[1] === y[1] && x[2] === y[2]);
  function checked(row) {
    if (!Array.isArray(row) || row.length !== 3) bad();
    const [start,duration,label] = row;
    if (!Number.isSafeInteger(start) || start < FIRST || start >= END ||
        !Number.isSafeInteger(duration) || duration < 1 || duration >= DAY || start + duration > END ||
        typeof label !== 'string' || !label.length || label.length > 24 ||
        !label.replace(/\u200b/g,'').trim() ||
        /[\x00-\x1f\x85\u2028\u2029\ud800-\udfff]/u.test(label)) bad('同步记录的日期、时长或事项名称无效。');
    return [start,duration,label];
  }
  function event(origin,birth,device,seq,row) {
    return {origin,birth,device,seq,row,id:tag(origin,birth),rev:tag(device,seq)};
  }
  // The file format uses integer indices into a sorted device table. Never
  // interpolate a device identifier into an object path, SQL or HTML.
  function read(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || snapshot.format !== FORMAT ||
        !Array.isArray(snapshot.devices) || !Array.isArray(snapshot.records) ||
        snapshot.devices.length > 4096 || snapshot.records.length > 500000 ||
        Object.keys(snapshot).length !== 3) bad();
    const clock = new Map(), versions = new Map(), roots = new Set(), devices = [];
    for (const pair of snapshot.devices) {
      if (!Array.isArray(pair) || pair.length !== 2 || !deviceOK(pair[0]) ||
          !counterOK(pair[1]) || clock.has(pair[0])) bad();
      clock.set(pair[0],pair[1]);
      devices.push(pair[0]);
    }
    let newest=0;
    for (const record of snapshot.records) {
      if (!Array.isArray(record) || record.length !== 5) bad();
      const [oi,birth,di,seq,row] = record;
      if (!Number.isSafeInteger(oi) || oi<0 || oi>=devices.length ||
          !Number.isSafeInteger(di) || di<0 || di>=devices.length ||
          !counterOK(birth) || !counterOK(seq) ||
          birth > clock.get(devices[oi]) || seq > clock.get(devices[di]) ||
          birth > seq || (birth === seq && (oi !== di || row === null))) bad();
      const e = event(devices[oi],birth,devices[di],seq,row === null ? null : checked(row));
      if (versions.has(e.rev)) bad('同步文件包含重复的版本编号。');
      newest=Math.max(newest,e.seq);
      roots.add(e.id);
      versions.set(e.rev,e);
    }
    // An operation can only be replaced by a strictly newer one. A truncated
    // snapshot missing its latest operation must never retire a local revision.
    if (newest !== Math.max(0,...clock.values())) bad('同步文件缺少记录，已停止合并。');
    for (const e of versions.values()) {
      if (e.rev !== e.id && roots.has(e.rev)) bad();
    }
    return {clock,versions,roots};
  }
  function pack(state) {
    if(state.clock.size>4096 || state.versions.size>500000) bad('同步记录过多，请先导出备份。');
    const devices = [...state.clock].sort((a,b)=>compare(a[0],b[0]));
    const index = new Map(devices.map(([key],i)=>[key,i]));
    const records = [...state.versions.values()].sort(byRevision).map(e=>
      [index.get(e.origin),e.birth,index.get(e.device),e.seq,e.row]);
    return {format: FORMAT, devices, records};
  }
  function merge(local,remote) {
    const left = read(local), right = read(remote);
    const versions = new Map(), clock = new Map(left.clock);
    for (const [device,n] of right.clock) clock.set(device,Math.max(clock.get(device)||0,n));
    const collision = () => bad('两份同步记录的版本编号冲突。请保留两份数据，检查设备编号和备份。');
    function add(a,b) {
      for (const e of a.versions.values()) {
        const other = b.versions.get(e.rev);
        if (other) {
          if (other.id !== e.id || !equals(other.row,e.row)) collision();
          versions.set(e.rev,e);
        } else if ((b.clock.get(e.device)||0) < e.seq) {
          versions.set(e.rev,e);
        }
        // Every known logical entry must have a live revision or a tombstone.
        if ((b.clock.get(e.origin)||0) >= e.birth && !b.roots.has(e.id)) collision();
      }
    }
    add(left,right);
    add(right,left);
    const surviving = new Set();
    for (const e of versions.values()) surviving.add(e.id);
    for (const state of [left,right]) for (const id of state.roots) if (!surviving.has(id)) collision();
    return pack({clock,versions});
  }

  // Greedily take the newest non-overlapping alternatives. Each interval
  // touches at most two calendar days, so the index stays small for long logs.
  function project(state) {
    const deleted = new Map(), alternatives = [], byValue = new Map();
    const ordered = [...state.versions.values()].sort((a,b)=>byRevision(b,a));
    for (const e of ordered) {
      if (!e.row) {
        if (!deleted.has(e.id)) deleted.set(e.id,[]);
        deleted.get(e.id).push(e);
        continue;
      }
      const k = e.id+'|'+JSON.stringify(e.row);
      const group = byValue.get(k);
      if (group) group.events.push(e);
      else {
        const candidate = {id:e.rev,root:e.id,row:e.row,events:[e]};
        alternatives.push(candidate);
        byValue.set(k,candidate);
      }
    }
    const days = new Map(), owner = new Map(), selected = [], skipped = [];
    function eachDay(row, fn) {
      const start=Math.floor(row[0]/DAY), end=Math.floor((row[0]+row[1]-1)/DAY);
      for(let day=start;day<=end;day++) fn(day);
    }
    function competitors(c) {
      const set = new Set();
      if (owner.has(c.root)) set.add(owner.get(c.root));
      const [start,duration] = c.row;
      eachDay(c.row, day=>{
        for (const s of days.get(day)||[]) {
          if (s.row[0] < start+duration && start < s.row[0]+s.row[1]) set.add(s);
        }
      });
      return [...set].sort((a,b)=>a.row[0]-b.row[0]);
    }
    for (const c of alternatives) {
      if (deleted.has(c.root) || owner.has(c.root)) {skipped.push(c);continue;}
      const hits = competitors(c);
      if (hits.length) {
        // Two installations may independently record exactly the same activity.
        // Display it once, and update both IDs together on the next local edit.
        if (hits.length===1 && equals(hits[0].row,c.row)) {
          hits[0].groups.push(c);
          owner.set(c.root,hits[0]);
        } else skipped.push(c);
        continue;
      }
      const accepted = {row:c.row,groups:[c]};
      selected.push(accepted);
      owner.set(c.root,accepted);
      eachDay(c.row,day=>{
        if (!days.has(day)) days.set(day,[]);
        days.get(day).push(accepted);
      });
    }
    selected.sort((a,b)=>a.row[0]-b.row[0]);
    const conflicts=skipped.map(c=>({candidate:c,hits:competitors(c)}));
    return {selected,conflicts,deleted,owner};
  }
  function view(snapshot) {
    const p=project(read(snapshot));
    return {
      rows:p.selected.map(s=>s.row),
      conflicts:p.conflicts.map(({candidate:c,hits})=>({id:c.id,row:c.row,against:hits.map(s=>s.row)}))
    };
  }

  function writer(state,device) {
    if (!deviceOK(device)) bad('设备标识无效。');
    let seq = Math.max(0,...state.clock.values());
    return (prior,row)=>{
      if (!counterOK(++seq)) bad('记录版本超出范围。');
      const source=prior[0];
      if (source && row===null && prior.every(e=>e.row===null)) return;
      for (const e of prior) state.versions.delete(e.rev);
      const e=event(source ? source.origin : device,source ? source.birth : seq,device,seq,row);
      state.versions.set(e.rev,e);
      state.clock.set(device,seq);
    };
  }
  function apply(snapshot,nextRows,device) {
    const state=read(snapshot), change=writer(state,device);
    if(!Array.isArray(nextRows)) bad();
    const current = new Map(project(state).selected.map(item=>[item.row[0],item]));
    const fresh=[];
    let previous=FIRST;
    const replace=(item,row)=>{for (const group of item.groups) change(group.events,row);};
    for (const data of nextRows) {
      const row=checked(data);
      if (row[0]<previous) bad('记录时间重叠或顺序不正确，请检查起止时间。');
      previous=row[0]+row[1];
      const prior=current.get(row[0]);
      if (prior) {
        if (!equals(prior.row,row)) replace(prior,row);
        current.delete(row[0]);
      } else fresh.push(row);
    }
    // A start-time edit is still the same activity, even if its sort order moved.
    if (current.size===1 && fresh.length===1) replace(current.values().next().value,fresh[0]);
    else {
      for (const s of current.values()) replace(s,null);
      for (const row of fresh) change([],row);
    }
    return pack(state);
  }
  function resolve(snapshot,id,keepAlternate,device) {
    const state=read(snapshot), change=writer(state,device), p=project(state);
    const conflict=p.conflicts.find(c=>c.candidate.id===id);
    if (!conflict || typeof keepAlternate!=='boolean') bad('此冲突已变化，请刷新后重试。');
    const {candidate:c,hits}=conflict;
    const superseded=[...c.events,...(p.deleted.get(c.root)||[])];
    if (keepAlternate) {
      for (const hit of hits) for (const group of hit.groups) {
        if (group.root===c.root) superseded.push(...group.events);
        else change(group.events,null);
      }
      change(superseded,c.row);
    } else {
      const primary=p.owner.get(c.root);
      if (primary) superseded.push(...primary.groups.find(g=>g.root===c.root).events);
      change(superseded,primary ? primary.row : null);
    }
    return pack(state);
  }
  const encode=snapshot=>JSON.stringify(pack(read(snapshot)));
  const api=Object.freeze({empty,merge,apply,view,resolve,encode});
  globalThis.DaySync=api;
  if (typeof module!=='undefined' && module.exports) module.exports=api;
})();
