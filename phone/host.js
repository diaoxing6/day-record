// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: teal; icon-glyph: clock;

// 一日小记 · Scriptable。页面和统计逻辑已随脚本打包，离线也可录入。
const journalPage = __JOURNAL_HTML__;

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

  function stage(fm, tmp, destination, text) {
    fm.writeString(tmp, text);
    if (fm.readString(tmp) !== text) throw Error('写入不完整，请检查剩余空间。');
    // Scriptable 的 move 会替换已有目标。临时文件与目标文件保持在同一目录。
    fm.move(tmp, destination);
    if (fm.readString(destination) !== text) throw Error('无法确认保存结果，请重新打开一日小记。');
  }

  function readLocal() {
    if (!local.fileExists(dir)) local.createDirectory(dir, true);
    const present = [live, pending, previous].filter(file => local.fileExists(file));
    if (!present.length) {
      const blank = { raw: '{"version":1,"entries":[]}', state: '',
        revision: UUID.string(), device: UUID.string() };
      stage(local, pending, live, JSON.stringify(blank));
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
        stage(local, local.joinPath(dir, 'recover.tmp'), live, JSON.stringify(value));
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
    stage(local, local.joinPath(dir, 'previous.tmp'), previous, JSON.stringify(current));
    stage(local, pending, live, JSON.stringify(next));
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
    stage(fm, fm.joinPath(root, 'write-' + current.device + '.tmp'), path, current.state);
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

async function openJournal() {
  const route = phoneStorage();
  const view = new WebView();
  await view.loadHTML(journalPage);
  view.shouldAllowRequest = () => false;
  let closed = false;
  const dismissed = view.present(true).then(() => { closed = true; });
  async function listen() {
    while (!closed) {
      const packet = await view.evaluateJavaScript(
        'window.phoneTake(function(item){completion(JSON.stringify(item))});void 0;', true);
      if (closed) return;
      const req = typeof packet === 'string' ? JSON.parse(packet) : packet;
      let result = null, error = null;
      try { result = route(req); }
      catch (e) { error = String(e && e.message || e); }
      const reply = JSON.stringify([req.id, result, error])
        .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
      await view.evaluateJavaScript('window.phoneReceive.apply(window,' + reply + ');void 0;', false);
    }
  }
  // 关闭视图时可能还有一个等待消息的 completion，无须再等下一次操作。
  await Promise.race([dismissed, listen()]);
}

await openJournal();
Script.complete();
