'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { runSpark, SparkError } = require('../lib/spark');

test('Spark 1.x program still runs (backward compatibility)', () => {
  const result = runSpark(`
    // a comment
    # another comment
    app "User Engagement Counter"
    author "Perseu"
    set counter_value = "42"
    set active_users = "1,024"
    print "Syncing state telemetry..."
    print "Dashboard active!"
    show counter_value
    show active_users
  `);
  assert.equal(result.appName, 'User Engagement Counter');
  assert.equal(result.author, 'Perseu');
  assert.equal(result.variables.counter_value, '42');
  assert.deepEqual(result.stdout, ['Syncing state telemetry...', 'Dashboard active!']);
  assert.deepEqual(result.shown, [
    { name: 'counter_value', value: '42' },
    { name: 'active_users', value: '1,024' },
  ]);
  assert.match(result.output, /MICRO APP: USER ENGAGEMENT COUNTER/);
});

test('bundled counter_app.spark sample runs', () => {
  const code = fs.readFileSync(
    path.join(__dirname, '..', 'workspace', 'counter_app.spark'), 'utf8'
  );
  const result = runSpark(code);
  assert.equal(result.variables.counter_value, 42);
  assert.equal(result.variables.ticks, 3);
  assert.ok(result.stdout.includes('Counter goal reached!'));
});

test('arithmetic with precedence, parentheses, modulo and unary minus', () => {
  const result = runSpark(`
    set a = 2 + 3 * 4
    set b = (2 + 3) * 4
    set c = 17 % 5
    set d = -a + 20
    set e = 10 / 4
    print a
    print b
  `);
  assert.equal(result.variables.a, 14);
  assert.equal(result.variables.b, 20);
  assert.equal(result.variables.c, 2);
  assert.equal(result.variables.d, 6);
  assert.equal(result.variables.e, 2.5);
  assert.deepEqual(result.stdout, ['14', '20']);
});

test('string concatenation with + and variable refs', () => {
  const result = runSpark(`
    set name = "Perseu"
    set score = 9 + 1
    print "Hello " + name + ", score: " + score
  `);
  assert.deepEqual(result.stdout, ['Hello Perseu, score: 10']);
});

test('comparisons and boolean logic', () => {
  const result = runSpark(`
    set x = 10
    set big = x > 5 and x < 20
    set same = "42" == 42
    set diff = x != 10
    print big
    print same
    print diff
    print not big
  `);
  assert.deepEqual(result.stdout, ['true', 'true', 'false', 'false']);
});

test('if / else blocks pick the right branch', () => {
  const program = (n) => `
    set n = ${n}
    if n >= 10
      print "big"
    else
      print "small"
    end
  `;
  assert.deepEqual(runSpark(program(10)).stdout, ['big']);
  assert.deepEqual(runSpark(program(3)).stdout, ['small']);
});

test('nested if inside repeat', () => {
  const result = runSpark(`
    set total = 0
    repeat 4
      set total = total + 1
      if total % 2 == 0
        print "even " + total
      end
    end
    show total
  `);
  assert.deepEqual(result.stdout, ['even 2', 'even 4']);
  assert.equal(result.variables.total, 4);
});

test('repeat with expression count and zero iterations', () => {
  const result = runSpark(`
    set hits = 0
    repeat 1 + 2
      set hits = hits + 1
    end
    repeat 0
      set hits = 999
    end
    print hits
  `);
  assert.deepEqual(result.stdout, ['3']);
});

test('undefined variable gives a line-numbered error', () => {
  assert.throws(
    () => runSpark('set a = 1\nprint missing'),
    (err) => err instanceof SparkError && err.line === 2 && /Undefined variable "missing"/.test(err.message)
  );
});

test('division by zero gives a line-numbered error', () => {
  assert.throws(() => runSpark('set a = 1 / 0'), /line 1: Division by zero/);
});

test('unknown statement and missing end are clear errors', () => {
  assert.throws(() => runSpark('dance "now"'), /Unknown statement "dance"/);
  assert.throws(() => runSpark('if true\nprint "x"'), /Missing "end".*line 1|line 1.*Missing "end"/s);
  assert.throws(() => runSpark('end'), /"end" without a matching/);
  assert.throws(() => runSpark('else'), /"else" without a matching "if"/);
});

test('repeat cap stops oversized loops', () => {
  assert.throws(
    () => runSpark('repeat 100000\nprint "x"\nend'),
    /exceeds the limit/
  );
});

test('step cap stops nested-loop blowups', () => {
  assert.throws(
    () => runSpark('repeat 1000\nrepeat 1000\nset x = 1\nend\nend'),
    /Step limit exceeded/
  );
});

test('comments inside strings are not stripped', () => {
  const result = runSpark('print "a // b # c" // real comment');
  assert.deepEqual(result.stdout, ['a // b # c']);
});
