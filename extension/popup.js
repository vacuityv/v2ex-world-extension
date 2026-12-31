const $ = id => document.getElementById(id);
const time = t => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function stateText(s) {
  if (!s.enabled) return '已停止';
  const wait = s.nextAt - Date.now();
  return wait > 0 ? `上报中，下次约 ${Math.ceil(wait / 60_000)} 分钟后` : '上报中，等游戏页在前台显示时上报';
}

let found = null; // 刚读到、还没确认登记的 { username, nick }

async function render() {
  const s = await chrome.storage.local.get(null);
  $('setup').hidden = !!s.token;
  $('panel').hidden = !s.token;
  $('step1').hidden = !!found;
  $('step2').hidden = !found;
  $('who').textContent = found?.username ?? '';
  $('nick').textContent = found?.nick ?? '';
  $('verify').hidden = !!s.verified;
  $('verify1').hidden = !!s.code;
  $('verify2').hidden = !s.code;
  $('code').value = s.code ?? '';
  $('vuser').textContent = s.username ?? '';
  $('name').textContent = s.name ? s.name + (s.verified ? '（已验证）' : '（未验证）') : '第一次上报成功后显示';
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
  return r?.error ? null : r ?? {};
}

// 要等一会儿的操作：期间按钮不能再点
async function wait(button, text, run) {
  const old = button.textContent, all = [...document.querySelectorAll('button')];
  all.forEach(b => { b.disabled = true; });
  button.textContent = text;
  try { return await run(); } finally { all.forEach(b => { b.disabled = false; }); button.textContent = old; }
}

$('identify').onclick = () => wait($('identify'), '正在读取用户名…', async () => { found = await send('identify'); await render(); });
$('cancel').onclick = () => { found = null; render(); };
const register = (id, start) => wait($(id), '正在登记…', async () => {
  const r = await send('register', { ...found, start });
  found = null; // 失败了就从头来，换一个临时昵称
  await render();
  if (r && !start) $('verify').open = true;
});
$('register-start').onclick = () => register('register-start', true);
$('register-only').onclick = () => register('register-only', false);
$('get-code').onclick = () => wait($('get-code'), '正在获取…', () => send('verify', { check: false }));
$('check').onclick = () => wait($('check'), '正在核对…', async () => {
  if (await send('verify', { check: true })) good('验证通过，昵称已换成你的 V2EX 用户名');
});
$('copy').onclick = async () => {
  $('code').select();
  try { await navigator.clipboard.writeText($('code').value); good('验证码已复制'); } catch { good('复制失败，请手动复制'); }
};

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
  if (await send('erase')) good('已从资料站清除');
  b.disabled = false; delete b.dataset.sure; b.textContent = '从资料站清除';
};

chrome.storage.onChanged.addListener(render);
setInterval(render, 10_000);
// 去 V2EX 设置页时弹窗会关掉，回来直接停在验证这一步
render().then(() => { if ($('code').value) $('verify').open = true; });
