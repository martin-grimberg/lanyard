const { test } = require('node:test');
const assert = require('node:assert');
const { load, call } = require('./helpers');

const OK = call('choose_path', { path: 'ask' });
const BUSY = { status: 503 };
const limited = (quotaId, retryDelay) => ({ status: 429, body: { error: { details: [{ violations: [{ quotaId }] }, { retryDelay }] } } });

/** The state and wait of the error a call ends with. */
function stop(run) {
  try { run(); } catch (error) { return { state: error.state, wait: error.wait, message: error.message }; }
  return assert.fail('expected an error');
}

/** Asks as a given student, far enough apart that the minute limit never matters. */
function ask(app, world, student = 'user-1') {
  world.userKey = student;
  world.now += 10 * 1000;
  return app.askGemini_({});
}

test('a student gets 20 answers a day, and the 21st makes no request', () => {
  const { app, world } = load({ gemini: OK });
  for (let i = 0; i < 20; i++) assert.strictEqual(ask(app, world).left, 19 - i);
  const { state, message } = stop(() => ask(app, world));
  assert.strictEqual(state, 'student');
  assert.match(message, /20 Gemini answers.*10:00/);
  assert.strictEqual(world.requests.length, 20);
  ask(app, world, 'user-2');
});

test('the daily limit is one setting, and it never passes 30', () => {
  const { app, world } = load({ gemini: OK, settings: { GEMINI_DAILY_PER_STUDENT: '2' } });
  ask(app, world);
  ask(app, world);
  assert.strictEqual(stop(() => ask(app, world)).state, 'student');
  world.settings.GEMINI_DAILY_PER_STUDENT = '3';
  ask(app, world);
  world.settings.GEMINI_DAILY_PER_STUDENT = '100';
  assert.strictEqual(app.limit_('GEMINI_DAILY_PER_STUDENT'), 30);
  world.settings.GEMINI_DAILY_PER_STUDENT = 'lots';
  assert.strictEqual(app.limit_('GEMINI_DAILY_PER_STUDENT'), 20);
});

test('disconnecting does not give a fresh allowance', () => {
  const { app, world } = load({ gemini: OK, settings: { GEMINI_DAILY_PER_STUDENT: '1' } });
  app.checkSheet();
  ask(app, world);
  app.disconnect();
  assert.strictEqual(stop(() => ask(app, world)).state, 'student');
});

test('the counts restart at midnight Pacific time, not in Israel', () => {
  const { app, world } = load({ gemini: OK, settings: { GEMINI_DAILY_PER_STUDENT: '1' }, now: '2026-12-28T21:00:00Z' });
  ask(app, world);
  world.now = Date.parse('2026-12-29T07:50:00Z'); // 09:50 in Israel, 23:50 in California
  assert.strictEqual(stop(() => ask(app, world)).state, 'student');
  world.now = Date.parse('2026-12-29T08:01:00Z');
  ask(app, world);
});

test('the 13th request in a minute waits its turn', () => {
  const { app, world } = load({ gemini: OK });
  for (let i = 0; i < 12; i++) {
    world.userKey = 'student-' + i;
    app.askGemini_({});
    world.now += 1000;
  }
  world.userKey = 'student-13';
  const { state, wait } = stop(() => app.askGemini_({}));
  assert.strictEqual(state, 'busy');
  assert.strictEqual(wait, 48);
  assert.strictEqual(world.requests.length, 12);
  world.now += wait * 1000;
  app.askGemini_({});
  assert.strictEqual(world.requests.length, 13);
});

test('everyone stops when the shared total is used up', () => {
  const { app, world } = load({ gemini: OK, settings: { GEMINI_DAILY_TOTAL: '3' } });
  for (let i = 0; i < 3; i++) ask(app, world, 'student-' + i);
  const { state, message } = stop(() => ask(app, world, 'student-4'));
  assert.strictEqual(state, 'everyone');
  assert.match(message, /whole class/);
});

test('an overloaded Gemini is retried twice, the last time with the backup model', () => {
  const saved = load({ gemini: [BUSY, BUSY, OK] });
  assert.strictEqual(saved.app.askGemini_({}).model, 'gemini-3.8-flash');

  const failed = load({ gemini: BUSY });
  assert.match(stop(() => failed.app.askGemini_({})).message, /overloaded/);
  assert.strictEqual(failed.world.requests.length, 3);
  const use = JSON.parse(failed.world.settings.GEMINI_USE);
  assert.deepStrictEqual([use.main.day, use.backup.day], [2, 1]);
  assert.deepStrictEqual(Object.values(use.students), [{ answers: 0, tries: 3 }]);
});

test('an outage stops at twice the daily limit', () => {
  const { app, world } = load({ gemini: BUSY, settings: { GEMINI_DAILY_PER_STUDENT: '2' } });
  stop(() => ask(app, world));
  assert.match(stop(() => ask(app, world)).message, /failed too many times/);
  assert.strictEqual(world.requests.length, 4);
});

test('the backup model keeps to its own daily limit', () => {
  const { app, world } = load({ gemini: BUSY });
  for (let i = 0; i < 20; i++) stop(() => ask(app, world, 'student-' + i));
  const backup = world.requests.filter((request) => request.url.includes('gemini-3.8-flash'));
  assert.strictEqual(backup.length, 15);
});

test('Google’s own limits give the right message', () => {
  const minute = load({ gemini: limited('GenerateRequestsPerMinutePerProjectPerModel-FreeTier', '31s') });
  const busy = stop(() => minute.app.askGemini_({}));
  assert.deepStrictEqual([busy.state, busy.wait], ['busy', 31]);
  const day = load({ gemini: limited('GenerateRequestsPerDayPerProjectPerModel-FreeTier', '31s') });
  assert.strictEqual(stop(() => day.app.askGemini_({})).state, 'everyone');
});

test('the shared lock is never held during a Gemini call', () => {
  const { app, world } = load({ gemini: [BUSY, OK] });
  app.askGemini_({});
  assert.ok(world.requests.every((request) => !request.scriptLocked));
  assert.strictEqual(world.scriptLocked, false);
});

test('the key stays out of the address and errors, and the counts hold no email', () => {
  const { app, world } = load({ gemini: { status: 400 } });
  const { message } = stop(() => app.askGemini_({}));
  assert.ok(!message.includes('test-key') && !world.requests[0].url.includes('test-key'));
  assert.ok(!/user-1|@/.test(world.settings.GEMINI_USE));
});

test('counts for 200 students fit in one script property', () => {
  const { app, world } = load({ gemini: OK });
  for (let i = 0; i < 200; i++) ask(app, world, 'student-' + i);
  assert.ok(world.settings.GEMINI_USE.length < 9000, String(world.settings.GEMINI_USE.length));
});
