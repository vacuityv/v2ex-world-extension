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
  $('name').textContent = s.name ? s.name + (s.verified ? '（已验证）' : '（未验证）') : '第一次上报成功后显示';
  $('state').textContent = stateText(s);
  $('last').textContent = !s.lastOkAt ? '还没有'
    : `${time(s.lastOkAt)}，坐标 ${s.lastX}, ${s.lastZ}` + (s.shown === false ? `。地图上没有显示：${s.note || '原因未知'}` : '');
  $('error').textContent = s.error ? `${time(s.errorAt)}，${s.error}` : '没有';
  $('toggle').textContent = s.enabled ? '停止上报' : '开始上报';
  $('toggle').classList.toggle('on', !!s.enabled);
  $('minutes').value = s.minutes ?? 5;
}

async function send(type, data) {
  $('msg').textContent = '';
  const r = await chrome.runtime.sendMessage({ type, ...data }).catch(() => ({ error: '插件没有响应，请重试' }));
  $('msg').textContent = r?.error ?? '';
  await render();
  return !r?.error;
}

$('token-form').onsubmit = async e => {
  e.preventDefault();
  if (await send('setToken', { token: $('token').value.trim() })) $('token').value = '';
};
$('toggle').onclick = () => send($('toggle').classList.contains('on') ? 'stop' : 'start');
$('minutes').onchange = () => send('setMinutes', { minutes: Number($('minutes').value) });
$('forget').onclick = () => send('forget');

// 清除不能恢复，要点两次
$('erase').onclick = async () => {
  const b = $('erase');
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '确定清除？再点一次'; return; }
  b.disabled = true;
  if (await send('erase')) $('msg').textContent = '已从资料站清除';
  b.disabled = false; delete b.dataset.sure; b.textContent = '从资料站清除';
};

chrome.storage.onChanged.addListener(render);
setInterval(render, 10_000);
render();
