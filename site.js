// 只在资料站首页运行，平时什么都不做。用户在弹窗里点了开启后，后台才会叫它领取一次口令。
// 请求从资料站自己的页面发出，请求头都由浏览器自动填写。
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg?.type !== 'claim') return false;
  (async () => {
    let r;
    try {
      r = await fetch('/api/players/claim', {
        method: 'POST', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15_000),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: msg.name }),
      });
    } catch { return { error: '连不上资料站，网络不通或超时' }; }
    const d = await r.json().catch(() => null);
    if (r.ok && d?.ok) return { token: d.token, name: d.name };
    return { status: r.status, error: `没有登记成功：${typeof d?.error === 'string' ? d.error.slice(0, 200) : '资料站没有正常返回'}（${r.status}）` };
  })().then(respond);
  return true;
});
