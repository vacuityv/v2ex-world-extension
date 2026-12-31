const $ = id => document.getElementById(id);
const time = t => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function stateText(s) {
  if (!s.enabled) return '已停止';
  const wait = s.nextAt - Date.now();
  return wait > 0 ? `上报中，下次约 ${Math.ceil(wait / 60_000)} 分钟后` : '上报中，等游戏页在前台显示时上报';
}

async function render() {
  const s = await chrome.storage.local.get(null);
  $('setup').hidden = !!s.token;
  $('panel').hidden = !s.token;
  $('name').textContent = s.name || '第一次上报成功后显示';
  $('state').textContent = stateText(s);
  $('last').textContent = !s.lastOkAt ? '还没有'
    : `${time(s.lastOkAt)}，坐标 ${s.lastX}, ${s.lastZ}` + (s.shown === false ? `。地图上没有显示：${s.note || '原因未知'}` : '');
  $('error').textContent = s.error ? `${time(s.errorAt)}，${s.error}` : '没有';
  $('toggle').textContent = s.enabled ? '停止上报' : '开始上报';
  $('toggle').classList.toggle('on', !!s.enabled);
  $('minutes').value = s.minutes ?? 5;
}

const good = t => { $('msg').textContent = t; $('msg').className = 'good'; };

async function send(type, data) {
  $('msg').textContent = ''; $('msg').className = '';
  const r = await chrome.runtime.sendMessage({ type, ...data }).catch(() => ({ error: '插件没有响应，请重试' }));
  $('msg').textContent = r?.error ?? '';
  await render();
  return r ?? {};
}

$('register').onclick = async () => {
  const b = $('register');
  b.disabled = true; b.textContent = '正在登记…'; $('taken').hidden = true;
  const r = await send('register');
  b.disabled = false; b.textContent = '开启位置上报';
  if (!r.taken) return;
  $('msg').textContent = '没有登记成功，名字已被占用（409）';
  $('who').textContent = r.username;
  $('taken').hidden = false;
  $('paste').open = true;
};
$('token-form').onsubmit = async e => {
  e.preventDefault();
  if (!(await send('setToken', { token: $('token').value.trim() })).error) $('token').value = '';
};
$('toggle').onclick = () => send($('toggle').classList.contains('on') ? 'stop' : 'start');
$('minutes').onchange = () => send('setMinutes', { minutes: Number($('minutes').value) });
$('copy').onclick = async () => {
  const { token } = await chrome.storage.local.get('token');
  try { await navigator.clipboard.writeText(token); good('口令已复制，请存到安全的地方'); } catch { good('复制失败，请再点一次'); }
};
$('forget').onclick = () => send('forget');

// 清除不能恢复，要点两次
$('erase').onclick = async () => {
  const b = $('erase');
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '确定清除？再点一次'; return; }
  b.disabled = true;
  if (!(await send('erase')).error) good('已从资料站清除');
  b.disabled = false; delete b.dataset.sure; b.textContent = '从资料站清除';
};

chrome.storage.onChanged.addListener(render);
setInterval(render, 10_000);
render();
