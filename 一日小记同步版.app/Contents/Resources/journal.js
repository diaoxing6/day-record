
(() => {
  const root = document.getElementById('little-day');
  const el = key => root.querySelector('#ld-' + key);
  let now = new Date();
  const DAY = 1440;
  let today = Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()) / 86400000;
  const first = Date.UTC(1900,0,1) / 86400000;
  const last = Date.UTC(2099,11,31) / 86400000;
  const dayOf = m => Math.floor(m / DAY);
  const dayDate = d => new Date(d * 86400000);
  const iso = d => dayDate(d).toISOString().slice(0,10);
  const shortDate = d => (dayDate(d).getUTCMonth()+1) + '月' + dayDate(d).getUTCDate() + '日';
  const weekday = d => (dayDate(d).getUTCDay()+6)%7;
  const dayLabel = d => '周'+'一二三四五六日'[weekday(d)];
  const monthStart = (d,delta=0) => Date.UTC(dayDate(d).getUTCFullYear(),dayDate(d).getUTCMonth()+delta,1)/86400000;
  function bounds(d,p) {
    if(p==='month') return [monthStart(d),monthStart(d,1)];
    if(p==='week') return [d-weekday(d),d-weekday(d)+7];
    return [d,d+1];
  }
  function shift(d,p,n) {
    if(p==='month') return Math.min(monthStart(d,n)+dayDate(d).getUTCDate()-1,monthStart(d,n+1)-1);
    return d+(p==='week'?7:1)*n;
  }
  function periodLabel(d,p) {
    const date=dayDate(d), [a,b]=bounds(d,p);
    const year=date.getUTCFullYear()===now.getFullYear()?'':date.getUTCFullYear()+'年';
    if(p==='month') return date.getUTCFullYear()+'年'+(date.getUTCMonth()+1)+'月';
    if(p==='week') {
      const same=dayDate(a).getUTCFullYear()===dayDate(b-1).getUTCFullYear();
      if(!same) return iso(a).replaceAll('-','.')+' – '+iso(b-1).replaceAll('-','.');
      return year+shortDate(a)+' – '+shortDate(b-1);
    }
    const relative=d===today?'今天':d===today-1?'昨天':d===today+1?'明天':'';
    return (relative?relative+' · ':'')+year+shortDate(d)+'<span>'+dayLabel(d)+'</span>';
  }
  const two = a => String(a).padStart(2,'0');
  const clock = m => two(Math.floor(m / 60)) + ':' + two(m % 60);
  const clockAt = m => clock(m - dayOf(m)*DAY);
  function minutes(text) {
    const s=text.trim().replace('：',':');
    const match=/^(\d{1,2}):(\d{2})$/.exec(s)||/^(\d{1,2})(\d{2})$/.exec(s)||/^(\d{1,2})$/.exec(s);
    if(!match) return NaN;
    const h=Number(match[1]), m=Number(match[2]||0);
    return h<24&&m<60?h*60+m:NaN;
  }
  const duration = m => (m >= 60 ? Math.floor(m/60)+'小时' : '') + (m%60 || !m ? (m%60)+'分钟' : '');
  const asText = name => name.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const art = {
    sleep:'<path d="M20.3 14A8.7 8.7 0 0 1 10.2 3.6 8.7 8.7 0 1 0 20.3 14Z"/><path d="M17 3v5m-2.5-2.5h5"/>',
    phone:'<rect x="5.5" y="2.5" width="13" height="19" rx="2.6"/><path d="M10.5 18.5h3"/>',
    work:'<rect x="2.5" y="6.8" width="19" height="14" rx="2"/><path d="M8 6.5V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1.5M3 11q9 4 18 0m-9 1.5v2"/>',
    eat:'<path d="M3.5 3v5a3.5 3.5 0 1 0 7 0V3M7 3v18M19.5 21V3Q14 5 15 14h4.5"/>',
    sport:'<path d="m7.5 16.5 9-9M5.5 12.5l6 6M3 15l6 6M12.5 5.5l6 6M15 3l6 6M2 18l4 4M18 2l4 4"/>',
    read:'<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14"/>',
    custom:'<path d="M3 4h9l9 9-8 8-10-10Z"/><circle cx="7.8" cy="8.2" r="1.1"/>',
    gap:'<circle cx="12" cy="12" r="8.8" stroke-dasharray="2.3 3.3"/>',
    edit:'<path d="M14 5 19 10M4 20l1-5L16.5 3.5a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L9 19Z"/>',
    add:'<path d="M5 12h14M12 5v14"/>',
    list:'<path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1"/>',
    back:'<path d="m11 5-7 7 7 7M4 12h16"/>'
  };
  const icon = k => '<svg viewBox="0 0 24 24" aria-hidden="true">' + art[k] + '</svg>';
  const categories = new Map([['睡觉','sleep'], ['玩手机','phone'], ['工作','work'], ['吃饭','eat'], ['运动','sport'], ['学习','read']]);
  const category = n => categories.get(n) || 'custom';
  const color = n => {
    if (categories.has(n)) return 'var(--'+category(n)+')';
    return ['var(--custom)','var(--alt)','var(--read)','var(--sport)','var(--eat)'][Array.from(n).reduce((a,c)=>a+c.codePointAt(0),0)%5];
  };
  const badge = n => '<span class="ld-ico" style="--cat:'+(n?color(n):'var(--blank)')+'">'+icon(n?category(n):'gap')+'</span>';
  const style = {chart:'clock',count:true};
  let day=today, period='day', details=false;
  let edit=null, deleting=false, endTouched=false, picks=[], night=false;
  let rows=[], pending=true, ready=false, touched=false;
  const ordered = a => a.sort((x,y)=>x[0]-y[0]);
  const entries = () => rows;
  function parts(d) {
    const left=d*DAY, right=left+DAY, list=[];
    let position=0;
    let low=0, high=rows.length;
    while(low<high) {
      const mid=(low+high)>>>1;
      if(rows[mid][0]+rows[mid][1]<=left) low=mid+1; else high=mid;
    }
    for(let i=low;i<rows.length;i++) {
      const row=rows[i];
      if(row[0]>=right) break;
      const s=Math.max(0,row[0]-left), e=Math.min(DAY,row[0]+row[1]-left);
      if(s>position) list.push({s:position,e:s,row:null});
      list.push({s,e,row});
      position=e;
    }
    if(position<DAY) list.push({s:position,e:DAY,row:null});
    return list;
  }
  function totals(list) {
    const map=new Map();
    for (const {s,e,row} of list) {
      const n=row ? row[2] : '';
      const group=map.get(n)||{n,m:0,count:0};
      group.m+=e-s;
      group.count++;
      map.set(n,group);
    }
    const missing=map.get('')?.m||0;
    map.delete('');
    return {missing,groups:[...map.values()].sort((a,b)=>b.m-a.m)};
  }
  function aggregate(d,p) {
    const [a,b]=bounds(d,p), days=[], sums=new Map();
    let total=0, active=0;
    for(let t=a;t<b;t++) {
      const {missing,groups}=totals(parts(t));
      const amount=DAY-missing;
      days.push({t,amount,values:new Map(groups.map(({n,m})=>[n,m]))});
      if(!amount) continue;
      active++;
      total+=amount;
      for(const {n,m} of groups) sums.set(n,(sums.get(n)||0)+m);
    }
    const groups=[...sums].sort((x,y)=>y[1]-x[1]).map(([n,m])=>({n,m,avg:Math.round(m/active)}));
    return {days,total,active,groups};
  }
  const smaller = m => m<60?m+'分':Math.floor(m/60)+'时'+(m%60?m%60+'分':'');
  function report() {
    const weekly=period==='week', {days,total,active,groups}=aggregate(day,period);
    const [a,b]=bounds(day,period), current=today>=a&&today<b;
    const title=weekly?(current?'本周':'当周'):(current?'本月':'当月');
    el('heading').textContent=title+'汇总';
    el('basis').textContent=active?'日均按有记录的 '+active+' 天计算':'';
    el('recorded').innerHTML='累计记录 <b>'+duration(total)+'</b><span>共 '+active+' 天</span>';
    const stack=values=>'<span aria-hidden="true" class="ld-stack">'+groups.map(({n})=>{
      const value=values.get(n);
      return value?'<i style="width:'+value/DAY*100+'%;background:'+color(n)+'"></i>':'';
    }).join('')+'</span>';
    const rows=days.map(({t,amount,values})=>{
      const dt=dayDate(t), date=dt.getUTCDate(), dateLabel=(dt.getUTCMonth()+1)+'/'+date;
      const present=t===today, future=t>today&&!amount;
      const classes=(present?' ld-present':'')+(future?' ld-future':'')+(amount?'':' ld-none');
      const accessible=shortDate(t)+' '+dayLabel(t)+'，'+(amount?'已记录'+duration(amount):'未记录')+'，查看当天';
      const attrs=' data-day="'+t+'" aria-label="'+accessible+'"'+(present?' aria-current="date"':'')+(t<first||t>last?' disabled':'');
      if(weekly) {
        const name='<span class="ld-weekday">'+dayLabel(t)+'<small>'+(present?'今天':dateLabel)+'</small></span>';
        return '<button class="ld-day-row'+classes+'"'+attrs+'>'+name+stack(values)+'<span class="ld-total-day">'+(amount?smaller(amount):future?'—':'未记录')+'</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>';
      }
      const placement=t===a?' style="grid-column-start:'+(weekday(t)+1)+'"':'';
      const label='<span class="ld-date-number">'+date+(amount?'<small>'+smaller(amount)+'</small>':'')+'</span>';
      return '<button class="ld-cell'+classes+'"'+attrs+placement+'>'+label+stack(values)+'</button>';
    }).join('');
    el('days').className=weekly?'ld-week':'ld-calendar';
    el('days').innerHTML=(weekly?'':Array.from('一二三四五六日',s=>'<span>周'+s+'</span>').join(''))+rows;
    const headings='<div class="ld-result"><span>事项</span><span>累计时长</span><span>日均时长</span></div>';
    const show=m=>'<span class="ld-long">'+duration(m)+'</span><span class="ld-short">'+smaller(m)+'</span>';
    el('groups').innerHTML=!active?'<div class="ld-no">'+title+'暂无记录，点选日期即可补记</div>':headings+groups.map(({n,m,avg})=>
      '<div class="ld-result"><span>'+badge(n)+'<span>'+asText(n)+'</span></span><strong>'+show(m)+'</strong><span class="ld-average">'+(avg?show(avg):'不足1分钟')+'</span></div>'
    ).join('');
  }
  function message(id,value) {
    el(id).textContent=value;
    el(id).hidden=!value;
  }
  function dial(list) {
    const radius=97, unit=2*Math.PI*radius/DAY;
    const point=(i,r)=>[120+Math.sin(i/24*Math.PI*2)*r,120-Math.cos(i/24*Math.PI*2)*r];
    let view='<svg class="ld-face" viewBox="-12 -12 264 264" aria-hidden="true"><circle cx="120" cy="120" r="97" fill="none" stroke="var(--blank)" stroke-width="22"/>';
    for(const {s,e,row} of list) {
      if(!row) continue;
      const gap=Math.min(2.2,(e-s)*unit*.08);
      view+='<circle cx="120" cy="120" r="97" fill="none" stroke="'+color(row[2])+'" stroke-width="22" transform="rotate(-90 120 120)" stroke-dasharray="'+((e-s)*unit-gap)+' 1000" stroke-dashoffset="'+(-s*unit-gap/2)+'"/>';
    }
    for(let i=0;i<24;i++) {
      const major=i%6===0;
      const [x,y]=point(i,81),[a,b]=point(i,major?75:78);
      view+='<path d="M'+x+' '+y+'L'+a+' '+b+'" stroke="var(--muted)" stroke-opacity="'+(major?.8:.37)+'" stroke-linecap="round" stroke-width="1.3"/>';
      if(major) {
        const [tx,ty]=point(i,i%12?123:120);
        view+='<text x="'+tx+'" y="'+(ty+5)+'" text-anchor="middle" fill="var(--muted)" font-size="15" font-weight="500">'+two(i)+'</text>';
      }
    }
    return view+'</svg>';
  }
  function bar(list) {
    return '<div class="ld-bar">'+list.filter(p=>p.row).map(({s,e,row})=>'<span style="left:'+s/DAY*100+'%;width:'+(e-s)/DAY*100+'%;background:'+color(row[2])+'"></span>').join('')+'</div><div class="ld-axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>';
  }
  function summary(list) {
    const {groups,missing}=totals(list), all=DAY-missing;
    const line=({n,m,count})=>'<div class="ld-row'+(!n?' ld-emptyrow':'')+'">'+badge(n)+'<span class="ld-cat">'+asText(n||'未记录')+'</span>'+(n&&style.count&&count>1?'<span class="ld-count">'+count+' 次</span>':'')+'<span class="ld-sum">'+duration(m)+'</span></div>';
    el('dashboard').classList.toggle('ld-linear',style.chart==='linear');
    el('chart').innerHTML=style.chart==='linear'?bar(list):dial(list);
    el('total').innerHTML=all<60?'<em>'+all+'</em>分钟':'<em>'+Math.floor(all/60)+'</em>小时'+(all%60 ? '<em>'+all%60+'</em>分':'');
    const prefill=day>first && day<=today ? '<button class="sleep-quick" data-action="sleep">'+icon('sleep')+(day===today?'补记昨晚睡眠':'补记前一晚睡眠')+'</button>' : '';
    el('breakdown').innerHTML=groups.length?groups.map(line).join('')+(missing?line({n:'',m:missing}):''):
      '<div class="empty"><h3>'+(day===today?'今天':'这天')+'还没有记录</h3><p>在下方填入起止时间，选一件做过的事。<br>同一件事可以记多次，时长会自动相加。</p>'+prefill+'</div>';
  }
  function history(list) {
    el('history').innerHTML=list.map(({s,e,row},i)=>{
      const name=row?row[2]:'未记录';
      const range=clock(s)+' – '+clock(e);
      const cross=row && (row[0]<day*DAY || (row[0]+row[1])>(day+1)*DAY);
      return '<div class="ld-item'+(row?'':' ld-gap')+'"><span class="ld-range">'+range+'</span><span class="ld-cat">'+badge(row?name:'')+'<span>'+asText(name)+(cross?' <small>跨天</small>':'')+'</span></span><span class="ld-sum">'+duration(e-s)+'</span><button data-row="'+i+'" aria-label="'+(row?'修改':'补记')+range+'">'+icon(row?'edit':'add')+'</button></div>';
    }).join('');
  }
  function showDay() {
    const daily=period==='day', [a,b]=bounds(day,period), current=today>=a&&today<b;
    const unit=daily?'天':period==='week'?'周':'月';
    el('day').innerHTML=periodLabel(day,period);
    el('date').setAttribute('aria-label','选择日期，'+el('day').textContent);
    const previous=root.querySelector('[data-action=prev]'), next=root.querySelector('[data-action=next]');
    previous.disabled=a<=first;next.disabled=b>last;
    previous.setAttribute('aria-label',daily?'前一天':period==='week'?'上一周':'上个月');
    next.setAttribute('aria-label',daily?'后一天':period==='week'?'下一周':'下个月');
    el('now').hidden=current;
    el('now').textContent=daily?'回到今天':'回到本'+unit;
    for(const btn of root.querySelectorAll('[data-period]')) btn.setAttribute('aria-pressed',String(btn.dataset.period===period));
    el('editor').hidden=!daily;
    el('report').hidden=daily;
    el('period-view').hidden=daily;
    el('dashboard').hidden=!daily||details;
    el('history').hidden=!daily||!details;
    el('view').classList.toggle('ld-new',!daily);
    if(!daily) {
      el('view').innerHTML=icon('add')+(current?'记今天':'记一笔');
      report();
      return;
    }
    const list=parts(day), count=list.filter(p=>p.row).length;
    el('view').hidden=false;
    el('view').innerHTML=details?icon('back')+'返回汇总':icon('list')+'记录明细 · '+count+' 条';
    if(details) history(list);else summary(list);
  }
  function markPick() {
    const text=el('activity').value.trim();
    for(const btn of el('picks').children) btn.setAttribute('aria-pressed',String(picks[Number(btn.dataset.pick)]===text));
  }
  function chips() {
    const custom=[...new Set(entries().map(row=>row[2]).reverse().filter(n=>!categories.has(n)))];
    picks=[...categories.keys(),...custom.slice(0,3)];
    el('picks').innerHTML=picks.map((n,i)=>'<button data-pick="'+i+'" style="--cat:'+color(n)+'">'+icon(category(n))+'<span>'+asText(n)+'</span></button>').join('');
    markPick();
  }
  function clearNotice() {
    message('error','');message('note','');el('tip').hidden=false;
    el('discard').hidden=!touched||!!edit||night;
    deleting=false;el('delete').textContent='删除这条记录';
  }
  function readForm() {
    const s=minutes(el('start').value),e=el('end').value==='24:00'?0:minutes(el('end').value);
    return {s,e,len:(e-s+DAY)%DAY,name:el('activity').value.trim(),base:edit?dayOf(edit[0]):day-(night?1:0)};
  }
  function showLength() {
    const {s,e,len,base}=readForm();
    el('next').hidden=!(e<s);
    el('duration').textContent=Number.isFinite(len)&&len?(e<s?shortDate(base)+' → '+shortDate(base+1)+' · ':'')+'共 '+duration(len):'';
  }
  function setup(override=null) {
    clearNotice();edit=override?.row||null;endTouched=!!override;
    touched=false;night=false;el('night').hidden=true;
    showHint();
    el('tip').hidden=false;
    el('discard').hidden=true;
    const gap=override || parts(day).filter(p=>!p.row).at(-1);
    const start=edit?edit[0]:day*DAY+(gap?.s||0);
    const len=edit?edit[1]:override&&gap.e-gap.s<DAY?gap.e-gap.s:Math.min(30,gap?gap.e-gap.s:30);
    el('start').value=clockAt(start);
    el('end').value=clockAt(start+len);
    el('activity').value=edit?edit[2]:'';
    el('entry-head').textContent=edit?'修改记录 · '+shortDate(dayOf(start)):override?'补记时段':'记一笔';
    el('save').innerHTML=edit?'保存修改':icon('add')+'添加记录';
    el('edit').hidden=!edit;
    chips();showLength();
  }
  let monthCursor=today, statusTimer, currentConflict=null, lastConflict='';
  const {post,phone}=DayLink;
  const describeError=e=>e?.message||String(e);
  function announce(msg,failed=false) {
    clearTimeout(statusTimer);
    message('status',msg);
    el('status').classList.toggle('failed',failed);
    if(msg && !failed) statusTimer=setTimeout(()=>message('status',''),4600);
  }
  function localLabel() {
    el('local').textContent=rows.length?'本机已保存 '+rows.length+' 条记录':'本机记录为空';
  }
  function setBusy(busy) {
    pending=busy;
    root.classList.toggle('saving',busy);
    el('save').disabled=busy;
  }
  function changeRows(next) {
    const changed=JSON.stringify(rows)!==JSON.stringify(next);
    rows=next;
    localLabel();showDay();
    if(changed||!touched) setup();
  }
  function renderCloud(info) {
    const {enabled,conflicts,label,reason,lastCheck,peers,polling}=info;
    const showTrouble=!!reason||!!conflicts.length;
    el('cloud-label').textContent=conflicts.length?'处理冲突':enabled?(reason?'同步提示':phone?'同步':'云同步'):'连接手机';
    el('cloud').dataset.alert=String(showTrouble);
    el('cloud-note').textContent=!enabled?'仅保存在本机':reason?'同步待检查':lastCheck&&peers?'云盘检查于 '+lastCheck:label;
    el('welcome').hidden=enabled;
    el('linked').hidden=!enabled;
    el('connect').hidden=enabled;
    el('refresh').hidden=!enabled;
    el('pause').hidden=phone||!enabled;
    el('refresh').disabled=polling;
    el('pause').disabled=polling;
    el('cloud-state').textContent=polling?'正在检查…':label;
    el('checked').textContent=enabled && lastCheck?'上次检查 '+lastCheck:'';
    if(phone) el('instructions').textContent=peers
      ? '已找到另一台设备的云盘记录。离线修改会先保存在手机上，回到此页面时会自动检查云盘。'
      : '请打开 Mac 上的「一日小记同步版」。如果右上角显示「连接手机」，请点它选择 Scriptable 文件夹。';
    message('cloud-error',reason);
    el('fix').hidden=!conflicts.length;
    el('choices').hidden=!conflicts.length;
    el('fix').textContent='有 '+conflicts.length+' 条记录需要确认 · 查看并选择';
    el('choice-count').textContent='待确认记录（'+conflicts.length+'）';
    currentConflict=conflicts[0];
    const rendered=JSON.stringify(currentConflict);
    if(rendered!==lastConflict) {
      lastConflict=rendered;
      const line=([s,m,n])=>'<div>'+asText(n)+' · '+duration(m)+'<small>'+iso(dayOf(s))+' '+clockAt(s)+' – '+(dayOf(s+m)!==dayOf(s)?'次日 ':'')+clockAt(s+m)+'</small></div>';
      el('compare').innerHTML=currentConflict?'<div class="version"><b>当前</b>'+(currentConflict.against.length?currentConflict.against.map(line).join(''):'已删除')+'</div><div class="version"><b>另一份</b>'+line(currentConflict.row)+'</div>':'';
    }
  }
  const link=DayLink.create(post,{
    lock:setBusy, busy:()=>pending||!ready,
    drafting:()=>!!edit||touched||deleting||!!(el('syncbox').open&&currentConflict),
    update:changeRows,status:renderCloud
  });
  async function cloudAction(key) {
    const dlg=el('syncbox');
    if(key==='cloud') {
      if(!dlg.open) dlg.showModal();
      if(!currentConflict) link.schedule();
      return;
    }
    if(key==='close-cloud') {dlg.close();return;}
    if(key==='check-cloud') return link.poll();
    if(pending)return;
    setBusy(true);
    try {
      if(key==='connect'||key==='disconnect') {
        if(await link.connect(key==='connect')&&key==='disconnect') announce('已暂停本机同步，云盘和本机记录均已保留。');
      } else if(currentConflict) {
        if(touched||edit) {message('cloud-error','请先关闭此窗口，保存或取消正在填写的内容。');return;}
        const selected=key==='replace';
        changeRows(await link.resolve(currentConflict.id,selected));
        if(!currentConflict) {dlg.close();announce('已处理全部冲突。');}
      }
    } catch(err){message('cloud-error',describeError(err));}
    finally {setBusy(false);}
  }
  function loadRows(entries) {
    ready=true;
    root.classList.remove('loading','unavailable');
    el('failed').hidden=true;
    details=false;touched=false;
    changeRows(entries);
  }
  async function start() {
    setBusy(true);
    try {loadRows(await link.load());}
    catch(err) {
      ready=false;root.classList.remove('loading');root.classList.add('unavailable');
      el('failed').hidden=false;el('local').textContent='读取失败';
      el('issue').textContent=describeError(err);
    } finally {setBusy(false);}
    link.schedule();
  }
  async function commit(next) {
    setBusy(true);el('local').textContent='正在保存…';
    try { rows=await link.save(next);localLabel();return true; }
    catch(err) {
      el('local').textContent='本次保存失败';
      el('tip').hidden=true;
      message('error','未能写入本机。'+describeError(err));return false;
    } finally {setBusy(false);}
  }
  function warn(msg) {
    el('tip').hidden=true;
    message('error',msg);
  }
  async function save() {
    if(pending||!ready||period!=='day') return;
    clearNotice();
    const {s,e,len,name,base}=readForm();
    if(!Number.isFinite(len)) return warn('时间格式有误，请用 24 小时制填写，例如 08:30 或 0830。');
    if(!len) return warn('开始和结束时间相同，请检查时间。');
    if(night && e>=s) return warn('补记前一晚睡眠时，结束时间应在次日。当天的记录请取消补记后再填。');
    if(!name) {el('activity').focus();return warn('请选择常用事项，或填入你做的事。');}
    const a=base*DAY+s,b=a+len;
    if(dayOf(b-1)>last||base<first) return warn('日期超出了可记录范围。');
    const conflict=entries().find(r=>r!==edit && a<r[0]+r[1] && b>r[0]);
    if(conflict) {
      const [t,m,n]=conflict;
      const when=shortDate(dayOf(t))+' '+clockAt(t)+'–'+(dayOf(t+m)>dayOf(t)?'次日 ':'')+clockAt(t+m);
      return warn('与「'+n+'」重叠（'+when+'）。请调整时间，或在记录明细中修改原记录。');
    }
    const wasEdit=!!edit;
    if(!await commit(ordered([...entries().filter(r=>r!==edit),[a,len,name]]))) return;
    if(dayOf(a)!==day && dayOf(b-1)!==day) day=dayOf(a);
    details=false;showDay();setup();
    const split=e<s&&e>0?' · '+shortDate(base)+' 计入 '+duration(DAY-s)+'，'+shortDate(base+1)+' 计入 '+duration(e):'';
    el('tip').hidden=true;
    message('note',(wasEdit?'已修改':'已添加')+'「'+name+'」'+duration(len)+split);
  }
  function openDay(chosen,force=false) {
    const changed=chosen!==day;
    period='day';day=chosen;details=false;showDay();
    if(changed||force) setup();
    window.scrollTo(0,0);
  }
  async function dataAction(name) {
    setBusy(true);
    try {
      if(name==='restore'&&link.conflicts.length) throw Error('请先处理同步冲突，再恢复备份。');
      const result=await post(name);
      if(!result) return;
      if(name==='restore') {
        loadRows(await link.restore(result));
        announce('已恢复 '+rows.length+' 条记录。');
      } else if(name==='backup') announce('完整备份已导出。');
      else if(name==='csv') announce('已导出 '+rows.length+' 条记录。');
    } catch(err) {announce(describeError(err),true);}
    finally {setBusy(false);}
  }
  function togglePop(id,open) {
    el(id).hidden=!open;
    const trigger=id==='files'?root.querySelector('[data-action=files]'):el('date');
    trigger.setAttribute('aria-expanded',String(open));
  }
  function calendar() {
    const left=monthStart(monthCursor),right=monthStart(monthCursor,1);
    let content='<div class="picker-nav"><button data-cal="-1" aria-label="上个月" '+(left<=first?'disabled':'')+'>‹</button><b>'+periodLabel(left,'month')+'</b><button data-cal="1" aria-label="下个月" '+(right>last?'disabled':'')+'>›</button></div>';
    content+='<div class="picker-grid">'+Array.from('一二三四五六日',s=>'<small>'+s+'</small>').join('');
    for(let t=left;t<right;t++) {
      const date=dayDate(t).getUTCDate();
      content+='<button data-date="'+t+'" style="'+(t===left?'grid-column-start:'+(weekday(t)+1):'')+'" aria-label="'+shortDate(t)+'" aria-pressed="'+(t===day)+'" class="'+(t===today?'current':'')+'">'+date+'</button>';
    }
    el('picker').innerHTML=content+'</div><button class="back-today" data-action="today">今天</button>';
  }
  function refreshDate() {
    now=new Date();
    const current=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000;
    if(current===today||pending||!ready) return;
    const follow=day===today && !edit && !touched;
    today=current;
    if(follow){day=today;setup();}
    showDay();togglePop('picker',false);
  }
  function openPeriod(p) {
    if(period===p) return;
    period=p;details=false;
    showDay();window.scrollTo(0,0);
  }
  function focusTime() {
    el('start').focus();
    if(!phone) el('start').select();
    el('editor').scrollIntoView({block:'nearest'});
  }
  async function act(action) {
    if(pending) return;
    if(action==='retry') return start();
    if(['backup','restore','csv','folder'].includes(action)) return dataAction(action);
    if(!ready) return;
    if(['cloud','connect','disconnect','keep','replace','close-cloud','check-cloud'].includes(action)) return cloudAction(action);
    if(action==='refresh') {refreshDate();link.schedule();return;}
    if(action==='files') {togglePop('files',el('files').hidden);return;}
    if(action==='calendar') {
      monthCursor=day;calendar();togglePop('picker',el('picker').hidden);return;
    }
    if(['day','week','month'].includes(action)) return openPeriod(action);
    if(action==='sleep') {
      setup();night=true;endTouched=true;touched=true;
      el('start').value='23:30';el('end').value='07:30';
      el('activity').value='睡觉';el('entry-head').textContent='补记睡眠';
      el('night').hidden=false;el('tip').textContent='已填入示例时间，确认或修改后再添加。';
      markPick();showLength();focusTime();return;
    }
    if(action==='undo-night') {setup();return;}
    if(action==='new'||(action==='view'&&period!=='day')) {
      const [a,b]=bounds(day,period);
      openDay(today>=a&&today<b?today:day,!!edit);
      focusTime();return;
    }
    if(action==='view') {details=!details;showDay();return;}
    if(action==='save') return save();
    if(action==='delete'&&edit) {
      if(!deleting) {deleting=true;el('delete').textContent='确认删除整条记录';return;}
      if(!await commit(entries().filter(r=>r!==edit))) return;
      details=false;showDay();setup();el('tip').hidden=true;message('note','已删除这条记录。');return;
    }
    if(action==='discard') {setup();link.schedule();return;}
    if(action==='cancel') {details=true;showDay();setup();return;}
    if(action==='prev'||action==='next') day=Math.max(first,Math.min(last,shift(day,period,action==='prev'?-1:1)));
    if(action==='today') day=today;
    details=false;showDay();setup();window.scrollTo(0,0);
  }
  root.addEventListener('click',event=>{
    const btn=event.target.closest('button');
    if(!event.target.closest('.tools')||btn?.dataset.action!=='files') togglePop('files',false);
    if(!event.target.closest('.date-menu')||btn?.dataset.date||btn?.dataset.action==='today') togglePop('picker',false);
    if(!btn||btn.disabled||pending) return;
    if(btn.dataset.cal) {
      monthCursor=monthStart(monthCursor,Number(btn.dataset.cal));calendar();
    } else if(btn.dataset.date) {
      const chosen=Number(btn.dataset.date);
      if(chosen!==day) {day=chosen;act('date');}
    } else if(btn.dataset.period) {
      openPeriod(btn.dataset.period);
    } else if(btn.dataset.day!=null) {
      openDay(Number(btn.dataset.day));
    } else if(btn.dataset.pick!=null) {
      touched=true;el('activity').value=picks[Number(btn.dataset.pick)];clearNotice();markPick();
    } else if(btn.dataset.row!=null) {
      const part=parts(day)[Number(btn.dataset.row)];
      details=false;showDay();setup(part);
      if(part.row) focusTime(); else el('activity').focus();
    } else act(btn.dataset.action);
  });
  function showHint() {
    el('tip').textContent=night?'按前一晚入睡、当天起床记录。':'结束时间早于开始时间时，自动算到次日。';
  }
  for(const id of ['start','end']) {
    const field=el(id);
    if(!phone) {
    let selectOnRelease=false;
    field.addEventListener('mousedown',()=>{selectOnRelease=document.activeElement!==field;});
    field.addEventListener('mouseup',ev=>{if(selectOnRelease){ev.preventDefault();field.select();}selectOnRelease=false;});
    field.addEventListener('focus',()=>field.select());
    }
    field.addEventListener('input',()=>{
      touched=true;clearNotice();showHint();
      if(id==='end') endTouched=true;
      const start=minutes(el('start').value);
      if(!endTouched&&Number.isFinite(start)) el('end').value=clockAt(start+30);
      showLength();
    });
    field.addEventListener('blur',()=>{
      if(id==='end' && ['2400','24:00','24：00'].includes(field.value)) field.value='00:00';
      const n=minutes(field.value);
      if(Number.isFinite(n)) field.value=clock(n);
      showLength();
    });
  }
  el('activity').addEventListener('input',()=>{touched=true;clearNotice();showHint();markPick();});
  root.addEventListener('keydown',ev=>{
    if(ev.isComposing||el('syncbox').open) return;
    if(ev.key==='Escape') {
      if(!el('files').hidden||!el('picker').hidden){togglePop('files',false);togglePop('picker',false);}
      else if(period==='day'&&edit) act('cancel');
      else if(period==='day'&&night) setup();
    }
    if(ev.key==='Enter'&&ev.target.tagName==='INPUT') {
      ev.preventDefault();
      if(ev.target===el('start')) el('end').focus();
      else if(ev.target===el('end')) el('activity').focus();
      else save();
    }
  });
  window.journalAction=act;
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshDate();link.schedule();}});
  window.addEventListener('online',()=>link.schedule());
  window.addEventListener('pageshow',()=>link.schedule());
  el('syncbox').addEventListener('close',()=>link.schedule());
  setInterval(()=>{if(!document.hidden) link.poll();},15000);
  if(phone) {
    for(const id of ['start','end']) {
      const field=el(id);
      field.removeAttribute('maxlength');field.removeAttribute('inputmode');
      field.type='time';field.step=60;
    }
    for(const button of el('failed').querySelectorAll('[data-action=restore],[data-action=folder]')) button.hidden=true;
  }
  setInterval(refreshDate,30000);
  start();
})();
