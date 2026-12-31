// 只在游戏页运行。平时不发网络请求，每 20 秒问一次后台“现在要读位置吗”（插件内部消息）。
// 后台说要读，才向游戏发一次 GET /world/me，只取出 x、z，其余内容立即丢弃。
// 用户在弹窗里点了开启时，用同一个请求只取出 V2EX 用户名。
(() => {
  const TICK = 20_000;
  const STALE = 600; // 秒。位置比这更旧，多半是还没进入游戏，不上报

  const inGame = () => /^\/world\/?$/.test(location.pathname);
  const playing = () => inGame() && document.visibilityState === 'visible';

  async function readMe() {
    let r;
    try {
      r = await fetch('/world/me', {
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000),
      });
    } catch { return { error: '读不到游戏数据，网络不通或超时' }; }
    if (r.status === 401 || r.status === 403) return { error: '游戏页没有登录，请先登录' };
    if (!r.ok) return { error: `读不到游戏数据（游戏返回 ${r.status}）` };
    let me = null;
    try { me = await r.json(); } catch { /* 不是 JSON，下面会报错 */ }
    // 用游戏服务器的时间比较，免得本机时钟不准
    return { me, now: (Date.parse(r.headers.get('Date') ?? '') || Date.now()) / 1000 };
  }

  async function readPosition() {
    const { error, me, now } = await readMe();
    if (error) return { error };
    const pose = me?.pose;
    if (!Number.isFinite(pose?.x) || !Number.isFinite(pose?.z)) return { error: '游戏返回的内容里没有位置，可能是游戏更新了' };
    if (Number.isFinite(pose.taken) && now - pose.taken > STALE) return { error: '游戏里的位置超过 10 分钟没更新，这次不上报' };
    return { x: Math.round(pose.x), z: Math.round(pose.z) };
  }

  async function readUsername() {
    const { error, me } = await readMe();
    if (error) return { error };
    const username = me?.member?.username;
    if (typeof username !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(username)) return { error: '游戏返回的内容里没有用户名，可能是游戏更新了' };
    return { username };
  }

  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (msg?.type === 'now') { tick(); return false; }
    if (msg?.type !== 'username' || !inGame()) return false;
    readUsername().then(respond);
    return true;
  });

  let busy = false;
  async function tick() {
    if (busy || !playing()) return;
    busy = true;
    try {
      const go = await chrome.runtime.sendMessage({ type: 'tick' });
      if (go?.read) await chrome.runtime.sendMessage({ type: 'position', ...await readPosition() });
    } catch {
      // 插件被重新加载或卸载后，这份旧脚本就不再工作
      if (!chrome.runtime?.id) clearInterval(timer);
    } finally { busy = false; }
  }
  const timer = setInterval(tick, TICK);
  document.addEventListener('visibilitychange', tick);
  tick();
})();
