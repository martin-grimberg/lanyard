const { test } = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const CODE = readFileSync(join(__dirname, '../src/student/Code.gs'), 'utf8');

/** Runs Code.gs against small in-memory stand-ins for the Google services. */
function load({ settings = {}, gemini } = {}) {
  const store = (data) => ({
    getProperty: (k) => (k in data ? data[k] : null),
    setProperty: (k, v) => { data[k] = v; },
    deleteAllProperties: () => Object.keys(data).forEach((k) => delete data[k]),
  });
  const world = { triggers: [], rows: [], files: {}, user: {}, requests: [], authorized: true };
  const lock = { waitLock() {}, releaseLock() {} };
  const context = vm.createContext({
    PropertiesService: { getScriptProperties: () => store(settings), getUserProperties: () => store(world.user) },
    LockService: { getUserLock: () => lock },
    Utilities: { formatDate: () => '2026-12-27', sleep() {} },
    Sheets: { Spreadsheets: {
      create: () => { world.files.s1 = { trashed: false, webViewLink: 'https://sheet' }; return { spreadsheetId: 's1' }; },
      Values: {
        append: (body) => { world.rows.push(...body.values); },
        get: () => ({ values: world.rows }),
      },
    } },
    Drive: { Files: {
      get: (id) => { if (!world.files[id]) throw new Error('File not found: ' + id); return world.files[id]; },
      update: (body, id) => Object.assign(world.files[id], body),
    } },
    ScriptApp: {
      newTrigger: (name) => {
        const builder = { timeBased: () => builder, everyDays: () => builder, atHour: () => builder, after: () => builder,
          create: () => world.triggers.push({ getHandlerFunction: () => name }) };
        return builder;
      },
      getProjectTriggers: () => [...world.triggers],
      deleteTrigger: (t) => { world.triggers = world.triggers.filter((x) => x !== t); },
      invalidateAuth: () => { world.authorized = false; },
    },
    UrlFetchApp: { fetch: (url, options) => {
      world.requests.push({ url, options });
      const reply = Array.isArray(gemini) ? gemini[world.requests.length - 1] : gemini;
      return { getResponseCode: () => reply.status, getContentText: () => JSON.stringify(reply.body || {}) };
    } },
  });
  vm.runInContext(CODE, context);
  return { app: context, world };
}

const names = (world) => world.triggers.map((t) => t.getHandlerFunction()).sort();
const answer = (path) => ({ status: 200, body: { candidates: [{ content: { parts: [{ functionCall: { name: 'choose_path', args: { path } } }] } }] } });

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
  const settings = { GEMINI_API_KEY: 'test-key' };
  assert.match(load({ settings, gemini: answer('ask') }).app.checkGemini(), /chose "ask"/);
  assert.throws(() => load({ settings, gemini: answer('delete everything') }).app.checkGemini(), /without choosing/);
});

test('the key stays out of the address and out of error messages', () => {
  const { app, world } = load({ settings: { GEMINI_API_KEY: 'test-key' }, gemini: { status: 429 } });
  assert.throws(() => app.checkGemini(), (e) => /429/.test(e.message) && !e.message.includes('test-key'));
  assert.ok(!world.requests[0].url.includes('test-key'));
});

test('a student gets five Gemini checks a day', () => {
  const { app, world } = load({ settings: { GEMINI_API_KEY: 'test-key' }, gemini: answer('ask') });
  for (let i = 0; i < 5; i++) app.checkGemini();
  assert.throws(() => app.checkGemini(), /5 Gemini checks/);
  assert.strictEqual(world.requests.length, 5);
});

test('an overloaded Gemini is retried twice, the last time with the backup model', () => {
  const settings = { GEMINI_API_KEY: 'test-key' };
  const busy = { status: 503 };
  const saved = load({ settings, gemini: [busy, busy, answer('ask')] });
  assert.match(saved.app.checkGemini(), /^gemini-3.5-flash-lite chose "ask"/);

  const failed = load({ settings, gemini: busy });
  assert.throws(() => failed.app.checkGemini(), /overloaded/);
  assert.strictEqual(failed.world.requests.length, 3);
  assert.deepStrictEqual(failed.world.user, {});
});
