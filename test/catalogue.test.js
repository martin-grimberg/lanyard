const { test } = require('node:test');
const assert = require('node:assert');
const { load, row, sheet } = require('./helpers');

const guest = (csv, options) => load({ app: 'guest', csv, ...options });

test('the two starter events load with their source and check date', () => {
  const { app } = guest();
  const events = app.getEvents();
  assert.deepStrictEqual([...events.map((e) => e.id)], ['agent-identity', 'cybertech-2027']);
  assert.ok(events.every((e) => e.sourceUrl.startsWith('https://') && e.checked === 'Sun 27 Dec 2026'));
  assert.strictEqual(events[0].when, 'Thu 14 Jan 2027, 18:00');
  assert.strictEqual(events[0].place, 'Online');
  assert.strictEqual(app.checkCatalogue().length, 1);
});

test('an unconfirmed column is labelled when filled and unknown when empty', () => {
  const { app, plain } = guest();
  const event = plain(app.getEvents()[0]);
  assert.strictEqual(event.price, 'Free');
  assert.deepStrictEqual(event.unconfirmed, ['price_text', 'price_ils']);
  assert.deepStrictEqual(event.unknown, ['end time', 'language', 'level']);

  const odd = guest(sheet(row({ price_text: 'Paid, amount not published', price_ils: '', unconfirmed: 'price_ils; levle' }))).app;
  assert.deepStrictEqual([...odd.getEvents()[0].unknown], ['exact price']);
  assert.match(odd.checkCatalogue()[1], /unknown column "levle"/);
});

test('an unknown time is labelled', () => {
  const event = guest().app.getEvents()[1];
  assert.strictEqual(event.when, 'Mon 25 Jan 2027 to Wed 27 Jan 2027, time not confirmed');
  assert.strictEqual(event.unknown.filter((text) => text === 'start time').length, 1);
});

test('Hebrew, commas, quotes and new lines survive the CSV', () => {
  const title = 'סייבר, "בגובה העיניים"\nלסטודנטים';
  assert.strictEqual(guest(sheet(row({ title }))).app.getEvents()[0].title, title);
});

test('a row without a source, check date, date or field is hidden and reported', () => {
  const bad = [{ source_url: '' }, { source_url: 'javascript:alert(1)' }, { source_url: 'http://example.com/a' }, { checked_on: '' },
    { checked_on: '2027-05-01' }, { start_date: '14/01/2027' }, { start_date: '2027-02-30' }, { fields: 'cooking' }];
  const csv = sheet(row(), ...bad.map((changes, i) => row({ id: 'bad' + i, ...changes })));
  const { app } = guest(csv);
  assert.deepStrictEqual([...app.getEvents().map((e) => e.id)], ['e1']);
  const report = app.checkCatalogue();
  bad.forEach((_, i) => assert.ok(report.some((line) => line.includes('(bad' + i + ') is hidden')), 'bad' + i));
});

test('a repeated id is hidden', () => {
  const { app } = guest(sheet(row(), row({ title: 'Copy' })));
  assert.strictEqual(app.getEvents().length, 1);
  assert.match(app.checkCatalogue()[1], /used twice/);
});

test('a bad optional value is treated as unknown and reported', () => {
  const { app } = guest(sheet(row({ start_time: 'evening', price_ils: 'cheap', area: 'the moon' })));
  const event = app.getEvents()[0];
  assert.match(event.when, /time not confirmed/);
  assert.strictEqual(event.price, 'Price unknown');
  assert.strictEqual(event.priceIls, null);
  assert.match(app.checkCatalogue()[1], /needs a look.*start_time.*price_ils.*area/);
});

test('fields can be written as ids or labels', () => {
  const event = guest(sheet(row({ fields: 'Applied AI; machine-learning, Networks and NOC' }))).app.getEvents()[0];
  assert.deepStrictEqual([...event.fields], ['applied-ai', 'machine-learning', 'networks']);
});

test('registration notes, city names and free-text levels are kept as written', () => {
  const { app } = guest(sheet(row({ status: 'Tickets coming soon', area: 'Haifa', level: 'No coding needed' })));
  const event = app.getEvents()[0];
  assert.deepStrictEqual([event.status, event.area, event.level], ['Tickets coming soon', 'Haifa and the north', 'No coding needed']);
  assert.strictEqual(app.checkCatalogue().length, 1);
});

test('past and cancelled events are hidden, and a running one stays', () => {
  const { app } = guest(sheet(
    row({ id: 'past', start_date: '2026-12-27' }),
    row({ id: 'running', start_date: '2026-12-27', end_date: '2026-12-29' }),
    row({ id: 'cancelled', status: 'Cancelled' })
  ));
  assert.deepStrictEqual([...app.getEvents().map((e) => e.id)], ['running']);
});

test('the sheet is read once in ten minutes', () => {
  const { app, world } = guest();
  app.getEvents();
  app.getEvents();
  assert.strictEqual(world.catalogueReads, 1);
  world.now += 601 * 1000;
  app.getEvents();
  assert.strictEqual(world.catalogueReads, 2);
});

test('an unreachable or private sheet gives a clear message', () => {
  assert.throws(() => guest(null).app.getEvents(), /can’t reach the event list/);
  assert.throws(() => guest('<!DOCTYPE html><title>Sign in</title>').app.getEvents(), /can’t reach the event list/);
});

test('the fictional guest students only use known options', () => {
  const vm = require('node:vm');
  const { app } = guest();
  const unknown = vm.runInContext(`GUEST_STUDENTS.flatMap((s) => [
    ...s.interests.filter((id) => !OPTIONS.fields[id]), ...s.areas.filter((id) => !OPTIONS.areas[id]),
    ...s.languages.filter((id) => !OPTIONS.languages[id]), ...[s.level].filter((id) => !OPTIONS.levels[id]),
    ...[s.budget].filter((id) => !OPTIONS.budgets[id])])`, app);
  assert.strictEqual(unknown.length, 0);
});
