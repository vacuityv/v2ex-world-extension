const $ = id => document.getElementById(id);
const time = t => {
  const d = new Date(t), clock = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  return d.toDateString() === new Date().toDateString() ? clock : `${d.getMonth() + 1}/${d.getDate()} ${clock}`;
};
let s = {};

// 每秒更新一次倒计时，只用已经读到的数据
function paintStatus() {
  const left = Math.max(0, s.nextAt - Date.now()) || 0;
  const failed = !!s.error && s.errorAt > (s.lastOkAt || 0); // 最近一次的结果是出错
  const clock = `${Math.floor(Math.ceil(left / 1000) / 60)}:${String(Math.ceil(left / 1000) % 60).padStart(2, '0')}`;
  let state, title, detail, dial;
  if (!s.enabled) [state, title, detail, dial] = failed ? ['error', '已停止', '停止前最后一次出错了', '停'] : ['off', '已停止', '现在不会读取和上报位置', '停'];
  else if (!left) [state, title, detail, dial] = [failed ? 'error' : 'wait', failed ? '上报出错' : '上报中', '等游戏页在前台显示时上报', '等待'];
  else [state, title, detail, dial] = [failed ? 'error' : 'live', failed ? '上报出错' : '上报中', failed ? '倒计时结束后会再试' : '离下次上报还有', clock];
  $('status').dataset.state = state;
  $('status').classList.toggle('stopped', !s.enabled);
  $('state').textContent = title;
  $('detail').textContent = detail;
  $('dial').textContent = dial;
  $('status').style.setProperty('--left', s.enabled ? Math.min(100, left / ((s.minutes ?? 5) * 600)) : 0);
}

async function render() {
  s = await chrome.storage.local.get(null);
  $('setup').hidden = !!s.token;
  $('panel').hidden = !s.token;
  document.body.classList.toggle('first', !s.token);
  $('name').textContent = s.name || '昵称在第一次上报后显示';
  $('x').textContent = s.lastOkAt ? s.lastX : '—';
  $('z').textContent = s.lastOkAt ? s.lastZ : '—';
  $('when').textContent = s.lastOkAt ? time(s.lastOkAt) : '还没有';
  $('note-box').hidden = !(s.lastOkAt && s.shown === false);
  $('note').textContent = s.note || '资料站没有说明原因';
  $('error-box').hidden = !s.error;
  const solved = s.lastOkAt > s.errorAt; // 出错之后又成功过，不用再标红
  $('error-box').classList.toggle('bad', !solved);
  $('error-title').textContent = solved ? '最近一次错误（之后已恢复）' : '最近一次错误';
  $('error-time').textContent = s.error ? time(s.errorAt) : '';
  $('error').textContent = s.error ?? '';
  $('toggle').textContent = s.enabled ? '停止上报' : '开始上报';
  $('toggle').classList.toggle('on', !!s.enabled);
  $('tip').textContent = s.enabled ? '你的位置现在是公开的。停止后约 12 分钟内消失。' : '开始后，任何人都能在地图上看到你的位置。';
  document.querySelector(`[name=minutes][value="${s.minutes ?? 5}"]`).checked = true;
  paintStatus();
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
  b.disabled = true; b.textContent = '正在登记…'; $('taken').hidden = true; $('intro').hidden = false;
  const r = await send('register');
  b.disabled = false; b.textContent = '开启位置上报';
  if (!r.taken) return;
  $('msg').textContent = '没有登记成功，名字已被占用（409）';
  $('who').textContent = r.username;
  $('taken').hidden = false; $('intro').hidden = true;
  $('paste').open = true;
};
$('token-form').onsubmit = async e => {
  e.preventDefault();
  if (!(await send('setToken', { token: $('token').value.trim() })).error) $('token').value = '';
};
$('toggle').onclick = () => send($('toggle').classList.contains('on') ? 'stop' : 'start');
$('minutes').onchange = e => send('setMinutes', { minutes: Number(e.target.value) });
$('copy').onclick = async () => {
  const { token } = await chrome.storage.local.get('token');
  try { await navigator.clipboard.writeText(token); good('口令已复制，请存到安全的地方'); } catch { good('复制失败，请再点一次'); }
};

// 这两个操作不能撤销，要点两次；移开焦点就取消
function dangerous(id, run) {
  const b = $(id), label = b.textContent;
  const reset = () => { delete b.dataset.sure; b.textContent = label; };
  b.onblur = reset;
  b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '不能撤销，再点一次确定'; return; }
    b.disabled = true;
    await run();
    b.disabled = false; reset();
  };
}
dangerous('erase', async () => { if (!(await send('erase')).error) good('已从资料站清除'); });
dangerous('forget', async () => { if (!(await send('forget')).error) good('已移除本机的口令'); });

chrome.storage.onChanged.addListener(render);
setInterval(paintStatus, 1000);
render();
