const { test } = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { load, row, sheet } = require('./helpers');

const PROFILE = { interests: ['cybersecurity'], level: 'beginner', budget: '100', areas: ['online'], languages: ['english'] };
const EVENT = { title: 'Cloud Security Night', end_time: '20:00', place: 'Room 1', status: 'Registration open' };
const at = (from, to, day = '2027-01-14') => ({ start: { dateTime: day + 'T' + from + ':00+02:00' }, end: { dateTime: day + 'T' + to + ':00+02:00' } });

/** A student who saved one event on Jan 14 from 18:00 to 20:00, unless `saved` is false. */
function student({ event = {}, saved = true, now = '2026-12-28T10:00:00Z' } = {}) {
  const loaded = load({ csv: sheet(row({ ...EVENT, ...event })), now });
  const { app, world } = loaded;
  app.saveProfile(PROFILE);
  loaded.change = (changes) => { world.csv = sheet(row({ ...EVENT, ...event, ...changes })); };
  loaded.later = (time) => { world.now = Date.parse(time); };
  loaded.approve = (item) => app[item.kind === 'hold' ? 'approveHold' : 'approveChange']({ id: item.id, code: item.code });
  loaded.hold = () => Object.values(world.holds).find((hold) => hold.status !== 'cancelled');
  loaded.kinds = (view) => [...view.report.notices].map((notice) => notice.kind);
  if (saved) loaded.approve(app.proposeHold({ eventId: 'e1' }).proposals[0]);
  return loaded;
}
const other = row({ id: 'e2', title: 'Another one', start_date: '2027-03-01' });

test('a quiet run says so in the log and on the page', () => {
  const { app, world } = student();
  app.dailyCheck();
  assert.deepStrictEqual([...world.rows.at(-1)].slice(1), ['daily check', 'Nothing new.']);
  const { report } = app.getDecisions();
  assert.strictEqual(report.last, '2026-12-28 12:00');
  assert.strictEqual(report.notices.length, 0);
});

test('deadlines and saved events are reported a week before and again the day before, not every day', () => {
  const { app, later, kinds, world } = student({ event: { registration_deadline: '2027-01-12' } });
  later('2027-01-04T06:00:00Z');
  assert.deepStrictEqual(kinds(app.runDailyNow()), []);
  later('2027-01-06T06:00:00Z');
  const view = app.runDailyNow();
  assert.deepStrictEqual(kinds(view), ['deadline']);
  assert.match(view.report.notices[0].text, /closes on Tue 12 Jan 2027\.$/);
  later('2027-01-08T06:00:00Z');
  assert.deepStrictEqual(kinds(app.runDailyNow()), ['deadline', 'soon']);
  app.dismissNotices(app.getDecisions().report.notices.map((item) => item.id));
  later('2027-01-09T06:00:00Z');
  assert.deepStrictEqual(kinds(app.runDailyNow()), []);
  later('2027-01-11T06:00:00Z');
  assert.deepStrictEqual(kinds(app.runDailyNow()), ['deadline']);
  later('2027-01-13T06:00:00Z');
  assert.deepStrictEqual(kinds(app.runDailyNow()), ['soon']); // The deadline is over, so its notice is gone.
  assert.match(world.rows.at(-1)[2], /1 date coming up/);
});

test('a moved event becomes a proposal, and the hold moves only after approval', () => {
  const { app, world, change, hold, approve, kinds, plain } = student();
  change({ start_date: '2027-01-15' });
  const before = JSON.stringify(world.holds);
  const view = app.runDailyNow();
  assert.strictEqual(JSON.stringify(world.holds), before);
  assert.deepStrictEqual(kinds(view).sort(), ['moved']);
  const [move] = view.proposals;
  assert.deepStrictEqual([move.kind, move.was, move.whenText], ['move', 'Thu 14 Jan 2027, 18:00 to 20:00', 'Fri 15 Jan 2027, 18:00 to 20:00']);
  assert.throws(() => app.approveHold({ id: move.id, code: move.code }), /isn’t waiting/);
  assert.throws(() => app.approveChange({ id: move.id, code: 'x' }), /isn’t the hold you were shown/);
  hold().attendees = [{ email: 'friend@example.com' }];
  const done = approve(move);
  assert.strictEqual(hold().start.dateTime, '2027-01-15T18:00:00');
  assert.strictEqual(hold().attendees.length, 1); // What the student added stays.
  assert.deepStrictEqual([done.events.e1.state, done.report.notices.length], ['saved', 0]);
  approve(move);
  assert.strictEqual(world.updates, 1);
  assert.deepStrictEqual(plain(app.runDailyNow().proposals), []);
  app.undoHold({ eventId: 'e1' }); // It knows the new time, so it doesn't ask whether the student changed it.
  assert.strictEqual(hold(), undefined);
});

test('saying no to a move leaves the hold and the event saved', () => {
  const { app, change, hold } = student();
  change({ start_time: '19:00', end_time: '21:00' });
  const [move] = app.runDailyNow().proposals;
  assert.strictEqual(move.check, 'free'); // Its own hold overlaps the new time and doesn't count as a clash.
  const view = app.cancelChange({ id: move.id, code: move.code });
  assert.deepStrictEqual([view.events.e1.state, view.proposals.length], ['saved', 0]);
  assert.strictEqual(hold().start.dateTime, '2027-01-14T18:00:00');
  assert.strictEqual(app.runDailyNow().proposals.length, 0);
});

test('a move is checked again when it is approved', () => {
  const { app, world, change, hold, approve } = student();
  change({ start_date: '2027-01-15' });
  let [move] = app.runDailyNow().proposals;
  world.primary.push({ id: 'exam', ...at('18:30', '19:00', '2027-01-15') });
  let view = approve(move);
  assert.match(view.message, /Something new is in your calendar/);
  assert.strictEqual(view.proposals[0].check, 'clash');
  hold().start.dateTime = '2027-01-14T17:00:00'; // The student drags the hold.
  view = approve(view.proposals[0]);
  assert.match(view.message, /You changed this hold/);
  assert.strictEqual(view.proposals[0].changedByYou, true);
  [move] = view.proposals;
  approve(move);
  assert.strictEqual(hold().start.dateTime, '2027-01-15T18:00:00');
  change({ start_date: '2027-01-16' });
  [move] = app.runDailyNow().proposals;
  hold().status = 'cancelled';
  view = approve(move);
  assert.match(view.message, /isn’t in your calendar any more/);
  assert.strictEqual(view.events.e1.result, 'Hold removed');
});

test('a new class at the time of a hold is reported once, also when it is in the same calendar', () => {
  const { app, world, kinds } = student();
  world.primary.push({ id: 'free', transparency: 'transparent', ...at('18:00', '19:00') }, { id: 'no', attendees: [{ self: true, responseStatus: 'declined' }], ...at('18:00', '19:00') });
  assert.deepStrictEqual(kinds(app.runDailyNow()), []);
  world.primary.push({ id: 'class', ...at('18:00', '19:00') });
  assert.deepStrictEqual(kinds(app.runDailyNow()), ['clash']);
  app.dismissNotices([app.getDecisions().report.notices[0].id]);
  assert.deepStrictEqual(kinds(app.runDailyNow()), []);
});

test('a skipped event returns for a date, a lower price, an audience or reopened registration, and for nothing else', () => {
  const start = { price_ils: '50', audience: 'Developers' };
  for (const [changes, returns, from] of [
    [{ place: 'Room 2' }, false], [{ title: 'Cloud Security Night!' }, false], [{ price_ils: '80' }, false], [{ registration_deadline: '2027-01-12' }, false],
    [{ start_date: '2027-01-15' }, true], [{ price_ils: '0' }, true], [{ audience: 'Everyone' }, true],
    [{ status: 'Registration open' }, true, { status: 'Sold out' }], [{ status: 'Sold out' }, false],
  ]) {
    const { app, change, kinds } = student({ event: { ...start, ...from }, saved: false });
    app.skipEvent({ eventId: 'e1' });
    change({ ...start, ...changes });
    const view = app.runDailyNow();
    assert.strictEqual(view.events.e1.state, returns ? '' : 'skipped', JSON.stringify(changes));
    assert.deepStrictEqual(kinds(view), returns ? ['back'] : []);
    assert.strictEqual(app.countNew_(), returns ? 1 : 0);
  }
});

test('an event that changes again, or back, never leaves an old report standing', () => {
  const skipped = student({ saved: false });
  skipped.app.skipEvent({ eventId: 'e1' });
  skipped.change({ start_date: '2027-01-15' });
  skipped.app.runDailyNow();
  skipped.change({});
  const view = skipped.app.runDailyNow();
  assert.deepStrictEqual(skipped.kinds(view), ['back']);
  assert.match(view.report.notices[0].text, /from Fri 15 Jan .* to Thu 14 Jan/);
  assert.deepStrictEqual([view.events.e1.result, view.events.e1.reason.includes('to Thu 14 Jan')], ['Unchecked again', true]);
  skipped.app.dismissNotices([view.report.notices[0].id]);
  skipped.change({ place: 'Room 2' });
  assert.deepStrictEqual(skipped.kinds(skipped.app.runDailyNow()), []);

  const saved = student();
  saved.change({ start_date: '2027-01-15' });
  saved.app.runDailyNow();
  saved.change({});
  const back = saved.app.runDailyNow();
  assert.deepStrictEqual([saved.kinds(back), back.proposals.length], [['change'], 0]);
});

test('a skip by code comes back only when the code would now let it through', () => {
  const { app, change } = student({ event: { online: 'no', area: 'haifa' }, saved: false });
  app.checkMyEvents();
  assert.strictEqual(app.getDecisions().events.e1.state, 'skipped');
  change({ start_date: '2027-01-15' });
  assert.strictEqual(app.runDailyNow().events.e1.state, 'skipped');
});

test('other changes to a saved event are told and the hold stays', () => {
  const { app, change, kinds } = student();
  change({ place: 'Room 9', price_ils: '30' });
  const view = app.runDailyNow();
  assert.deepStrictEqual([kinds(view)[0], view.proposals.length, view.events.e1.state], ['change', 0, 'saved']);
  assert.match(view.report.notices[0].text, /place is now Room 9, and online\. It was Room 1, and online\. The price is now: ₪30\. It was: Free\./);
  assert.deepStrictEqual(kinds(app.runDailyNow()), ['change']);
});

test('a proposal for an event that changed is closed and the event is unchecked again', () => {
  const { app, world, change } = student({ saved: false });
  app.proposeHold({ eventId: 'e1' });
  change({ start_date: '2027-01-15' });
  const view = app.runDailyNow();
  assert.deepStrictEqual([view.proposals.length, view.events.e1.result, Object.keys(world.holds).length], [0, 'Unchecked again', 0]);
});

test('a cancelled or missing event warns once, and only the student removes the hold', () => {
  for (const csv of [sheet(row({ ...EVENT, status: 'Cancelled' }), other), sheet(other)]) {
    const { app, world, hold, kinds } = student();
    world.csv = csv;
    const view = app.runDailyNow();
    assert.deepStrictEqual(kinds(view), ['cancelled']);
    assert.ok(hold());
    assert.strictEqual(kinds(app.runDailyNow()).length, 1);
    const after = app.undoHold({ eventId: 'e1' });
    assert.deepStrictEqual([hold(), after.report.notices.length, after.events.e1.result], [undefined, 0, 'Hold removed']);
  }
});

test('an unreadable row or an empty list is never taken for a cancelled event', () => {
  for (const csv of [sheet(row({ ...EVENT, start_date: 'soon' }), other), sheet(), null]) {
    const { app, world, kinds } = student();
    world.csv = csv;
    assert.deepStrictEqual(kinds(app.runDailyNow()), []);
  }
});

test('one failing step does not stop the others, and the page and the log name it', () => {
  const { app, world, change, later } = student({ event: { registration_deadline: '2027-01-12' } });
  later('2027-01-06T06:00:00Z');
  world.calendarDown = 99;
  const view = app.runDailyNow();
  assert.deepStrictEqual([...view.report.problems], ['your calendar']);
  assert.strictEqual(view.report.notices.length, 1);
  assert.match(world.rows.at(-1)[2], /couldn’t check your calendar/);
});

test('decisions from before the daily check get their facts, and a change since then still counts', () => {
  const { app, world, change } = student();
  const old = () => world.tabs.Decisions.slice(1).forEach((cells) => { cells.length = 13; });
  world.tabs.Decisions = world.tabs.Decisions.map((cells) => cells.slice(0, 13));
  assert.strictEqual(app.runDailyNow().report.notices.length, 0);
  assert.strictEqual(world.tabs.Decisions[0][13], 'facts');
  assert.match(world.tabs.Decisions[1][13] || world.tabs.Decisions.at(-1)[13], /"when"/);
  old();
  change({ start_date: '2027-01-15' });
  assert.strictEqual(app.runDailyNow().proposals.length, 1);
});

test('an approval that stopped halfway is left alone, and trying again finishes it', () => {
  const { app, world, change, hold } = student();
  change({ start_date: '2027-01-15' });
  const [move] = app.runDailyNow().proposals;
  const { update } = app.Calendar.Events;
  app.Calendar.Events.update = () => { throw new Error('Bad request'); };
  assert.throws(() => app.approveChange({ id: move.id, code: move.code }));
  app.Calendar.Events.update = update;
  change({ start_date: '2027-01-16' });
  const view = app.runDailyNow();
  assert.deepStrictEqual([view.proposals[0].id, view.proposals[0].retry], [move.id, true]);
  app.approveChange({ id: move.id, code: move.code });
  assert.strictEqual(hold().start.dateTime, '2027-01-15T18:00:00');
  assert.strictEqual(app.runDailyNow().proposals.length, 1);
  assert.strictEqual(world.updates, 1);
});

test('without a sheet the timer does nothing', () => {
  const { app, world } = load();
  app.dailyCheck();
  assert.strictEqual(world.rows.length, 0);
});

test('the daily check and the email check have no way to change Calendar or Gmail, and don’t use Gemini', () => {
  for (const name of ['Daily.gs', 'Confirm.gs']) {
    const code = readFileSync('src/student/' + name, 'utf8');
    assert.ok(!/insertHold_|updateHold_|removeHold_|createDraft_|removeDraft_|approve\w+\(|askGemini_|askInTurn_|Events\.(insert|update|patch|remove)|Drafts\./.test(code), name);
  }
});
