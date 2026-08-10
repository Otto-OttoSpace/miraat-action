'use strict';
// Unit tests for the security-relevant helpers in run.js. Requiring run.js does
// not execute the Action (its main() is guarded by require.main === module).
const { test } = require('node:test');
const assert = require('node:assert');
const { toolSpec, childEnv, countIssues, PINS } = require('../run.js');

test('toolSpec pins every known tool to a released tag (no floating tip)', () => {
  for (const tool of Object.keys(PINS)) {
    assert.strictEqual(toolSpec(tool), `github:Otto-OttoSpace/${tool}#${PINS[tool]}`);
    assert.match(toolSpec(tool), /#v\d+\.\d+/, `${tool} must resolve to a tagged release`);
  }
});

test('INPUT_REF overrides the pin for all tools', () => {
  process.env.INPUT_REF = 'v9.9.9';
  try { assert.strictEqual(toolSpec('miraat'), 'github:Otto-OttoSpace/miraat#v9.9.9'); }
  finally { delete process.env.INPUT_REF; }
});

test('childEnv strips secrets but keeps PATH', () => {
  process.env.GITHUB_TOKEN = 'supersecret';
  process.env.INPUT_TOKEN = 'alsosecret';
  process.env.AWS_SECRET_ACCESS_KEY = 'nope';
  try {
    const e = childEnv('');
    assert.ok(e.PATH || e.Path, 'PATH must be forwarded so npx/node resolve');
    assert.strictEqual(e.GITHUB_TOKEN, undefined, 'GITHUB_TOKEN must NOT reach the third-party tool');
    assert.strictEqual(e.INPUT_TOKEN, undefined, 'INPUT_TOKEN must NOT reach the third-party tool');
    assert.strictEqual(e.AWS_SECRET_ACCESS_KEY, undefined, 'arbitrary secrets must NOT be forwarded');
  } finally {
    delete process.env.GITHUB_TOKEN; delete process.env.INPUT_TOKEN; delete process.env.AWS_SECRET_ACCESS_KEY;
  }
});

test('childEnv forwards a license key when set', () => {
  assert.strictEqual(childEnv('LICKEY').MIRAAT_LICENSE, 'LICKEY');
  assert.strictEqual(childEnv('').MIRAAT_LICENSE, undefined);
});

test('countIssues sums tool summary counts and detects clean', () => {
  assert.strictEqual(countIssues('5 to review\n2 untranslated'), 7);
  assert.strictEqual(countIssues('all clean'), 0);
  assert.strictEqual(countIssues('no issues'), 0);
});

test('fence() prevents code-fence breakout from tool output', () => {
  const { fence } = require('../run.js');
  // body containing a ``` run must be wrapped in a LONGER fence
  const out = fence('line1\n```\nrm -rf /\n```\ninjected');
  const open = out.split('\n')[0];
  assert.ok(open.length >= 4, 'fence longer than the inner ``` run');
  assert.ok(out.startsWith(open) && out.endsWith(open), 'balanced longer fence');
  // a benign body still uses a normal triple fence
  assert.ok(fence('hello').startsWith('```'));
});
