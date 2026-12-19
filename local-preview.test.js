import { test } from 'node:test';
import assert from 'node:assert/strict';
import './assets/local-preview.js';
const P = globalThis.LocalMilestonePreview;
const key = 'preview-test';
function fixture() {
  const values = new Map(), storage = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) };
  const data = { projects: [{ id: 'production', name: '프로젝트', milestones: [{ id: 'task', title: '실제 일정' }] }] };
  const requests = [];
  const options = { storage, key, normalize: v => structuredClone(v), fetcher: async (url, init) => {
    requests.push({ url, init });
    return Response.json({ revision: 'revision-1', data });
  } };
  return { storage, data, requests, options };
}
test('preview mode is limited to local editable pages', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    assert.equal(P.enabled(host), true);
    assert.equal(P.enabled(host, true), false);
  }
  for (const host of ['dashboard.3dowon.com', 'example.com', 'localhost.example.com']) assert.equal(P.enabled(host), false);
});
test('first load imports the complete snapshot and backs up local work without API writes', async () => {
  const f = fixture(), old = JSON.stringify({ projects: [{ id: 'local', milestones: [] }] });
  f.storage.setItem(key, old);
  assert.deepEqual(await P.load(f.options), f.data);
  assert.equal(f.storage.getItem(key + ':before-preview'), old);
  assert.deepEqual(JSON.parse(f.storage.getItem(key)), f.data);
  assert.deepEqual(f.requests, [{ url: '.local-preview/projects.json', init: { cache: 'no-store' } }]);
});
test('refresh preserves test edits while explicit restore backs them up and reloads the snapshot', async () => {
  const f = fixture(); await P.load(f.options);
  const edited = structuredClone(f.data); edited.projects[0].milestones[0].title = '로컬 수정';
  f.storage.setItem(key, JSON.stringify(edited));
  assert.equal(await P.load(f.options), null);
  assert.deepEqual(JSON.parse(f.storage.getItem(key)), edited);
  assert.deepEqual(await P.load({ ...f.options, force: true }), f.data);
  assert.deepEqual(JSON.parse(f.storage.getItem(key + ':before-preview')), edited);
});
test('invalid or missing snapshots do not erase existing schedules', async () => {
  const f = fixture(); f.storage.setItem(key, JSON.stringify(f.data));
  for (const response of [new Response('', { status: 404 }), Response.json({ revision: 'bad', data: {} })]) {
    await assert.rejects(P.load({ ...f.options, fetcher: async () => response }));
    assert.deepEqual(JSON.parse(f.storage.getItem(key)), f.data);
    assert.equal(f.storage.getItem(key + ':preview-revision'), null);
  }
});
