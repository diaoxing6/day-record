// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: teal; icon-glyph: clock;

// 一日小记简洁版 1.1 · 使用 Scriptable 原生列表和输入框。
// 这是完整的可编辑源码。与一日小记共用同一份本机和 iCloud 记录。

function phoneStorage() {
  const local = FileManager.local();
  const dir = local.joinPath(local.libraryDirectory(), 'OneDayJournal');
  const live = local.joinPath(dir, 'journal.json');
  const previous = local.joinPath(dir, 'previous.json');
  const pending = local.joinPath(dir, 'pending.json');
  const downloads = new Map();
  let current;

  function checked(value) {
    if (!value || typeof value.raw !== 'string' || typeof value.state !== 'string' ||
        typeof value.revision !== 'string' || !value.revision ||
        typeof value.device !== 'string' || !/^[a-zA-Z0-9-]+$/.test(value.device)) {
      throw Error('手机记录格式无效。');
    }
    const raw = JSON.parse(value.raw);
    if (!raw || raw.version !== 1 || !Array.isArray(raw.entries)) throw Error('手机记录格式无效。');
    if (value.state) {
      const state = JSON.parse(value.state);
      if (!state || typeof state !== 'object' || Array.isArray(state)) throw Error('同步记录格式无效。');
    }
    return value;
  }

  // 部分 iPhone 会拒绝 move 到已存在的文件。只写入本应用持有的文件，
  // 逐次回读确认，先保留旧内容。任何时候都不先删除主文件或云端副本。
  function writeVerified(fm, file, value) {
    const old = fm.fileExists(file) ? fm.readString(file) : null;
    if (old === value) return;
    try {
      fm.writeString(file, value);
      if (fm.readString(file) !== value) throw Error('写入不完整，请检查剩余空间。');
    } catch (err) {
      // 写入失败时尽力恢复写入前的内容。另有本机上一次提交和本次待写入的副本。
      if (typeof old === 'string') {
        try { if (fm.readString(file) !== old) fm.writeString(file, old); } catch (_) {}
      }
      throw err;
    }
  }

  function commitLocal(value) {
    const text = JSON.stringify(value);
    writeVerified(local, pending, text);
    writeVerified(local, live, text);
    // 只清理已确认写入的临时副本。清理失败也不影响已完成的保存。
    try { if (local.readString(pending) === text) local.remove(pending); } catch (_) {}
  }

  function readLocal() {
    if (!local.fileExists(dir)) local.createDirectory(dir, true);
    const present = [live, pending, previous].filter(file => local.fileExists(file));
    if (!present.length) {
      const blank = { raw: '{"version":1,"entries":[]}', state: '',
        revision: UUID.string(), device: UUID.string() };
      commitLocal(blank);
      return blank;
    }
    for (const file of present) {
      const text = local.readString(file);
      if (typeof text !== 'string') throw Error('手机记录暂时无法读取，请稍后重试。');
      let value;
      try { value = checked(JSON.parse(text)); }
      catch (_) { continue; }
      if (file !== live) {
        if (local.fileExists(live)) {
          local.copy(live, local.joinPath(dir, 'damaged-' + UUID.string() + '.json'));
        }
        // 恢复旧版本后改用新的写入者编号，避免离线再次使用已上传的版本号。
        value.device = UUID.string();
        value.revision = UUID.string();
        commitLocal(value);
      }
      return value;
    }
    throw Error('手机记录无法读取，原文件已保留。请先检查 Mac 上的一日小记备份。');
  }

  function checkRevision() {
    if (!current) throw Error('请先打开本机记录。');
    const latest = checked(JSON.parse(local.readString(live)));
    if (latest.revision !== current.revision || latest.device !== current.device) {
      throw Error('另一窗口已修改记录，请关闭并重新运行一日小记。');
    }
  }

  function save(req) {
    checkRevision();
    if (req.revision !== current.revision) throw Error('记录已变化，请重新运行一日小记。');
    const next = checked({ raw: req.raw, state: req.state, device: current.device,
      revision: UUID.string() });
    writeVerified(local, previous, JSON.stringify(current));
    commitLocal(next);
    current = next;
    return current.revision;
  }

  function drive() {
    let fm;
    try { fm = FileManager.iCloud(); } catch (_) {}
    if (!fm) throw Error('请为 Scriptable 开启 iCloud 云盘。仍可在本机记录时间。');
    const root = fm.joinPath(fm.documentsDirectory(), 'OneDaySync');
    if (!fm.fileExists(root)) fm.createDirectory(root, true);
    return { fm, root, ownName: 'device-' + current.device + '.json' };
  }

  // 未下载的文件先通知 iCloud 取回，下次轮询再读取。网络慢时也不占用本机保存队列。
  function requestDownload(fm, path) {
    const now = Date.now();
    if (downloads.has(path) && now - downloads.get(path) < 60000) return;
    downloads.set(path, now);
    const finish = () => { if (downloads.get(path) === now) downloads.delete(path); };
    try { Promise.resolve(fm.downloadFileFromiCloud(path)).then(finish, finish); }
    catch (_) { finish(); }
  }

  function pull() {
    checkRevision();
    const { fm, root, ownName } = drive();
    let waiting = false, peers = 0, own = false;
    const snapshots = [];
    const names = new Set(fm.listContents(root).map(name =>
      name.replace(/^\.(device-[a-zA-Z0-9-]+\.json)\.icloud$/, '$1')));
    for (const name of names) {
      if (!/^device-[a-zA-Z0-9-]+\.json$/.test(name)) continue;
      const path = fm.joinPath(root, name);
      if (fm.fileExists(path) && fm.isDirectory(path)) continue;
      const isOwn = name === ownName;
      if (isOwn) own = true;
      else peers++;
      if (!fm.isFileDownloaded(path)) {
        waiting = true;
        requestDownload(fm, path);
        continue;
      }
      const text = fm.readString(path);
      if (!text) { waiting = true; continue; }
      if (!isOwn || text !== current.state) snapshots.push(text);
    }
    return { enabled: true, snapshots, waiting, peers, own };
  }

  function push(req) {
    checkRevision();
    if (!req.state || req.state !== current.state) throw Error('请先在本机保存记录，再同步。');
    const { fm, root, ownName } = drive();
    const path = fm.joinPath(root, ownName);
    if (fm.fileExists(path)) {
      if (!fm.isFileDownloaded(path)) {
        requestDownload(fm, path);
        throw Error('正在下载本机的云端副本，请稍后重试。');
      }
      if (fm.readString(path) === current.state) return true;
    }
    writeVerified(fm, path, current.state);
    return true;
  }

  return req => {
    switch (req.command) {
      case 'load':
        current = readLocal();
        return Object.assign({ enabled: true }, current);
      case 'save': return save(req);
      case 'pull': return pull();
      case 'push': return push(req);
      default: throw Error('手机端不支持此操作。');
    }
  };
}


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

})();

// 本地保存完成后再检查云盘。与电脑共用同一套合并和冲突处理规则。
function createNativeJournal(route) {
  const S=globalThis.DaySync;
  let state, projection, stored, device, revision, note='尚未检查云盘', issue='';
  function open(){
    const disk=route({command:'load'}), raw=JSON.parse(disk.raw);
    const s=disk.state ? S.merge(S.empty(),JSON.parse(disk.state)) : S.apply(S.empty(),raw.entries,disk.device);
    const v=S.view(s);
    if(JSON.stringify(v.rows)!==JSON.stringify(raw.entries)) throw Error('本机记录与同步信息不一致，已保留原文件。');
    device=disk.device;revision=disk.revision;state=s;projection=v;stored=disk.state;
  }
  function persist(next){
    const value=S.encode(next);
    if(value===stored)return;
    const view=S.view(next);
    const rev=route({command:'save',revision,state:value,raw:JSON.stringify({version:1,entries:view.rows})});
    if(!rev) throw Error('无法确认本机已保存。');
    state=next;stored=value;projection=view;revision=rev;
  }
  function sync(){
    try{
      const cloud=route({command:'pull'});
      let next=state;
      for(const data of new Set(cloud.snapshots)){
        if(data!==stored)next=S.merge(next,JSON.parse(data));
      }
      persist(next);
      if(!cloud.waiting)route({command:'push',state:stored});
      note=cloud.waiting?'正在下载云盘文件':(cloud.peers?'已检查云盘':'等待另一台设备');
      issue='';
      return !cloud.waiting;
    }catch(e){
      issue=String(e.message||e);note='云盘暂不可用，稍后重试';return false;
    }
  }
  function change(next){persist(S.apply(state,next,device));sync();}
  function resolve(id,alternate){persist(S.resolve(state,id,alternate,device));sync();}
  return {open,sync,change,resolve,rows:()=>projection.rows,conflicts:()=>projection.conflicts,
    note:()=>note,issue:()=>issue};
}
function nativeDates(){
  const M=1440,MS=86400000,first=-25567,limit=47482;
  const pad=n=>String(n).padStart(2,'0');
  const date=d=>new Date(d*MS);
  const iso=d=>date(d).toISOString().slice(0,10);
  const day=t=>Math.floor(t/M);
  const time=t=>pad(Math.floor(((t%M+M)%M)/60))+':'+pad((t%60+60)%60);
  const length=t=>t<60?t+'分钟':Math.floor(t/60)+'小时'+(t%60?t%60+'分':'');
  const interval=r=>time(r[0])+' – '+(day(r[0])!==day(r[0]+r[1])?'次日 ':'')+time(r[0]+r[1]);
  function today(){
    const d=new Date();return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/MS;
  }
  function parseDay(text){
    const s=text.trim().replace(/[.\/]/g,'-').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
    const m=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if(!m)return NaN;
    const n=Date.UTC(+m[1],+m[2]-1,+m[3])/MS;
    return n>=first && n<limit && iso(n)===m[1]+'-'+pad(+m[2])+'-'+pad(+m[3])?n:NaN;
  }
  function parseTime(text,end){
    const m=/^(\d{1,2})[:：]?(\d{2})$/.exec(text.trim());
    if(!m)return NaN;
    if(end&&+m[1]===24&&+m[2]===0)return 0;
    return +m[1]<24 && +m[2]<60 ? +m[1]*60+Number(m[2]) : NaN;
  }
  function month(d,offset){
    const a=date(d);return Date.UTC(a.getUTCFullYear(),a.getUTCMonth()+offset,1)/MS;
  }
  function span(d,p){
    const mon=d-(date(d).getUTCDay()+6)%7;
    return p===0?[d,d+1]:p===1?[mon,mon+7]:[month(d,0),month(d,1)];
  }
  function summary(rows,d,p){
    const [a,b]=span(d,p),left=a*M,right=b*M;
    const totals=new Map(),days=new Map(),details=[];
    let total=0;
    for(const row of rows){
      const begin=Math.max(left,row[0]),finish=Math.min(right,row[0]+row[1]);
      if(finish<=begin)continue;
      const n=finish-begin;
      total+=n;totals.set(row[2],(totals.get(row[2])||0)+n);details.push({row,n});
      for(let t=begin;t<finish;){
        const limit=Math.min(finish,(day(t)+1)*M);
        days.set(day(t),(days.get(day(t))||0)+limit-t);
        t=limit;
      }
    }
    return {a,b,total,details,days,totals:[...totals].sort((x,y)=>y[1]-x[1])};
  }
  return {M,day,time,length,iso,interval,parseDay,parseTime,month,today,span,summary,first,limit};
}

async function runNativeJournal(){
  const D=nativeDates(),M=D.M;
  const message=e=>String(e.message||e);
  async function info(title,body){
    const a=new Alert();a.title=title;a.message=body;a.addAction('知道了');await a.presentAlert();
  }
  async function choose(title,body,actions,destructive){
    const a=new Alert();a.title=title;a.message=body;
    actions.forEach((label,i)=>{if(i===destructive)a.addDestructiveAction(label);else a.addAction(label);});
    a.addCancelAction('取消');
    return await a.presentAlert();
  }
  let journal,table,busy=false,closed=false,cursor=D.today(),period=0,scheduled=null,renderKey='';
  const describe=r=>D.iso(D.day(r[0]))+'  '+D.interval(r)+'\n'+r[2]+' · '+D.length(r[1]);
  const title=d=>D.iso(d)+'  周'+'日一二三四五六'[new Date(d*86400000).getUTCDay()];
  function selectDay(d){
    if(d<D.first||d>=D.limit)throw Error('支持的日期为 1900 年至 2099 年。');
    cursor=d;
  }
  async function pickDate(){
    const a=new Alert();a.title='选择日期';a.message='输入年月日，也可以直接回到今天。';
    a.addTextField('年-月-日',D.iso(cursor));a.addAction('前往');a.addAction('今天');a.addCancelAction('取消');
    const i=await a.presentAlert();if(i<0)return;
    const d=i===1?D.today():D.parseDay(a.textFieldValue(0));
    if(!Number.isFinite(d))throw Error('请按年、月、日输入，例如 2026-12-25。');
    selectDay(d);
  }
  function move(dir){
    const next=period===2?D.month(cursor,dir):cursor+dir*(period===1?7:1);
    selectDay(next);
  }
  async function edit(old){
    const now=new Date(),rows=journal.rows();
    let start=cursor*M;
    const last=rows.filter(r=>r[0]+r[1]>start && r[0]+r[1]<(cursor+1)*M).pop();
    if(last) start=last[0]+last[1];
    else if(cursor===D.today()) start+=Math.max(0,now.getHours()*60+now.getMinutes()-30);
    const original=old||[start,30,''];
    let fields=[original[2],D.time(original[0]),D.time(original[0]+original[1]),D.iso(D.day(original[0]))];
    let problem='';
    while(!closed){
      const a=new Alert();
      a.title=old?'修改记录':'记一笔';
      a.message=problem||'依次填写事项、开始时间、结束时间和开始日期。\n结束时间更早时自动记到次日。';
      ['睡觉、玩手机或其他事项','开始时间，如 23:30','结束时间，如 07:30','开始日期'].forEach((text,i)=>a.addTextField(text,fields[i]));
      a.addAction('保存');a.addAction('选常用事项');
      if(old)a.addDestructiveAction('删除这条记录');
      a.addCancelAction('取消');
      const result=await a.presentAlert();
      if(result<0)return;
      fields=fields.map((x,i)=>a.textFieldValue(i).trim());
      if(result===1){
        const items=['睡觉','玩手机','工作','吃饭','运动','学习'];
        const n=await choose('常用事项','也可以在第一行输入任意事项。',items);
        if(n>=0)fields[0]=items[n];continue;
      }
      if(old&&result===2){
        if(await choose('确认删除？',describe(old)+'\n删除会同步到其他设备。',['删除'],0)===0)journal.change(rows.filter(r=>r!==old));
        return;
      }
      const name=fields[0],s=D.parseTime(fields[1]),e=D.parseTime(fields[2],true),d=D.parseDay(fields[3]);
      if(!name||name.length>24){problem='请填写事项，最长 24 个字。';continue;}
      if(!Number.isFinite(d)){problem='最后一行请填写有效日期，例如 2026-12-25。';continue;}
      if(!Number.isFinite(s)||!Number.isFinite(e)||s===e){problem='请用 24 小时制输入，开始和结束时间不能相同。';continue;}
      const next=[d*M+s,(e-s+M)%M,name];
      const overlap=rows.find(r=>r!==old&&r[0]<next[0]+next[1]&&r[0]+r[1]>next[0]);
      if(overlap){problem='与已有记录重叠，请调整时间。\n'+describe(overlap);continue;}
      try{
        journal.change(rows.filter(r=>r!==old).concat([next]).sort((a,b)=>a[0]-b[0]));
      }catch(err){problem=message(err);continue;}
      cursor=d;period=0;
      return;
    }
  }
  async function conflict(){
    const c=journal.conflicts()[0];if(!c)return;
    const text='当前\n'+(c.against.map(describe).join('\n')||'已删除')+'\n\n另一份\n'+describe(c.row);
    const i=await choose('选择保留的版本',text,['保留当前','改用另一份']);
    if(i>=0)journal.resolve(c.id,i===1);
  }
  async function check(){
    journal.sync();
    await info('iCloud · '+journal.note(),journal.issue()||'时间记录保存在本机。两端打开后会自动检查云盘，文件传输可能有延迟。');
  }
  function action(fn){
    return async ()=>{
      if(busy||closed)return;
      busy=true;
      try{await fn();}
      catch(e){await info('操作未完成',message(e));}
      finally{busy=false;if(!closed)render(true);}
    };
  }
  function line(text,sub,onTap,highlight){
    const row=new UITableRow();row.height=sub?62:44;row.dismissOnSelect=false;
    const cell=row.addText(text,sub||'');
    if(highlight){cell.titleFont=Font.boldSystemFont(17);cell.titleColor=Color.dynamic(new Color('#116B65'),new Color('#69D4C3'));}
    if(onTap)row.onSelect=action(onTap);
    table.addRow(row);
  }
  function buttons(items){
    const row=new UITableRow();row.height=49;row.dismissOnSelect=false;
    for(const [label,fn] of items){
      const cell=row.addButton(label);cell.dismissOnTap=false;cell.centerAligned();cell.onTap=action(fn);
    }
    table.addRow(row);
  }
  function render(refresh){
    const report=D.summary(journal.rows(),cursor,period);
    const {a,b,total,totals,details,days}=report;
    const key=JSON.stringify([cursor,period,details,journal.note(),journal.issue(),journal.conflicts()]);
    if(key===renderKey&&!refresh)return;
    renderKey=key;table.removeAllRows();
    const caption=period===0?title(cursor):period===1?D.iso(a)+' 至 '+D.iso(b-1):D.iso(a).slice(0,7);
    line('一日小记  ·  '+['每日','每周','每月'][period]+'   1.1',caption,pickDate,true);
    buttons(['每日','每周','每月'].map((v,i)=>[(i===period?'✓ ':'')+v,()=>{period=i;}]));
    const unit=['天','周','月'][period];
    buttons([['‹ 上一'+unit,()=>move(-1)],['选日期',pickDate],['下一'+unit+' ›',()=>move(1)]]);
    line('＋ 记一笔','添加 '+D.iso(cursor)+' 的记录，也可补记其他日期',()=>edit(null),true);
    if(journal.conflicts().length)line('需要确认 '+journal.conflicts().length+' 条记录','点这里比较并选择保留的版本',conflict,true);
    line('已记录  '+D.length(total),period===0?'未记录 '+D.length(M-total):'共记录 '+days.size+' 天',null,true);
    for(const [name,n] of totals)line(name+'   ·   '+D.length(n));
    if(period===0){
      if(details.length)line('时间明细  ·  '+details.length+' 条','点一条记录可修改或删除',null,true);
      for(const {row,n} of details){
        line(row[2]+'  ·  '+D.length(n),(D.day(row[0])<cursor?'前一天开始  ':'')+D.interval(row),()=>edit(row));
      }
    }else{
      for(const [d,n] of days)line(title(d)+'  ·  '+D.length(n),'查看当天记录',()=>{cursor=d;period=0;});
    }
    line('iCloud  ·  '+journal.note(),'点这里立即检查同步状态',check,true);
    if(refresh)table.reload();
  }
  try{
    journal=createNativeJournal(phoneStorage());journal.open();journal.sync();
    table=new UITable();table.showSeparators=true;render(false);
    scheduled=Timer.schedule(15000,true,()=>{
      if(!busy&&!closed){const before=renderKey;journal.sync();render(false);if(renderKey!==before)table.reload();}
    });
    await table.present(false);
  }catch(e){await info('一日小记暂时无法打开',message(e)+'\n请保留原来的记录文件。');}
  finally{closed=true;if(scheduled)scheduled.invalidate();}
}
await runNativeJournal();
Script.complete();
