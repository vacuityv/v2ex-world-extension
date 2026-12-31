// 决定什么时候上报，并把位置发给资料站。口令只存在本机，只放在发给资料站的请求头里。
const API = 'https://v2ex-world.vacuity.app/api/players';
const MIN_GAP = 60_000; // 资料站规定每个口令最快 1 分钟一次，读游戏位置也按这个下限
const MINUTES = [3, 5, 10];
const SITE_PAGE = 'https://v2ex-world.vacuity.app/#/live';
const GAME_PAGE = 'https://edge.v2ex.com/world/*';
const NICK = /^玩家[a-z0-9]{6}$/; // 临时昵称
const TOKEN = /^vw_[A-Za-z0-9_-]{43}$/;
const EMPTY = {
  token: '', enabled: false, minutes: 5,
  name: '', verified: false,
  username: '', code: '', // V2EX 用户名和验证码，只有用户登记或验证时才有
  lastOkAt: 0, lastX: null, lastZ: null, shown: true, note: '',
  error: '', errorAt: 0,
  lastTryAt: 0, nextAt: 0, holdUntil: 0,
};

// 网页脚本不需要看到口令，只让插件自己的页面读存储
const ready = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
const load = async () => { await ready; return { ...EMPTY, ...await chrome.storage.local.get(null) }; };
async function save(patch) {
  await chrome.storage.local.set(patch);
  if ('enabled' in patch) await badge(patch.enabled);
}
async function badge(on) {
  await chrome.action.setBadgeBackgroundColor({ color: '#1a7f4b' });
  await chrome.action.setBadgeText({ text: on ? '开' : '' });
}

// 读改写排队做，开着几个游戏标签页也只会有一个去读位置
let queue = Promise.resolve();
const locked = fn => (queue = queue.then(fn, fn));

async function call(method, path, token, body) {
  let r;
  try {
    r = await fetch(API + path, {
      method, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
  } catch { return { ok: false, status: 0, error: '连不上资料站，网络不通或超时' }; }
  let d = null;
  try { d = await r.json(); } catch { /* 不是 JSON，按出错处理 */ }
  if (r.ok && d?.ok) return { ok: true, status: r.status, data: d };
  const error = typeof d?.error === 'string' ? d.error.slice(0, 200) : '资料站没有正常返回';
  return { ok: false, status: r.status, error: `${error}（${r.status}）`, retryAfter: Number(r.headers.get('Retry-After')) || 0 };
}

const tick = () => locked(async () => {
  const s = await load(), now = Date.now();
  if (!s.enabled || !s.token || now < s.nextAt) return { read: false };
  await save({ lastTryAt: now, nextAt: now + s.minutes * 60_000 });
  return { read: true };
});

async function position(msg) {
  const s = await load();
  if (!s.enabled || !s.token) return; // 读位置的这一会儿里用户点了停止
  if (msg.error) return save({ error: String(msg.error), errorAt: Date.now() });
  if (!Number.isFinite(msg.x) || !Number.isFinite(msg.z)) return;
  const r = await call('POST', '/report', s.token, { x: msg.x, z: msg.z });
  await locked(async () => {
    const after = await load(), now = Date.now();
    if (after.token !== s.token) return; // 期间清除或换了口令，这次结果作废
    if (r.ok) {
      const d = r.data;
      return save({ lastOkAt: now, lastX: msg.x, lastZ: msg.z, name: String(d.name ?? ''), verified: d.verified === true,
        shown: d.shown !== false, note: typeof d.note === 'string' ? d.note : '' });
    }
    const patch = { error: r.error, errorAt: now };
    if (r.status === 401) patch.enabled = false; // 口令失效，继续发也没用
    if (r.status === 429) patch.holdUntil = patch.nextAt = now + Math.max(MIN_GAP, r.retryAfter * 1000);
    await save(patch);
  });
}

const forget = async () => {
  const { minutes, lastTryAt } = await load();
  await chrome.storage.local.clear();
  await save({ minutes, lastTryAt, enabled: false });
};

const sleep = ms => new Promise(r => setTimeout(r, ms));

// 请游戏页读一次用户名。只在用户点了按钮后调用
async function readUsername() {
  let last;
  for (const tab of await chrome.tabs.query({ url: GAME_PAGE })) {
    try { last = await chrome.tabs.sendMessage(tab.id, { type: 'username' }) ?? last; } catch { /* 装插件之前就开着的页面，里面没有脚本 */ }
    if (last?.username) break;
  }
  if (last?.username) await locked(() => save({ lastTryAt: Date.now() })); // 这次也算读过，上报要隔开 1 分钟
  return last ?? { error: '没有找到游戏页。请打开并登录游戏，已经开着的话刷新一次' };
}

// 资料站只收自己页面上的领取请求，所以在后台打开它的页面，从页面里领取，完成后关掉
async function claimOnSite(name) {
  const tab = await chrome.tabs.create({ url: SITE_PAGE, active: false });
  try {
    for (let i = 0; i < 75; i++) {
      try {
        const r = await chrome.tabs.sendMessage(tab.id, { type: 'claim', name });
        if (r) return r;
      } catch { /* 页面还没打开好 */ }
      await sleep(200);
    }
    return { error: '资料站页面打不开，请稍后再试' };
  } finally { await chrome.tabs.remove(tab.id).catch(() => {}); }
}

let claiming = false;

const commands = {
  // 只读名字给用户看，不登记
  identify: async () => {
    const r = await readUsername();
    if (r.error) return r;
    const n = crypto.getRandomValues(new Uint8Array(6));
    return { username: r.username, nick: '玩家' + [...n].map(b => (b % 36).toString(36)).join('') };
  },
  register: async ({ username, nick, start }) => {
    if (claiming) return { error: '正在登记，请稍等' };
    if (!NICK.test(nick) || (await load()).token) return { error: '已经登记过了，或者昵称不对' };
    claiming = true;
    try {
      const r = await claimOnSite(nick);
      if (r.error) return { error: r.error };
      if (!TOKEN.test(r.token)) return { error: '资料站返回的内容不对，没有登记成功' };
      await locked(async () => {
        await forget();
        await save({ token: r.token, name: String(r.name), username });
      });
      return start ? commands.start() : {};
    } finally { claiming = false; }
  },
  // 第一步拿验证码，第二步核对。用户名只在这里发给资料站
  verify: async ({ check }) => {
    const s = await load();
    if (!s.token) return { error: '还没有登记' };
    let { username } = s;
    if (!username) {
      const r = await readUsername();
      if (r.error) return r;
      username = r.username;
    }
    const r = await call('POST', '/verify', s.token, { username, check: check === true });
    if (!r.ok) return { error: r.error };
    return locked(async () => {
      if ((await load()).token !== s.token) return {};
      if (r.data.verified === true) await save({ username, name: String(r.data.name), verified: true, code: '' });
      else await save({ username, code: String(r.data.code ?? '') });
      return {};
    });
  },
  setToken: ({ token }) => locked(async () => {
    if (!TOKEN.test(token)) return { error: '口令不对，应该是 vw_ 开头的 46 个字符' };
    await forget();
    await save({ token });
    return {};
  }),
  start: () => locked(async () => {
    const s = await load();
    if (!s.token) return { error: '请先填口令' };
    await save({ enabled: true, nextAt: Math.max(Date.now(), s.lastTryAt + MIN_GAP, s.holdUntil) });
    return {};
  }),
  stop: () => locked(async () => { await save({ enabled: false }); return {}; }),
  setMinutes: ({ minutes }) => locked(async () => {
    if (!MINUTES.includes(minutes)) return { error: '间隔不对' };
    const s = await load();
    await save({ minutes, nextAt: Math.max(s.holdUntil, s.lastTryAt + minutes * 60_000) });
    return {};
  }),
  forget: () => locked(async () => { await forget(); return {}; }),
  // 资料站没有“只清位置”的接口，注销会把昵称、口令和位置一起删掉
  erase: async () => {
    const { token } = await load();
    if (!token) return { error: '还没有填口令' };
    await commands.stop();
    const r = await call('DELETE', '/me', token);
    if (!r.ok) {
      await save({ error: r.error, errorAt: Date.now() });
      return { error: `没有删除成功：${r.error}。上报已经停了` };
    }
    await commands.forget();
    return {};
  },
};

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  const fromPopup = sender.url?.startsWith(chrome.runtime.getURL(''));
  let run;
  if (fromPopup) run = Object.hasOwn(commands, msg?.type) && commands[msg.type];
  else run = { tick, position }[msg?.type];
  if (!run) return false;
  run(msg).then(r => respond(r ?? {}), () => respond({ error: '插件内部出错，请重试' }));
  return true;
});

const showBadge = async () => badge((await load()).enabled);
chrome.runtime.onStartup.addListener(showBadge);
chrome.runtime.onInstalled.addListener(showBadge);
