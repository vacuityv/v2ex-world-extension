// 只在游戏页运行。平时不发网络请求，每 20 秒问一次后台“现在要读位置吗”（插件内部消息）。
// 后台说要读，才向游戏发一次 GET /world/me，只取出 x、z，其余内容立即丢弃。
(() => {
  const TICK = 20_000;
  const STALE = 600; // 秒。位置比这更旧，多半是还没进入游戏，不上报

  const playing = () => location.pathname === '/world/' && document.visibilityState === 'visible';

  async function readPosition() {
    let r;
    try {
      r = await fetch('/world/me', {
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000),
      });
    } catch { return { error: '读不到游戏里的位置，网络不通或超时' }; }
    if (r.status === 401 || r.status === 403) return { error: '游戏页没有登录，读不到位置' };
    if (!r.ok) return { error: `读不到游戏里的位置（游戏返回 ${r.status}）` };
    let pose;
    try { pose = (await r.json())?.pose; } catch { pose = null; }
    if (!Number.isFinite(pose?.x) || !Number.isFinite(pose?.z)) return { error: '游戏返回的内容里没有位置，可能是游戏更新了' };
    // 用游戏服务器的时间比较，免得本机时钟不准
    const now = (Date.parse(r.headers.get('Date') ?? '') || Date.now()) / 1000;
    if (Number.isFinite(pose.taken) && now - pose.taken > STALE) return { error: '游戏里的位置超过 10 分钟没更新，这次不上报' };
    return { x: Math.round(pose.x), z: Math.round(pose.z) };
  }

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
