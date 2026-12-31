// 用假的页面环境跑 content.js，不联网。运行：node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../extension/content.js', import.meta.url), 'utf8');

async function run({ path = '/world/', visible = true, read = true, status = 200, body, fail } = {}) {
  const requests = [], messages = [];
  vm.runInNewContext(code, {
    AbortSignal, Date, setInterval: () => 1, clearInterval() {},
    location: { pathname: path },
    document: { visibilityState: visible ? 'visible' : 'hidden', addEventListener() {} },
    chrome: { runtime: { id: 'x', sendMessage: async m => { messages.push({ ...m }); return { read }; } } },
    fetch: async (url, options) => {
      requests.push([options.method ?? 'GET', url]);
      if (fail) throw new Error('offline');
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
    },
  });
  await new Promise(r => setTimeout(r, 20));
  return { requests, messages, sent: messages.find(m => m.type === 'position') };
}
const pose = (more = {}) => ({ coins: 5, name: 'someone', pose: { x: 10.4, z: -20.6, yaw: 1, taken: Date.now() / 1000 - 5, ...more } });

test('只读一次 /world/me，只交出取整的 x、z', async () => {
  const r = await run({ body: pose() });
  assert.deepEqual(r.requests, [['GET', '/world/me']]);
  assert.deepEqual(r.sent, { type: 'position', x: 10, z: -21 });
});

test('页面在后台或不是游戏页时，什么都不做', async () => {
  for (const o of [{ visible: false }, { path: '/world/other' }]) {
    const r = await run({ ...o, body: pose() });
    assert.equal(r.requests.length + r.messages.length, 0);
  }
});

test('后台说不用读，就不发网络请求', async () => {
  assert.equal((await run({ read: false, body: pose() })).requests.length, 0);
});

test('读不到或位置太旧时只报错误，不给坐标', async () => {
  for (const o of [{ status: 403, body: {} }, { status: 500, body: {} }, { body: '<html>' }, { body: {} }, { body: null },
    { body: pose({ x: '1' }) }, { body: pose({ taken: Date.now() / 1000 - 700 }) }, { fail: true }]) {
    const { sent } = await run(o);
    assert.ok(sent.error);
    assert.equal(sent.x, undefined);
  }
});
