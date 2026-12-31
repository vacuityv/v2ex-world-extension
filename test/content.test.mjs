// 用假的页面环境跑 content.js，不联网。运行：node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../content.js', import.meta.url), 'utf8');

let listener;
async function run({ path = '/world/', visible = true, read = true, status = 200, body, fail } = {}) {
  const requests = [], messages = [];
  vm.runInNewContext(code, {
    AbortSignal, Date, setInterval: () => 1, clearInterval() {},
    location: { pathname: path },
    document: { visibilityState: visible ? 'visible' : 'hidden', addEventListener() {} },
    chrome: { runtime: { id: 'x', sendMessage: async m => { messages.push({ ...m }); return { read }; }, onMessage: { addListener: f => { listener = f; } } } },
    fetch: async (url, options) => {
      requests.push([options.method ?? 'GET', url]);
      if (fail) throw new Error('offline');
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
    },
  });
  await new Promise(r => setTimeout(r, 20));
  const ask = () => new Promise(r => { if (!listener({ type: 'username' }, {}, v => r({ ...v }))) r(null); });
  return { requests, messages, ask, sent: messages.find(m => m.type === 'position') };
}
const pose = (more = {}) => ({ coins: 5, member: { id: 7, username: 'some_one', email: 'x' }, pose: { x: 10.4, z: -20.6, yaw: 1, taken: Date.now() / 1000 - 5, ...more } });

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

test('用户点开启时，只交出用户名', async () => {
  const r = await run({ read: false, body: pose() });
  assert.deepEqual(await r.ask(), { username: 'some_one' });
  assert.deepEqual(r.requests, [['GET', '/world/me']]);
});

test('用户名读不到或格式不对时报错；不是游戏页时不回应', async () => {
  for (const o of [{ body: {} }, { body: { member: { username: '<b>' } } }, { status: 403, body: {} }]) {
    const a = await (await run({ ...o, read: false })).ask();
    assert.ok(a.error);
    assert.equal(a.username, undefined);
  }
  const other = await run({ path: '/world/other', body: pose() });
  assert.equal(await other.ask(), null);
  assert.equal(other.requests.length, 0);
});

test('点开启后收到通知，马上读一次并上报；页面在后台时不读', async () => {
  const r = await run({ body: pose() });
  listener({ type: 'now' }, {}, () => {});
  await new Promise(f => setTimeout(f, 20));
  assert.equal(r.requests.length, 2);
  assert.equal(r.messages.filter(m => m.type === 'position').length, 2);
  const hidden = await run({ visible: false, body: pose() });
  listener({ type: 'now' }, {}, () => {});
  await new Promise(f => setTimeout(f, 20));
  assert.equal(hidden.requests.length, 0);
});

test('地址末尾没有斜杠也算游戏页', async () => {
  const r = await run({ path: '/world', body: pose() });
  assert.deepEqual(r.requests, [['GET', '/world/me']]);
  assert.deepEqual(await r.ask(), { username: 'some_one' });
});
