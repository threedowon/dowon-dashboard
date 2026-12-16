import {test} from 'node:test';
import assert from 'node:assert/strict';
import {memo} from './src/memo.js';
import worker from './src/index.js';

function fixture() {
  let data = null, sha = null, writes = 0, failure = 0;
  const gh = async (path, token, options = {}) => {
    assert.equal(path, '/repos/threedowon/dowon-dashboard-data/contents/memo.json');
    assert.equal(token, 'private');
    if (options.method === 'PUT') {
      if (failure) return new Response('', {status: failure});
      const body = JSON.parse(options.body);
      assert.equal(body.sha || null, sha);
      data = JSON.parse(Buffer.from(body.content, 'base64').toString());
      sha = 'sha-' + (++writes);
      return Response.json({content: {sha}});
    }
    return data ? Response.json({sha, content: Buffer.from(JSON.stringify(data)).toString('base64')}) : new Response('', {status: 404});
  };
  return {
    call: body => memo(new Request('https://api.3dowon.com/api/memo', body === undefined ? {} : {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)}), 'private', gh, {}),
    fail: code => { failure = code; },
    get writes() { return writes; }
  };
}

test('memo preserves pasted Unicode, whitespace and markup across devices; supports clearing', async () => {
  const f = fixture();
  assert.deepEqual(await (await f.call()).json(), {text: '', sha: null, updatedAt: null});
  const text = '  한글 😀\n\t<script>alert(1)</script>\n\n';
  const saved = await (await f.call({text, sha: null})).json();
  assert.equal((await (await f.call()).json()).text, text);
  assert.equal((await f.call({text: '', sha: saved.sha})).status, 200);
  assert.equal((await (await f.call()).json()).text, '');
});

test('stale device and concurrent write cannot overwrite the saved memo', async () => {
  const f = fixture();
  await f.call({text: 'first', sha: null});
  assert.equal((await f.call({text: 'stale', sha: null})).status, 409);
  f.fail(409);
  assert.equal((await f.call({text: 'racing', sha: 'sha-1'})).status, 409);
  assert.equal(f.writes, 1);
  assert.equal((await (await f.call()).json()).text, 'first');
});

test('invalid or oversized requests and failed writes report failure', async () => {
  const f = fixture();
  for (const body of [null, {}, {text: 'x'}, {text: 12, sha: null}, {text: 'x', sha: ''}]) {
    assert.equal((await f.call(body)).status, 400);
  }
  assert.equal((await f.call({text: '한'.repeat(70000), sha: null})).status, 413);
  f.fail(500);
  assert.equal((await f.call({text: 'x', sha: null})).status, 502);
  assert.equal(f.writes, 0);
});

test('memo API requires the allowed origin and an authenticated session', async () => {
  const env = {DASHBOARD_ORIGIN: 'https://dashboard.3dowon.com'};
  assert.equal((await worker.fetch(new Request('https://api.3dowon.com/api/memo'), env)).status, 403);
  assert.equal((await worker.fetch(new Request('https://api.3dowon.com/api/memo', {headers: {origin: env.DASHBOARD_ORIGIN}}), env)).status, 401);
});
