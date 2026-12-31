// 确认停用版不运行脚本、不要权限、不联网。运行：node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const read = f => fs.readFileSync(new URL(f, root), 'utf8');
const manifest = JSON.parse(read('manifest.json'));

test('不要任何权限，也没有后台脚本和页面脚本', () => {
  for (const key of ['permissions', 'optional_permissions', 'host_permissions', 'optional_host_permissions', 'background', 'content_scripts', 'externally_connectable']) {
    assert.equal(manifest[key], undefined, key);
  }
  assert.deepEqual(fs.readdirSync(root).filter(f => /\.m?js$/.test(f)), []);
});

test('弹窗只说明已停用，没有脚本、表单和外部地址', () => {
  const html = read(manifest.action.default_popup);
  assert.match(html, /<main>已停用，可以移除<\/main>/);
  assert.doesNotMatch(html, /<script|<form|<button|<iframe|https?:/i);
  assert.doesNotMatch(read('popup.css'), /@import|https?:/i);
});

test('清单里用到的图标都在', () => {
  for (const f of Object.values(manifest.icons)) assert.ok(fs.existsSync(new URL(f, root)), f);
});
