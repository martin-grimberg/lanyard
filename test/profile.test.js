const { test } = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers');

const PROFILE = { interests: ['cybersecurity', 'applied-ai'], level: 'beginner', budget: 'unknown', areas: ['tel-aviv', 'online'], languages: ['hebrew'] };

test('a new student has no profile, and a saved one comes back the same', () => {
  const { app, plain } = load();
  assert.strictEqual(app.getProfile(), null);
  assert.deepStrictEqual(plain(app.saveProfile(PROFILE)), PROFILE);
  assert.deepStrictEqual(plain(app.getProfile()), PROFILE);
});

test('a sheet from phase 1 gets the new tab and keeps its log', () => {
  const { app, world } = load();
  app.checkSheet();
  app.saveProfile(PROFILE);
  app.saveProfile({ ...PROFILE, level: 'advanced' });
  assert.deepStrictEqual(Object.keys(world.tabs), ['Log', 'Profile']);
  assert.strictEqual(world.rows.length, 1);
  assert.strictEqual(app.getProfile().level, 'advanced');
});

test('unknown or missing choices are refused before anything is saved', () => {
  const { app, world } = load();
  const bad = [{ interests: [] }, { interests: ['cooking'] }, { interests: 'cybersecurity' }, { level: 'constructor' },
    { budget: '' }, { areas: ['=IMPORTDATA("x")'] }, { languages: [] }];
  bad.forEach((change) => assert.throws(() => app.saveProfile({ ...PROFILE, ...change }), /^Error: Pick/));
  assert.throws(() => app.saveProfile(null), /Pick/);
  assert.deepStrictEqual(world.files, {});
});

test('extra details such as a name are not saved', () => {
  const { app, world } = load();
  app.saveProfile({ ...PROFILE, name: 'Noa', id: '123456789' });
  assert.ok(!/Noa|123456789/.test(JSON.stringify(world.tabs)));
});

test('a profile broken by hand counts as missing', () => {
  const { app, world } = load();
  app.saveProfile(PROFILE);
  world.tabs.Profile[1][1] = 'wizard';
  assert.strictEqual(app.getProfile(), null);
});

test('a save that did not reach the sheet is not reported as saved', () => {
  const { app, world } = load();
  app.saveProfile(PROFILE);
  app.Sheets.Spreadsheets.Values.update = () => {};
  assert.throws(() => app.saveProfile({ ...PROFILE, level: 'advanced' }), /wasn’t saved/);
  assert.strictEqual(world.userLocked, false);
});

test('disconnect removes the profile', () => {
  const { app, world } = load();
  app.saveProfile(PROFILE);
  app.disconnect();
  assert.strictEqual(world.files.s1.trashed, true);
  assert.strictEqual(app.getProfile(), null);
});
