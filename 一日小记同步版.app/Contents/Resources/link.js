// A shared transport for the two WebViews. All persistence is acknowledged by the host.
(() => {
  'use strict';
  const phone = document.body.classList.contains('phone');
  const pending = new Map(), queue = [];
  let receiver, next = 0;
  function dispatch() {
    if (receiver && queue.length) {
      const callback = receiver;
      receiver = null;
      callback(queue.shift());
    }
  }
  if(phone) {
    window.phoneTake = send => {receiver=send; dispatch();};
    window.phoneReceive = (id,result,error) => {
      const job = pending.get(id);
      if (!job) return;
      pending.delete(id);
      if(error) job.reject(new Error(error)); else job.resolve(result);
    };
  }
  function post(command, params={}) {
    if (!phone) return window.webkit.messageHandlers.diary.postMessage({command,...params});
    return new Promise((resolve,reject) => {
      const id = ++next;
      pending.set(id,{resolve,reject});
      queue.push({id,command,...params});
      dispatch();
    });
  }

  // Local writes and cloud merges share a revision token. Never upload an uncommitted edit.
  function create(rpc, ui) {
    const S=DaySync;
    let state=S.empty(), stored='', revision='', device='', enabled=false, conflicts=[];
    let pushed='', peers=0, polling=false, retry=false, syncing=false, lastCheck='';
    let label='未连接', reason='', initialized=false;
    function status(title,note='') {
      if(title!==undefined){label=title;reason=note;}
      ui.status({enabled,conflicts,label,reason,peers,lastCheck,syncing,polling});
    }
    function parse(data) {
      const raw=JSON.parse(data.raw);
      if(raw?.version!==1||!Array.isArray(raw.entries)||!data.device||!data.revision) throw Error('无法识别本机记录。');
      device=data.device;revision=data.revision;enabled=data.enabled===true;
      const decoded=data.state?S.merge(S.empty(),JSON.parse(data.state)):S.apply(S.empty(),raw.entries,device);
      const view=S.view(decoded);
      if(JSON.stringify(view.rows)!==JSON.stringify(raw.entries)) throw Error('本机记录与同步信息不一致，原始文件已保留。');
      state=decoded;stored=data.state||'';conflicts=view.conflicts;
      initialized=true;
      status(enabled?'准备检查云盘':'未连接');
      return view.rows;
    }
    async function write(snapshot,token) {
      const view=S.view(snapshot), text=S.encode(snapshot);
      const raw=JSON.stringify({version:1,entries:view.rows});
      const id=await rpc('save',{revision,state:text,raw,restoreToken:token||''});
      if(!id) throw Error('本机没有确认写入。');
      state=snapshot; stored=text; revision=id; conflicts=view.conflicts;
      status();
      return view.rows;
    }
    function schedule() {
      if(!enabled||!initialized) return;
      if(polling){retry=true;return;}
      setTimeout(()=>poll(),0);
    }
    function newStatus() {
      lastCheck=new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
      status(peers?'已检查云盘':'等待另一台设备');
    }
    async function poll() {
      if(!enabled||!initialized||polling||ui.busy()) return;
      polling=true;status();
      try {
        const before=revision;
        const read=await rpc('pull');
        if(!enabled) return;
        if(ui.busy()||before!==revision){retry=true;return;}
        if(!read || read.enabled!==true || !Array.isArray(read.snapshots)) throw Error('请检查 iCloud 云盘中的 Scriptable 文件夹。');
        peers=read.peers||0;
        let merged=state;
        const observed=new Set();
        for (const str of read.snapshots) {
          if (typeof str!=='string'||str.length>33554432) throw Error('云盘副本大小异常。');
          if (str===stored||observed.has(str)) continue;
          observed.add(str);
          merged=S.merge(merged,JSON.parse(str));
        }
        const text=S.encode(merged);
        if(text!==stored) {
          if(ui.drafting() && text!==S.encode(state)) {
            status('等待本次填写完成','保存或取消正在编辑的记录后，自动合并云盘改动。');
            return;
          }
          syncing=true;
          ui.lock(true);
          try {
            const changed=text!==S.encode(state);
            const entries=await write(merged);
            if(changed) ui.update(entries);
          } finally {
            syncing=false;ui.lock(false);
          }
        }
        if(read.waiting) {status('正在等待云盘下载','本机数据已保存，下载完成后会自动重试。');return;}
        if(!read.own || pushed!==stored) {
          const toPush=stored;
          await rpc('push',{state:toPush});
          pushed=toPush;
        }
        newStatus();
      } catch(e) {
        if(enabled) status('稍后自动重试',e?.message||String(e));
      } finally {
        polling=false;status();
        if(retry){retry=false;setTimeout(()=>poll(),350);}
      }
    }
    async function save(rows) {
      const result=await write(S.apply(state,rows,device));
      schedule();return result;
    }
    async function restore(data) {
      if(!initialized) {device=data.device;enabled=data.enabled===true;}
      const rows=JSON.parse(data.raw).entries;
      const result=await write(S.apply(state,rows,device),data.restoreToken);
      initialized=true; schedule();return result;
    }
    async function resolve(id,alternate) {
      const result=await write(S.resolve(state,id,alternate,device));
      schedule();return result;
    }
    async function connect(value) {
      const ok=await rpc(value?'connect':'disconnect');
      if(!ok) return false;
      enabled=value; pushed='';peers=0;lastCheck='';
      status(value?'正在连接':'未连接');schedule();
      return true;
    }
    return {load:async()=>parse(await rpc('load')), save, restore, resolve, connect, poll, schedule,
            post:rpc, get conflicts(){return conflicts;}, get enabled(){return enabled;}};
  }
  globalThis.DayLink={create,phone,post};
})();
