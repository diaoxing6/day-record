// Run with Node.js. No network or iCloud access. The real host receives scripted WebView messages.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const Sync = require('../mac/sync.js');
const template = fs.readFileSync(path.join(__dirname, '../phone/host.js'), 'utf8');
assert.equal(template.split('__JOURNAL_HTML__').length, 2);
const code = template.replace('__JOURNAL_HTML__', '"<html>test</html>"');

function memoryDisk(base) {
  const data = new Map(), dirs = new Set([base]), missing = new Set(), downloads = [];
  return {
    data, missing, downloads,
    libraryDirectory: () => base,
    documentsDirectory: () => base,
    joinPath: path.posix.join,
    fileExists: file => data.has(file) || dirs.has(file),
    isDirectory: file => dirs.has(file),
    createDirectory: folder => dirs.add(folder),
    writeString(file, value) {
      assert(dirs.has(path.dirname(file)));
      data.set(file, value);
    },
    readString(file) {
      assert(!missing.has(file), 'Host tried to read a file not yet downloaded');
      return data.get(file);
    },
    listContents(folder) {
      return [...data.keys(), ...dirs].filter(file=>path.dirname(file)===folder).map(file=>path.basename(file));
    },
    copy(file, dest) {
      assert(data.has(file) && !data.has(dest));
      data.set(dest, data.get(file));
    },
    move(file, dest) {
      if (this.failMove === dest) throw Error('disk full');
      assert(data.has(file));
      data.set(dest, data.get(file));
      data.delete(file);
    },
    isFileDownloaded: file => data.has(file) && !missing.has(file),
    downloadFileFromiCloud(file) {downloads.push(file);return new Promise(()=>{});}
  };
}

function runHost(local, cloud) {
  let visible = false, done = false, dismiss, receiver, seq=0;
  const queue=[], waiting=new Map();
  const page = {
    phoneTake(send) {
      assert(!receiver);
      if (queue.length) send(queue.shift()); else receiver=send;
    },
    phoneReceive(id, result, error) {
      const callback=waiting.get(id);
      assert(callback);
      waiting.delete(id);
      if (error) callback.reject(Error(error));
      else callback.resolve(JSON.parse(JSON.stringify(result)));
    }
  };
  const browser=vm.createContext({window:page});
  class WebView {
    async loadHTML(html) {assert.equal(html,'<html>test</html>');}
    present(full) {
      assert.equal(full,true);
      assert.equal(this.shouldAllowRequest({url:'https://example.invalid'}),false);
      visible=true;
      return new Promise(resolve=>{dismiss=resolve;});
    }
    evaluateJavaScript(js,useCallback) {
      assert(visible);
      if (!useCallback) return Promise.resolve(vm.runInContext(js,browser));
      return new Promise(resolve=>{browser.completion=resolve;vm.runInContext(js,browser);});
    }
  }
  const api = {
    FileManager:{local:()=>local,iCloud:()=>{if(cloud.disabled)throw Error('offline');return cloud;}},
    UUID:{string:randomUUID},
    WebView,
    Script:{complete:()=>{done=true;}}
  };
  const finished=vm.runInNewContext('(async function(){\n'+code+'\n})()',api);
  function post(command, fields={}) {
    const msg={...fields,id:++seq,command};
    return new Promise((resolve,reject)=>{
      waiting.set(msg.id,{resolve,reject});
      if (receiver) {
        const send=receiver;receiver=null;send(msg);
      } else queue.push(msg);
    });
  }
  const close=async()=>{
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(waiting.size,0);
    assert(receiver, 'Expected pending listener');
    dismiss();
    await finished;
    assert(done);
  };
  return {post,close};
}

const live='/library/OneDayJournal/journal.json', previous='/library/OneDayJournal/previous.json';
const root='/documents/OneDaySync/';
const encode=state=>({state:Sync.encode(state),raw:JSON.stringify({version:1,entries:Sync.view(state).rows})});

async function main() {
  const cloud=memoryDisk('/documents'), phone=memoryDisk('/library');
  cloud.disabled=true;
  const app=runHost(phone,cloud);
  const initial=await app.post('load');
  assert(initial.enabled && initial.device && initial.revision);
  assert.deepEqual(JSON.parse(initial.raw),{version:1,entries:[]});
  assert.equal(initial.state,'');
  const sample=[[100,30,'阅读'],[360,20,'</script> "hello"']];
  const original=Sync.apply(Sync.empty(), sample, initial.device);
  const first=encode(original);
  const revision=await app.post('save',{...first,revision:initial.revision});
  assert.notEqual(initial.revision,revision);
  assert.equal(JSON.parse(phone.data.get(previous)).raw,initial.raw);
  await assert.rejects(app.post('save',{...first,revision:initial.revision}),/变化/);
  await assert.rejects(app.post('push',first),/iCloud/);
  await assert.rejects(app.post('pull'),/iCloud/);
  assert.equal(cloud.data.size,0);
  assert.equal(JSON.parse(phone.data.get(live)).state,first.state);
  await app.close();

  const reopened=runHost(phone,cloud);
  const loaded=await reopened.post('load');
  assert.deepEqual(loaded,{...initial,...first,revision});
  cloud.disabled=false;
  assert.deepEqual(await reopened.post('pull'),{snapshots:[],enabled:true,waiting:false,peers:0,own:false});
  await assert.rejects(reopened.post('push',{state:'different'}),/本机保存/);
  assert.equal(await reopened.post('push',first),true);
  const file=root+'device-'+loaded.device+'.json';
  assert.equal(cloud.data.get(file),first.state);
  const otherFile=root+'device-mac-1.json';
  const other=Sync.apply(Sync.empty(), [[0,40,'吃饭']], 'mac-1');
  cloud.data.set(otherFile,Sync.encode(other));
  cloud.data.set(root+'notes.json','non-journal');
  cloud.data.set(root+'device-mac-1.json.tmp','staging');
  cloud.data.set(root+'.device-other.json.icloud','');
  cloud.createDirectory(root+'device-not-a-file.json');
  cloud.missing.add(otherFile);
  const unavailable=await reopened.post('pull');
  assert.deepEqual(unavailable,{snapshots:[],waiting:true,peers:2,own:true,enabled:true});
  assert.deepEqual(cloud.downloads,[otherFile,root+'device-other.json']);
  await reopened.post('pull');
  assert.equal(cloud.downloads.length,2);
  cloud.data.delete(root+'.device-other.json.icloud');
  cloud.missing.delete(otherFile);
  const available=await reopened.post('pull');
  assert.deepEqual(available,{snapshots:[Sync.encode(other)],waiting:false,peers:1,own:true,enabled:true});
  const merged=Sync.merge(JSON.parse(loaded.state),JSON.parse(available.snapshots[0]));
  assert.deepEqual(Sync.view(merged).rows,[[0,40,'吃饭'],...sample]);
  const second=encode(merged);
  phone.failMove=live;
  await assert.rejects(reopened.post('save',{...second,revision}),/disk full/);
  assert.equal(JSON.parse(phone.data.get(live)).raw,first.raw);
  phone.failMove=null;
  const stale=runHost(phone,cloud);
  await stale.post('load');
  const newer=await reopened.post('save',{...second,revision});
  await assert.rejects(stale.post('save',{...first,revision}),/另一窗口/);
  await assert.rejects(stale.post('push',first),/另一窗口/);
  await stale.close();
  assert.equal((await reopened.post('pull')).snapshots.length,2);
  cloud.failMove=file;
  await assert.rejects(reopened.post('push',second),/disk full/);
  assert.equal(cloud.data.get(file),first.state);
  assert.equal(JSON.parse(phone.data.get(live)).revision,newer);
  cloud.failMove=null;
  await reopened.post('push',second);
  assert.equal(cloud.data.get(file),second.state);
  assert.equal(cloud.data.get(otherFile),Sync.encode(other));
  assert.equal(cloud.data.get(root+'notes.json'),'non-journal');
  await reopened.close();

  phone.data.set(live,'damaged');
  const repair=runHost(phone,cloud);
  const fromBackup=await repair.post('load');
  assert.equal(fromBackup.state,first.state);
  assert.notEqual(fromBackup.device,initial.device);
  assert([...phone.data].some(([name,raw])=>name.includes('damaged-')&&raw==='damaged'));
  const replay=await repair.post('pull');
  assert.deepEqual(replay.snapshots.map(s=>JSON.parse(s)).reduce(Sync.merge,JSON.parse(fromBackup.state)),merged);
  await repair.close();

  phone.data.set(live,'broken');
  phone.data.set(previous,'broken prev');
  const damaged=runHost(phone,cloud);
  await assert.rejects(damaged.post('load'),/无法读取/);
  assert.equal(phone.data.get(live),'broken');
  await assert.rejects(damaged.post('save',{...second,revision:newer}),/先打开/);
  await damaged.close();
  console.log('Scriptable host tests passed: read/write, relaunch, offline merge, cloud placeholders, failed writes, recovery and dismissal.');
}

const timeout=setTimeout(()=>{throw Error('Scriptable bridge stalled');},5000);
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>clearTimeout(timeout));
