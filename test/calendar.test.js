const { test } = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { load, row, sheet } = require('./helpers');

const PROFILE = { interests: ['cybersecurity'], level: 'beginner', budget: '100', areas: ['online'], languages: ['english'] };
const at = (from, to) => ({ start: '2027-01-14T' + from + ':00+02:00', end: '2027-01-14T' + to + ':00+02:00' });

/** A student with a profile and one event, by default on Jan 14 from 18:00 to 20:00. */
function student(event = {}, options = {}) {
  const loaded = load({ csv: sheet(row({ end_time: '20:00', ...event })), ...options });
  loaded.app.saveProfile(PROFILE);
  loaded.check = () => { const { status, note } = loaded.app.checkTime_(loaded.app.slot_(loaded.app.getEvents()[0]), loaded.app.chosenCalendars_()); return [status, note]; };
  loaded.propose = () => loaded.app.proposeHold({ eventId: 'e1' }).proposals[0];
  loaded.key = (hold) => ({ id: hold.id, code: hold.code });
  loaded.live = () => Object.values(loaded.world.holds).filter((hold) => hold.status !== 'cancelled');
  return loaded;
}

test('overlaps clash, and blocks that only touch do not', () => {
  const cases = [[at('18:30', '19:00'), 'clash'], [at('17:00', '18:01'), 'clash'], [at('19:59', '22:00'), 'clash'], [at('10:00', '23:00'), 'clash'],
    [at('16:00', '18:00'), 'free'], [at('20:00', '22:00'), 'free']];
  for (const [block, expected] of cases) {
    const { world, check } = student();
    world.busy.primary = [block];
    assert.strictEqual(check()[0], expected, JSON.stringify(block));
  }
});

test('an event without an end time is checked for 2 hours, and says so', () => {
  const { world, check, propose } = student({ end_time: '' });
  assert.match(check()[1], /free then \(no end time, so I checked 2 hours\)/);
  assert.strictEqual(propose().end, '2027-01-14T20:00');
  world.busy.primary = [at('19:30', '21:00')];
  assert.strictEqual(check()[0], 'clash');
});

test('a time seen only in a listing is checked and labelled', () => {
  const { check, propose } = student({ unconfirmed: 'start_time' });
  assert.match(check()[1], /time not confirmed/);
  assert.match(propose().description, /Time not confirmed by the organizer/);
});

test('no start time or several days is never called free', () => {
  for (const event of [{ start_time: '', end_time: '' }, { end_date: '2027-01-16' }]) {
    const { check, propose, app, key, live } = student(event);
    assert.strictEqual(check()[0], 'unknown');
    assert.ok(!/you’re free then/i.test(check()[1]));
    const hold = propose();
    assert.strictEqual(hold.allDay, true);
    app.approveHold(key(hold));
    const [saved] = live();
    assert.strictEqual(saved.transparency, 'transparent');
    assert.strictEqual(saved.end.date, event.end_date ? '2027-01-17' : '2027-01-15');
  }
});

test('an event that ends after midnight ends the next day', () => {
  assert.strictEqual(student({ start_time: '21:00', end_time: '01:00' }).propose().end, '2027-01-15T01:00');
});

test('a clash in any ticked calendar counts, and in an unticked one it does not', () => {
  const { app, world, check } = student();
  world.calendars.push({ id: 'classes', summary: 'Classes', accessRole: 'owner' }, { id: 'holidays', summary: 'Holidays', accessRole: 'reader' });
  world.busy.classes = [at('18:00', '19:00')];
  assert.deepStrictEqual([...app.getCalendars().filter((c) => c.chosen).map((c) => c.id)], ['primary', 'classes']);
  assert.strictEqual(check()[0], 'clash');
  app.saveCalendars(['primary', 'made-up']);
  assert.strictEqual(check()[0], 'free');
  assert.throws(() => app.saveCalendars([]), /at least one/);
});

test('a calendar that does not answer is retried twice and never means free', () => {
  const { world, check } = student();
  world.calendarDown = 2;
  assert.strictEqual(check()[0], 'free');
  world.calendarDown = 6;
  assert.throws(check, /Service error/);
  world.calendarDown = 0;
  world.busy.primary = 'error';
  assert.throws(check, /did not answer/);
});

test('proposing adds nothing to Calendar. Approving adds exactly the hold that was shown', () => {
  const { app, propose, key, live, world } = student();
  const hold = propose();
  assert.strictEqual(live().length, 0);
  const view = app.approveHold(key(hold));
  const [saved] = live();
  assert.strictEqual(saved.summary, 'Hold: Test event');
  assert.strictEqual(saved.start.dateTime, hold.start + ':00');
  assert.match(saved.description, /register on the event page: https:\/\/example.com\/e1/);
  assert.strictEqual(saved.attendees, undefined);
  assert.strictEqual(view.events.e1.state, 'saved');
  assert.strictEqual(view.proposals.length, 0);
  assert.deepStrictEqual(world.tabs.Approvals[1][5], 'done');
});

test('a double click adds one hold', () => {
  const { app, propose, key, live, world } = student();
  const hold = propose();
  app.approveHold(key(hold));
  app.approveHold(key(hold));
  assert.strictEqual(live().length, 1);
  assert.strictEqual(world.inserts, 1);
});

test('an approval for other details, a replaced hold or a cancelled one is refused', () => {
  const { app, propose, key, live } = student();
  const hold = propose();
  assert.throws(() => app.approveHold({ id: hold.id, code: 'other' }), /isn’t the hold you were shown/);
  const edited = app.editHold({ ...key(hold), date: '2027-01-14', start: '18:30', end: '19:30' }).proposals;
  assert.strictEqual(edited.length, 1);
  assert.strictEqual(edited[0].start, '2027-01-14T18:30');
  assert.throws(() => app.approveHold(key(hold)), /isn’t waiting/);
  app.skipEvent({ eventId: 'e1' });
  assert.throws(() => app.approveHold(key(edited[0])), /isn’t waiting/);
  assert.throws(() => app.approveHold(), /isn’t waiting/);
  assert.strictEqual(live().length, 0);
});

test('an edit must stay on the event’s days and end after it starts', () => {
  const { app, propose, key } = student();
  const hold = key(propose());
  assert.throws(() => app.editHold({ ...hold, date: '2027-01-15', start: '10:00', end: '11:00' }), /day when the event/);
  assert.throws(() => app.editHold({ ...hold, date: '2027-01-14', start: '11:00', end: '10:00' }), /after the start/);
  assert.throws(() => app.editHold({ ...hold, date: '2027-01-14', start: 'x', end: '10:00' }), /start and an end/);
});

test('something new in the calendar stops the approval and asks again', () => {
  const { app, propose, key, live, world } = student();
  const hold = propose();
  world.busy.primary = [at('18:00', '19:00')];
  const view = app.approveHold(key(hold));
  assert.match(view.message, /Nothing was added/);
  assert.strictEqual(live().length, 0);
  assert.strictEqual(view.proposals[0].check, 'clash');
  app.approveHold(key(view.proposals[0]));
  assert.strictEqual(live().length, 1);
});

test('an event that moved after the proposal is not saved at the old time', () => {
  const { app, propose, key, live, world } = student();
  const hold = propose();
  world.cache = {};
  world.csv = sheet(row({ start_time: '19:00', end_time: '21:00' }));
  const view = app.approveHold(key(hold));
  assert.match(view.message, /time changed/);
  assert.strictEqual(live().length, 0);
  assert.strictEqual(view.proposals[0].start, '2027-01-14T19:00');
});

test('a hold that Calendar does not confirm is not reported as saved, and trying again adds no second one', () => {
  const { app, propose, key, live, world } = student();
  const hold = propose();
  const get = app.Calendar.Events.get;
  app.Calendar.Events.get = () => { throw new Error('Not Found'); };
  assert.throws(() => app.approveHold(key(hold)), /didn’t confirm/);
  assert.strictEqual(app.getDecisions().events.e1.state, 'worth');
  assert.strictEqual(app.getDecisions().proposals[0].retry, true);
  app.Calendar.Events.get = get;
  assert.strictEqual(app.approveHold(key(hold)).events.e1.state, 'saved');
  assert.strictEqual(live().length, 1);
  assert.strictEqual(world.inserts, 1);
});

test('Undo is recorded, removes the hold and lets the student save it again', () => {
  const { app, propose, key, live, world } = student();
  app.approveHold(key(propose()));
  const view = app.undoHold({ eventId: 'e1' });
  assert.strictEqual(live().length, 0);
  assert.strictEqual(view.events.e1.state, 'worth');
  const undo = world.tabs.Approvals.find((cells) => cells[2] === 'delete');
  assert.strictEqual(undo[5], 'done');
  assert.throws(() => app.undoHold({ eventId: 'e1' }), /no saved hold/);
  app.approveHold(key(propose()));
  assert.strictEqual(live().length, 1);
});

test('Undo asks first when the student changed the hold', () => {
  const { app, propose, key, live } = student();
  app.approveHold(key(propose()));
  live()[0].start.dateTime = '2027-01-14T17:00:00';
  assert.match(app.undoHold({ eventId: 'e1' }).confirm.message, /You changed this hold/);
  assert.strictEqual(live().length, 1);
  app.undoHold({ eventId: 'e1', sure: true });
  assert.strictEqual(live().length, 0);
});

test('Undo leaves an event alone if Lanyard did not make it', () => {
  const { app, propose, key, live } = student();
  app.approveHold(key(propose()));
  live()[0].extendedProperties = {};
  assert.throws(() => app.undoHold({ eventId: 'e1', sure: true }), /isn’t one of mine/);
  assert.strictEqual(live().length, 1);
});

test('only Decisions.gs can create or delete a hold or a draft, and public functions end without "_"', () => {
  const source = (name) => readFileSync('src/' + name + '.gs', 'utf8');
  for (const name of ['student/Agent', 'student/Code', 'student/Profile', 'student/PathTests', 'shared/Chat', 'shared/Gemini', 'shared/Facts']) {
    assert.ok(!/insertHold_|removeHold_|createDraft_|removeDraft_|Calendar\.Events|Drafts\./.test(source(name)), name);
  }
});
