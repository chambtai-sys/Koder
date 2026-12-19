'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server');
const { detectRunners } = require('../lib/runners');

let server;
let baseUrl;
let tempDir;
let workspaceDir;

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'koder-api-'));
  workspaceDir = path.join(tempDir, 'workspace');
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.writeFileSync(path.join(workspaceDir, 'hello.js'), 'console.log("hello from js");\n');
  fs.writeFileSync(path.join(workspaceDir, 'hello.py'), 'print("hello from python")\n');
  fs.writeFileSync(
    path.join(workspaceDir, 'app.spark'),
    'app "Test"\nset x = 6 * 7\nprint "answer " + x\nshow x\n'
  );
  const app = createApp({ workspaceDir });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

async function api(pathname, options = {}) {
  const res = await fetch(baseUrl + pathname, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  return { status: res.status, body: await res.json() };
}

test('GET /api/health reports version 2.0.0 and runners', async () => {
  const { status, body } = await api('/api/health');
  assert.equal(status, 200);
  assert.equal(body.success, true);
  assert.equal(body.version, '2.0.0');
  assert.equal(body.runners.javascript.available, true);
  assert.equal(body.runners.spark.available, true);
  assert.equal(typeof body.runners.python.available, 'boolean');
  assert.equal(typeof body.runners.csharp.available, 'boolean');
});

test('file CRUD round-trip through the API', async () => {
  let r = await api('/api/file/create', {
    method: 'POST', body: JSON.stringify({ path: 'notes/todo.md', isFolder: false }),
  });
  assert.equal(r.body.success, true);

  r = await api('/api/file', {
    method: 'POST', body: JSON.stringify({ path: 'notes/todo.md', content: '# Ship Koder 2.0\n' }),
  });
  assert.equal(r.body.success, true);

  r = await api('/api/file?path=' + encodeURIComponent('notes/todo.md'));
  assert.equal(r.body.content, '# Ship Koder 2.0\n');

  r = await api('/api/files');
  assert.match(JSON.stringify(r.body.files), /todo\.md/);

  r = await api('/api/file/rename', {
    method: 'POST',
    body: JSON.stringify({ oldPath: 'notes/todo.md', newPath: 'notes/done.md' }),
  });
  assert.equal(r.body.success, true);

  r = await api('/api/file', {
    method: 'DELETE', body: JSON.stringify({ path: 'notes/done.md' }),
  });
  assert.equal(r.body.success, true);
});

test('API rejects traversal, sibling escapes and absolute paths', async () => {
  for (const evil of ['../secret.txt', '../workspace-evil/secret.txt', '/etc/passwd']) {
    const r = await api('/api/file?path=' + encodeURIComponent(evil));
    assert.equal(r.body.success, false, evil);
    assert.ok(r.status === 400 || r.status === 403, `${evil} -> ${r.status}`);
  }
  const run = await api('/api/run', {
    method: 'POST', body: JSON.stringify({ path: '../outside.js' }),
  });
  assert.equal(run.body.success, false);
});

test('GET /api/search finds workspace text', async () => {
  const { body } = await api('/api/search?q=' + encodeURIComponent('hello from'));
  assert.equal(body.success, true);
  const paths = body.results.map((r) => r.path).sort();
  assert.deepEqual(paths, ['hello.js', 'hello.py']);
});

test('POST /api/run executes JavaScript with exit code and duration', async () => {
  const { body } = await api('/api/run', {
    method: 'POST', body: JSON.stringify({ path: 'hello.js' }),
  });
  assert.equal(body.success, true);
  assert.equal(body.exitCode, 0);
  assert.match(body.stdout, /hello from js/);
  assert.equal(typeof body.duration, 'number');
  assert.equal(body.runner, 'javascript');
});

test('POST /api/run executes Spark 2.0', async () => {
  const { body } = await api('/api/run', {
    method: 'POST', body: JSON.stringify({ path: 'app.spark' }),
  });
  assert.equal(body.success, true);
  assert.match(body.stdout, /answer 42/);
  assert.match(body.stdout, /x : 42/);
});

test('POST /api/run executes Python when available', async (t) => {
  if (!detectRunners().python.available) {
    // Still verify the honest-error path instead of skipping silently.
    const { body } = await api('/api/run', {
      method: 'POST', body: JSON.stringify({ path: 'hello.py' }),
    });
    assert.equal(body.success, false);
    assert.match(body.stderr, /Python runner unavailable/);
    t.skip('python not installed; verified honest error instead');
    return;
  }
  const { body } = await api('/api/run', {
    method: 'POST', body: JSON.stringify({ path: 'hello.py' }),
  });
  assert.equal(body.success, true);
  assert.equal(body.exitCode, 0);
  assert.match(body.stdout, /hello from python/);
  assert.equal(body.runner, 'python');
});

test('runner reports non-zero exit codes and unsupported types', async () => {
  fs.writeFileSync(path.join(workspaceDir, 'fail.js'), 'console.error("boom"); process.exit(3);\n');
  let r = await api('/api/run', {
    method: 'POST', body: JSON.stringify({ path: 'fail.js' }),
  });
  assert.equal(r.body.success, false);
  assert.equal(r.body.exitCode, 3);
  assert.match(r.body.stderr, /boom/);

  fs.writeFileSync(path.join(workspaceDir, 'data.txt'), 'hi');
  r = await api('/api/run', {
    method: 'POST', body: JSON.stringify({ path: 'data.txt' }),
  });
  assert.equal(r.body.success, false);
  assert.match(r.body.stderr, /Unsupported file type/);
});

test('oversized file write is rejected with 413', async () => {
  const big = 'x'.repeat(1024 * 1024 + 10);
  const res = await fetch(baseUrl + '/api/file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: 'big.txt', content: big }),
  });
  assert.equal(res.status, 413);
  const body = await res.json();
  assert.equal(body.success, false);
});
