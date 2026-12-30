'use strict';

const $ = id => document.getElementById(id);
const eventNames = { lobby: '报名中', active: '进行中', finished: '已结束' };
const matchNames = {
  lineups: '等待出场顺序', active: '正在比赛', awaiting_confirmation: '等待双方确认',
  disputed: '赛果有异议', complete: '已完成',
};
const choices = new Map();
let events = [];
let waiting = false;
let stale = false;
let confirming = null;
let token = '';

function stored(key) {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}

function notice(message, error = false) {
  $('notice').textContent = message;
  $('notice').classList.toggle('error', error);
  $('notice').hidden = !message;
}

function login() {
  token = '';
  events = [];
  choices.clear();
  $('board').hidden = true;
  $('time').textContent = '';
  $('login').hidden = false;
  notice('请在同一浏览器登录举办方账号，再回到此页刷新。');
}

function span(text, className = '') {
  const item = document.createElement('span');
  item.textContent = text;
  item.className = className;
  return item;
}

function pair(match) {
  const row = span('', 'pair');
  row.append(span(match.code, 'code'), span(match.teams[0]), span('VS', 'vs'), span(match.teams[1]));
  return row;
}

function room(key, { match, online }, idle, planned) {
  $(key + '-host').textContent = online ? '房主在线' : '房主离线';
  $(key + '-host').classList.toggle('online', online);
  $(key + '-match').replaceChildren(match ? pair(match) : span(idle));
  $(key + '-state').textContent = match ? (match.time ? match.time + ' · ' : '') + (matchNames[match.status] || '已分配')
    : planned ? '按预排表分配' : key === 'a' ? '按赛程自动安排' : '由举办方分配';
}

const defaultGuide = $('how').textContent;
function timetable(event) {
  $('timetable').hidden = !event.slots;
  $('how').textContent = event.slots
    ? '在原赛事锁定名单并生成签表后，系统按预排表分场。两边都结算后再排下一时段，无需手选 B 场。'
    : defaultGuide;
  if (!event.slots) return;
  $('slot-rows').replaceChildren(...event.slots.map(slot => {
    const tr = document.createElement('tr');
    for (const value of [slot.time, slot.A, slot.B]) {
      const td = tr.insertCell();
      td.textContent = value || '—';
      if (value && [event.a.match?.code, event.b.match?.code].includes(value)) td.className = 'current';
    }
    return tr;
  }));
}

function current() {
  return events.find(event => event.id === $('event').value);
}

function selected(event) {
  return event?.candidates.find(match => match.id === choices.get(event.id));
}

function controls() {
  const event = current();
  const match = selected(event);
  $('refresh').disabled = waiting;
  $('event').disabled = waiting;
  $('review').disabled = waiting || stale || !match || !!event.reason || !!event.b.match;
  $('withdraw').disabled = waiting || stale || !event?.b.canWithdraw;
  $('review').textContent = match ? '核对 ' + match.code + ' 分场信息' : '核对分场信息';
  for (const input of $('options').querySelectorAll('input')) {
    input.checked = match?.id === input.value;
    input.parentElement.classList.toggle('selected', input.checked);
  }
}

function render() {
  const event = current();
  if (!event) return;
  $('status').textContent = event.paused ? '全场暂停' : event.status === 'active'
    ? (event.b.match ? 'B 场已分配' : event.enabled ? 'B 场空闲' : '单场进行中') : eventNames[event.status];
  $('status').className = event.paused ? 'paused' : event.status;
  const idle = event.status === 'lobby' ? '尚未开赛' : event.status === 'finished' ? '赛事已结束' : '';
  room('a', event.a, idle || '等待下一场', event.slots);
  room('b', event.b, idle || (event.enabled ? '空闲' : '尚未启用'), event.slots);
  timetable(event);

  const candidates = !event.reason && !event.b.match ? event.candidates : [];
  if (!selected(event)) choices.delete(event.id);
  $('pick').textContent = event.slots ? '双场预排表' : event.b.match ? 'B 场已分配' : '为 B 场选择对阵';
  $('count').textContent = candidates.length ? candidates.length + ' 场可选' : '';
  $('reason').textContent = event.reason || (event.b.match ? '本场结束后可继续选择新对阵。'
    : candidates.length ? '选择一场，再核对并确认分配。' : '暂时没有可分配的场次。');
  $('review').hidden = !candidates.length;
  $('withdraw').hidden = !event.b.canWithdraw;
  if (event.b.canWithdraw) $('reason').textContent = '双方都还没提交出场顺序。如选错对阵，现在可撤回。';
  // Keep keyboard focus and the selected fixture across background refreshes.
  const list = $('options');
  const key = JSON.stringify([event.id, candidates]);
  if (list.dataset.key !== key) {
    list.dataset.key = key;
    list.replaceChildren(...candidates.map(match => {
      const label = document.createElement('label');
      label.className = 'choice';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'fixture';
      input.value = match.id;
      input.setAttribute('aria-label', match.code + ' ' + match.teams.join(' 对 '));
      label.append(pair(match), input);
      return label;
    }));
  }
  controls();
}

function update(values) {
  events = values;
  $('login').hidden = true;
  $('board').hidden = !events.length;
  $('time').textContent = new Date().toTimeString().slice(0, 8) + ' 更新';
  if (!events.length) {
    notice('当前账号没有可调度的团体赛。请先在启动器创建赛事，或切换至举办方账号。');
    return;
  }
  const select = $('event');
  const previous = select.value;
  const key = JSON.stringify(events.map(({ id, name, status }) => [id, name, status]));
  if (key !== select.dataset.key) {
    select.dataset.key = key;
    select.replaceChildren(...events.map(event => new Option(event.name + ' · ' + eventNames[event.status], event.id)));
    const preferred = [previous, stored('hys-event').replace(/-B$/, '')].map(id => events.find(event => event.id === id)).find(Boolean);
    select.value = (preferred || events.find(event => event.status === 'active') || events[0]).id;
  }
  render();
}

// POST always uses the version and fixture reviewed in the dialog, never a newer poll.
async function sync(selection = null, automatic = false) {
  if (waiting || confirming || (automatic && (stale || document.hidden))) return;
  const auth = stored('hys-token');
  if (!auth || (token && token !== auth && selection)) return login();
  if (auth !== token) choices.clear();
  token = auth;
  waiting = true;
  controls();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 10000);
  try {
    const url = selection ? '/api/events/' + encodeURIComponent(selection.id) + '/parallel' : '/api/parallel';
    const response = await fetch(url, {
      method: selection ? 'POST' : 'GET', signal: abort.signal, cache: 'no-store', redirect: 'error',
      headers: { Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json' },
      body: selection ? JSON.stringify({ version: selection.version, teamMatchId: selection.match.id,
        expectedAId: selection.expectedAId, operation: selection.operation }) : undefined,
    });
    if (response.status === 401 || auth !== stored('hys-token')) return login();
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.events)) {
      stale = true;
      const message = data.message || '暂时无法读取赛事。';
      notice(message.includes('刷新') ? message : message.replace(/。$/, '') + '。请刷新后再核对。', true);
      return;
    }
    stale = false;
    if (selection) {
      choices.delete(selection.id);
      notice(selection.match.code + (selection.operation === 'withdraw' ? ' 已撤回分配，回到待赛列表。'
        : ' 已分配到 B 场。请通知两场的裁判和房主从「我的赛事」进入对应场次。'));
    } else if (!automatic || !events.length) notice('');
    update(data.events);
  } catch {
    stale = true;
    notice(selection ? '未收到分配结果，请刷新核对 B 场，避免重复提交。' : '暂时无法读取赛事，请检查网络后刷新。', true);
  } finally {
    clearTimeout(timer);
    waiting = false;
    controls();
  }
}

function finishReview(approved) {
  const selection = confirming;
  confirming = null;
  if ($('confirm').open) $('confirm').close();
  if (approved && selection) sync(selection);
}

$('refresh').onclick = () => sync();
$('event').onchange = () => {
  if (!stale) notice('');
  render();
};
$('options').onchange = event => {
  choices.set(current().id, event.target.value);
  controls();
};
function review(withdraw) {
  const event = current();
  const match = withdraw ? event.b.match : selected(event);
  if (waiting || stale || !match || (withdraw ? !event.b.canWithdraw : event.reason || event.b.match)) return;
  confirming = { id: event.id, version: event.version, match, expectedAId: event.a.match?.id,
    operation: withdraw ? 'withdraw' : 'assign' };
  $('question').textContent = withdraw ? '撤回 B 场的分配？' : '确认分配到 B 场？';
  $('effect').textContent = withdraw ? '这场对阵将回到待赛列表。若已有队长提交顺序，系统将保留原分配。'
    : '确认后双方队长即可提交出场顺序，A 场照常进行。请核对赛事、场次和两支队伍。';
  $('submit').textContent = withdraw ? '确认撤回分配' : '确认分配到 B 场';
  $('summary').replaceChildren(span(event.name), pair(match));
  if ($('confirm').showModal) $('confirm').showModal();
  else finishReview(window.confirm([event.name, match.code, match.teams.join(' 对 '), $('effect').textContent, $('question').textContent].join('\n')));
}
$('review').onclick = () => review(false);
$('withdraw').onclick = () => review(true);
$('cancel').onclick = () => finishReview(false);
$('confirm').oncancel = () => { confirming = null; };
$('submit').onclick = () => finishReview(true);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(null, true); });
window.addEventListener('storage', event => {
  if (event.key === 'hys-token' || event.key === null) {
    finishReview(false);
    login();
    sync();
  }
});
setInterval(() => sync(null, true), 12000);
sync();
