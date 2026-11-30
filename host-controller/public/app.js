const $ = id => document.getElementById(id);
const labels = { invite: '邀请', copy: '复制', start: '开始', dismiss: '关闭面板' };
let csrf = '', settings = {}, selectedPoint = 'invite', imageUrl = '', running = false, starting = false, localError = '';
async function api(path, body) {
  const response = await fetch('/api/' + path, { method: body === undefined ? 'GET' : 'POST', cache: 'no-store',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-Host-CSRF': csrf },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || '本地工具请求失败');
  return result;
}
async function run(task) {
  localError = ''; $('error').textContent = '';
  try { await task(); } catch (error) { localError = error.message; $('error').textContent = localError; }
}
function renderStatus(status) {
  running = status.running; starting = status.starting;
  $('connection').textContent = status.starting ? '正在启用' : !status.running ? '控制已停止' : !status.connected ? '与赛事服务器失去连接' : status.warmingSeconds ? `已连接 · 等待旧码 ${status.warmingSeconds} 秒` : '房主控制已连接';
  $('action').textContent = status.action;
  $('error').textContent = status.error || localError;
  $('account').textContent = status.user ? `已登录：${status.user.displayName}（账号只保留在本地进程内存）` : '凭据仅保留在本地进程内存，不写入文件。';
  $('start').disabled = status.running || status.starting || !status.user;
  for (const id of ['serial','gamePackage','save','screenshot','connect','server','username','password','devices','event']) $(id).disabled = status.running || status.starting;
  $('manualClose').disabled = status.running || status.starting;
  for (const button of document.querySelectorAll('[data-point]')) button.disabled = status.running || status.starting || (button.dataset.point === 'dismiss' && !$('manualClose').checked);
}
function renderPoints() {
  $('coordinates').replaceChildren();
  for (const [key, label] of Object.entries(labels)) {
    const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = label;
    const point = settings.points?.[key]; dd.textContent = key === 'dismiss' && !$('manualClose').checked ? '自动关闭，不额外点击' : point ? `${(point.x * 100).toFixed(2)}%, ${(point.y * 100).toFixed(2)}%` : '未标记';
    $('coordinates').append(dt, dd);
  }
  $('pointInfo').textContent = `当前标记：${labels[selectedPoint]}；截图 ${settings.width || '?'} × ${settings.height || '?'}`;
  $('marker').hidden = true;
}
async function loadDevices() {
  const { devices } = await api('devices');
  $('serial').replaceChildren(new Option(devices.length ? '请选择模拟器' : '没有在线模拟器', ''));
  for (const device of devices) $('serial').append(new Option(device.label, device.serial));
  if (settings.serial) $('serial').value = settings.serial;
}
async function loadEvents() {
  const { events } = await api('events');
  const chosen = $('event').value;
  $('event').replaceChildren(new Option(events.length ? '请选择赛事' : '该账号尚未创建赛事', ''));
  for (const event of events) $('event').append(new Option(`${event.name} · ${event.playerCount} 人`, event.id));
  if (events.some(event => event.id === chosen)) $('event').value = chosen;
}
$('loginForm').addEventListener('submit', event => { event.preventDefault(); void run(async () => {
  try { await api('login', { server: $('server').value.trim(), username: $('username').value.trim(), password: $('password').value }); }
  finally { $('password').value = ''; }
  renderStatus(await api('status')); await loadEvents();
}); });
$('logout').onclick = () => run(async () => { await api('logout', {}); $('event').replaceChildren(new Option('请先登录', '')); renderStatus(await api('status')); });
$('events').onclick = () => run(loadEvents);
$('devices').onclick = () => run(loadDevices);
$('connect').onclick = () => run(async () => { await api('connect', { port: Number($('port').value) }); await loadDevices(); });
$('serial').onchange = () => {
  if (settings.serial !== $('serial').value) { settings = { serial: $('serial').value, points: {} }; $('screen').hidden = true; $('emptyFrame').hidden = false; renderPoints(); }
};
for (const button of document.querySelectorAll('[data-point]')) button.onclick = () => {
  selectedPoint = button.dataset.point;
  for (const item of document.querySelectorAll('[data-point]')) item.classList.toggle('selected', item === button);
  renderPoints();
};
$('manualClose').onchange = () => {
  settings.closeMode = $('manualClose').checked ? 'tap' : 'auto';
  document.querySelector('[data-point="dismiss"]').disabled = !$('manualClose').checked;
  if (!$('manualClose').checked && selectedPoint === 'dismiss') document.querySelector('[data-point="invite"]').click();
  renderPoints();
};
$('screenshot').onclick = () => run(async () => {
  if (!$('serial').value) throw new Error('请先选择模拟器');
  const frame = await api('screenshot', { serial: $('serial').value, gamePackage: $('gamePackage').value.trim() });
  if (settings.width !== frame.width || settings.height !== frame.height || settings.displayId !== frame.displayId || settings.physicalDisplayId !== frame.physicalDisplayId) settings.points = {};
  Object.assign(settings, { serial: $('serial').value, width: frame.width, height: frame.height, displayId: frame.displayId, physicalDisplayId: frame.physicalDisplayId });
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  const bytes = Uint8Array.from(atob(frame.png), character => character.charCodeAt(0));
  imageUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  $('screen').src = imageUrl; $('screen').hidden = false; $('emptyFrame').hidden = true; renderPoints();
});
$('screen').onclick = event => {
  if (running || starting) return;
  const bounds = $('screen').getBoundingClientRect();
  const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
  const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
  settings.points ??= {}; settings.points[selectedPoint] = { x, y }; renderPoints();
  $('marker').style.left = `${x * 100}%`; $('marker').style.top = `${y * 100}%`; $('marker').hidden = false;
};
async function save() {
  Object.assign(settings, { serial: $('serial').value, gamePackage: $('gamePackage').value.trim(), closeMode: $('manualClose').checked ? 'tap' : 'auto' });
  await api('settings', settings);
}
$('save').onclick = () => run(async () => { await save(); $('pointInfo').textContent = '校准已保存；开始前请在模拟器手动关闭邀请面板，回到房间。'; });
$('start').onclick = () => run(async () => {
  if (!$('syncReady').checked) throw new Error('请先确认剪贴板同步和游戏状态');
  if (!$('event').value) throw new Error('请选择赛事');
  await save(); renderStatus(await api('start', { eventId: $('event').value }));
});
$('stop').onclick = () => run(async () => renderStatus(await api('stop', {})));
async function poll() {
  try { renderStatus(await api('status')); } catch { $('connection').textContent = '本地控制进程无法连接'; $('error').textContent = '请检查启动工具的终端。无法确认正在执行的动作时，请裁判核实游戏状态。'; }
  setTimeout(poll, document.hidden ? 5000 : 1500);
}
await run(async () => {
  const init = await api('bootstrap'); csrf = init.csrf; settings = init.settings;
  if (settings.gamePackage) $('gamePackage').value = settings.gamePackage;
  $('manualClose').checked = settings.closeMode === 'tap';
  if (init.status.server) $('server').value = init.status.server;
  renderPoints(); renderStatus(init.status); await loadDevices();
  if (init.status.user) await loadEvents();
});
void poll();
