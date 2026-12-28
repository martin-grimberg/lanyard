const { test } = require('node:test');
const assert = require('node:assert');
const { load, call } = require('./helpers');

const names = (world) => world.triggers.map((t) => t.getHandlerFunction()).sort();
const answer = (path) => call('choose_path', { path });

test('the private sheet is created only once', () => {
  const { app, world } = load();
  app.checkSheet();
  app.checkSheet();
  assert.strictEqual(world.rows.length, 1);
});

test('a binned sheet is replaced', () => {
  const { app, world } = load();
  app.checkSheet();
  world.files.s1.trashed = true;
  app.checkSheet();
  assert.strictEqual(world.files.s1.trashed, false);
});

test('starting twice leaves one daily timer and one test timer', () => {
  const { app, world } = load();
  app.startDailyCheck();
  app.startDailyCheck();
  assert.deepStrictEqual(names(world), ['dailyCheck', 'testCheck']);
});

test('the test timer writes to the log and removes itself', () => {
  const { app, world } = load();
  app.startDailyCheck();
  app.testCheck();
  assert.deepStrictEqual(names(world), ['dailyCheck']);
  assert.strictEqual(world.rows.at(-1)[1], 'test check');
});

test('disconnect removes timers, sheet, saved settings and access', () => {
  const { app, world } = load();
  app.startDailyCheck();
  app.disconnect();
  assert.deepStrictEqual(names(world), []);
  assert.strictEqual(world.files.s1.trashed, true);
  assert.deepStrictEqual(world.user, {});
  assert.strictEqual(world.authorized, false);
});

test('Gemini must answer with one of the five paths', () => {
  assert.match(load({ gemini: answer('ask') }).app.checkGemini(), /chose "ask"/);
  assert.throws(() => load({ gemini: answer('delete everything') }).app.checkGemini(), /without choosing/);
});
