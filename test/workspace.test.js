'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { securePath, getFileTree, searchWorkspace } = require('../lib/workspace');

function tempWorkspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koder-test-'));
  const workspace = path.join(dir, 'workspace');
  fs.mkdirSync(workspace, { recursive: true });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, workspace };
}

test('securePath accepts normal relative paths', (t) => {
  const { workspace } = tempWorkspace(t);
  assert.equal(securePath(workspace, 'index.js'), path.join(workspace, 'index.js'));
  assert.equal(
    securePath(workspace, 'sub/dir/file.py'),
    path.join(workspace, 'sub', 'dir', 'file.py')
  );
  assert.equal(securePath(workspace, '.'), workspace);
});

test('securePath rejects parent traversal', (t) => {
  const { workspace } = tempWorkspace(t);
  assert.throws(() => securePath(workspace, '../secret.txt'), /outside the workspace/);
  assert.throws(() => securePath(workspace, 'sub/../../secret.txt'), /outside the workspace/);
});

test('securePath rejects sibling-prefix escapes (workspace-evil)', (t) => {
  const { dir, workspace } = tempWorkspace(t);
  // The v1 guard `resolved.startsWith(workspace)` would accept this,
  // because ".../workspace-evil" starts with ".../workspace".
  fs.mkdirSync(path.join(dir, 'workspace-evil'));
  assert.throws(
    () => securePath(workspace, '../workspace-evil/secret.txt'),
    /outside the workspace/
  );
});

test('securePath rejects absolute paths', (t) => {
  const { workspace } = tempWorkspace(t);
  assert.throws(() => securePath(workspace, '/etc/passwd'), /absolute paths/);
  assert.throws(() => securePath(workspace, 'C:\\Windows\\secret.txt'), /absolute paths/);
  assert.throws(() => securePath(workspace, ''), /Path is required/);
  assert.throws(() => securePath(workspace, null), /Path is required/);
});

test('getFileTree lists nested files and skips ignored folders', (t) => {
  const { workspace } = tempWorkspace(t);
  fs.writeFileSync(path.join(workspace, 'a.js'), '');
  fs.mkdirSync(path.join(workspace, 'sub'));
  fs.writeFileSync(path.join(workspace, 'sub', 'b.py'), '');
  fs.mkdirSync(path.join(workspace, 'node_modules'));
  fs.writeFileSync(path.join(workspace, 'node_modules', 'junk.js'), '');
  const tree = getFileTree(workspace);
  const names = JSON.stringify(tree);
  assert.match(names, /a\.js/);
  assert.match(names, /sub\/b\.py/);
  assert.doesNotMatch(names, /node_modules/);
});

test('searchWorkspace finds matches with line numbers, skips binary/ignored', (t) => {
  const { workspace } = tempWorkspace(t);
  fs.writeFileSync(path.join(workspace, 'a.js'), 'const needle = 1;\n// nothing\nNeedle again\n');
  fs.writeFileSync(path.join(workspace, 'b.py'), 'print("needle")\n');
  fs.writeFileSync(path.join(workspace, 'logo.png'), 'needle');
  fs.mkdirSync(path.join(workspace, 'node_modules'));
  fs.writeFileSync(path.join(workspace, 'node_modules', 'c.js'), 'needle');

  const { results, truncated } = searchWorkspace(workspace, 'needle');
  assert.equal(truncated, false);
  assert.equal(results.length, 3); // case-insensitive by default
  assert.deepEqual(
    results.find((r) => r.path === 'a.js' && r.line === 1).text,
    'const needle = 1;'
  );
  assert.ok(!results.some((r) => r.path.includes('node_modules')));
  assert.ok(!results.some((r) => r.path.endsWith('.png')));

  const sensitive = searchWorkspace(workspace, 'needle', { caseSensitive: true });
  assert.equal(sensitive.results.length, 2);
});

test('searchWorkspace caps results', (t) => {
  const { workspace } = tempWorkspace(t);
  fs.writeFileSync(path.join(workspace, 'many.txt'), 'hit\n'.repeat(300));
  const { results, truncated } = searchWorkspace(workspace, 'hit');
  assert.equal(results.length, 100);
  assert.equal(truncated, true);
});
