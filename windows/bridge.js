// Only this executable's loopback server accepts this session. Keep the key out of URLs sent over HTTP.
(() => {
  'use strict';
  const key = location.hash.slice(1);
  async function request(message) {
    let response, reply;
    try {
      response = await fetch('./api', {
        method: 'POST', mode: 'same-origin', referrerPolicy: 'same-origin', credentials: 'omit', cache: 'no-store',
        redirect: 'error', keepalive: message.command === 'bye',
        headers: {'Content-Type': 'application/json', 'X-Journal': key},
        body: JSON.stringify(message)
      });
      reply = await response.json();
    } catch {
      throw Error('无法连接本机程序。请重新打开「一日小记同步版.exe」。');
    }
    if (!response.ok || !reply || reply.error) throw Error(reply?.error || '本机操作失败，请重新打开一日小记。');
    return reply.result;
  }

  function validate(raw) {
    let journal;
    try { journal = JSON.parse(raw); } catch {}
    if (journal?.version !== 1 || !Array.isArray(journal.entries)) {
      throw Error('请使用一日小记导出的完整 JSON 备份。');
    }
    DaySync.apply(DaySync.empty(), journal.entries, 'check');
    return journal.entries;
  }

  function csv(rows) {
    // Stored times are civil minutes. Converting to local time would shift entries.
    const stamp = t => new Date(t * 60000).toISOString().slice(0, 16).replace('T', ' ');
    const output = ['\uFEFF开始时间,结束时间,事项,时长（分钟）'];
    for (const [start, length, name] of rows) {
      const safe = /^[\s\u200b]*[=+@＝＋－＠-]/u.test(name) ? "'" + name : name;
      output.push([stamp(start), stamp(start + length), '"' + safe.replace(/"/g, '""') + '"', length].join(','));
    }
    return output.join('\r\n') + '\r\n';
  }

  async function download(table) {
    const raw = await request({command: 'export'});
    const rows = validate(raw);
    const file = new Blob([table ? csv(rows) : raw], {
      type: table ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8'
    });
    const link = document.createElement('a');
    const now = new Date();
    const stamp = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
      .toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '');
    link.download = table ? '时间明细-' + stamp + '.csv' : '一日小记备份-' + stamp + '.json';
    link.href = URL.createObjectURL(file);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    return true;
  }

  function pickBackup() {
    return new Promise(resolve => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.hidden = true;
      const finish = () => {
        resolve(input.files?.[0] || null);
        input.remove();
        window.removeEventListener('focus', onFocus);
      };
      const onFocus = () => setTimeout(finish, 500);
      input.onchange = input.oncancel = finish;
      if (!('oncancel' in HTMLInputElement.prototype)) window.addEventListener('focus', onFocus, {once:true});
      document.body.append(input);
      input.click();
    });
  }

  async function restore() {
    const file = await pickBackup();
    if (!file) return false;
    if (file.size >= 32 * 1024 * 1024) throw Error('备份过大，请选择小于 32 MB 的文件。');
    let raw;
    try { raw = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer()); }
    catch { throw Error('无法读取该备份，请选择有效的 UTF-8 文件。'); }
    const rows = validate(raw);
    if (!confirm('恢复备份中的 ' + rows.length + ' 条记录？\n这会替换本机现有记录，并在下次同步时更新云盘和其他设备。')) return false;
    return request({command: 'prepare', raw: JSON.stringify({version: 1, entries: rows})});
  }

  async function postMessage(message) {
    switch (message.command) {
      case 'backup': return download(false);
      case 'csv': return download(true);
      case 'restore': return restore();
      default: return request(message);
    }
  }
  window.webkit ??= {};
  window.webkit.messageHandlers ??= {};
  window.webkit.messageHandlers.diary = {postMessage};
  const signal = command => request({command}).catch(() => {});
  let timer;
  window.addEventListener('pageshow', () => {
    signal('ping');
    clearInterval(timer);
    timer = setInterval(() => signal('ping'), 15000);
  });
  window.addEventListener('pagehide', () => {
    clearInterval(timer);
    signal('bye');
  });
})();
