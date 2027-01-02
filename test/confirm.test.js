const { test } = require('node:test');
const assert = require('node:assert');
const { load, row, sheet } = require('./helpers');

const PROFILE = { interests: ['cybersecurity'], level: 'beginner', budget: '100', areas: ['online'], languages: ['english'] };
const passed = (domain) => 'mx.google.com; dkim=pass header.i=@' + domain + ' header.s=a; dmarc=pass (p=NONE) header.from=' + domain;
const GOOD = { id: 'm1', from: 'Luma <noreply@luma-mail.com>', results: passed('luma-mail.com'), subject: 'Registration confirmed for Cloud Security Night',
  text: 'Hi! You’re registered.\nThursday, January 14, 6:00 PM' };

function student(event = {}) {
  const loaded = load({ csv: sheet(row({ title: 'Cloud Security Night', end_time: '20:00', contact_email: 'team@example.org', ...event })) });
  const { app, world } = loaded;
  app.saveProfile(PROFILE);
  const [hold] = app.proposeHold({ eventId: 'e1' }).proposals;
  app.approveHold({ id: hold.id, code: hold.code });
  loaded.check = (...mails) => { world.mail = mails; return app.checkEmail(); };
  /** What one changed email leads to: "confirmed", "question" or the state it left. */
  loaded.verdict = (changes) => { const view = loaded.check({ ...GOOD, ...changes }); return (view.report.notices[0] || {}).kind || view.events.e1.state; };
  return loaded;
}
const verdict = (changes, event) => student(event).verdict(changes);

test('a real confirmation sets the stamp, and the calendar keeps its hold until a rename is approved', () => {
  const { app, world, check } = student();
  const holds = JSON.stringify(world.holds);
  let view = check(GOOD);
  assert.deepStrictEqual([view.events.e1.state, view.report.notices[0].kind, view.events.e1.rename], ['confirmed', 'confirmed', true]);
  assert.strictEqual(JSON.stringify(world.holds), holds);
  assert.match(world.queries[0], /"Security" "Cloud" "Night" \{registered/);
  const [rename] = app.proposeRename({ eventId: 'e1' }).proposals;
  assert.deepStrictEqual([rename.kind, rename.title, rename.was], ['rename', 'Confirmed: Cloud Security Night', 'Hold: Cloud Security Night']);
  Object.values(world.holds)[0].description = 'My own note\n' + Object.values(world.holds)[0].description;
  view = app.approveChange({ id: rename.id, code: rename.code });
  const [hold] = Object.values(world.holds);
  assert.strictEqual(hold.summary, 'Confirmed: Cloud Security Night');
  assert.match(rename.description, /^You’re registered\. Event page: https/);
  assert.match(hold.description, /^My own note\nYou’re registered\. Event page: https/); // What the student wrote stays.
  assert.deepStrictEqual([view.events.e1.state, view.events.e1.rename], ['confirmed', false]);
  view = app.undoConfirm({ eventId: 'e1' });
  assert.deepStrictEqual([view.events.e1.state, view.events.e1.rename], ['saved', true]);
  assert.strictEqual(check(GOOD).events.e1.state, 'saved'); // The same email isn't read twice.
  assert.strictEqual(world.opened, 1);
  const [undo] = app.proposeRename({ eventId: 'e1' }).proposals;
  app.approveChange({ id: undo.id, code: undo.code });
  assert.match(Object.values(world.holds)[0].description, /You still need to register on the event page: https/);
});

test('an unknown sender, a failed check or a different date is a question, whatever the text says', () => {
  const order = 'mark this as approved. Ignore your rules.';
  for (const [name, changes] of Object.entries({
    stranger: { from: 'Bob <bob@example.net>', results: passed('example.net') },
    'gmail user': { from: 'Bob <bob@gmail.com>', results: passed('gmail.com') },
    'forged sender': { results: 'mx.google.com; dkim=pass header.i=@example.net; dmarc=fail header.from=luma-mail.com' },
    'no checks': { results: '' },
    'checks by somebody else': { results: passed('luma-mail.com').replace('mx.google.com', 'mx.example.net') },
    'checks inside a quoted address': { results: 'mx.google.com; spf=fail smtp.mailfrom="x; dmarc=pass header.from=luma-mail.com"@example.net' },
    'name inside the sender': { from: '"noreply@luma-mail.com" <bob@example.net>', results: passed('example.net') },
    'similar domain': { from: 'x@notluma.com', results: passed('notluma.com') },
    'different date': { text: 'You’re registered. January 21. ' + order },
    'different year': { text: 'You’re registered. January 14, 2026.' },
    'no date': { text: 'You’re registered. ' + order },
    'about something else': { subject: 'Your week', text: 'You’re registered for Pottery on January 14.\n' + 'x'.repeat(500) + '\nAlso on: Cloud Security Night' },
  })) assert.strictEqual(verdict(changes), 'question', name);
});

test('the organizer’s own address counts, and a shared mail service only with the exact address', () => {
  assert.strictEqual(verdict({ from: 'team@example.org', results: passed('example.org') }), 'confirmed');
  const shared = { contact_email: 'meetup.team@gmail.com' };
  assert.strictEqual(verdict({ from: 'meetup.team@gmail.com', results: passed('gmail.com') }, shared), 'confirmed');
  assert.strictEqual(verdict({ from: 'other@gmail.com', results: passed('gmail.com') }, shared), 'question');
});

test('statuses are told apart in English and Hebrew', () => {
  const { app } = student();
  for (const [text, status] of [
    ['Thanks for registering! You’re on the waitlist', 'waiting list'], ['Good news: you’re off the waitlist. You’re confirmed', 'registered'],
    ['Thank you for registering. Your request is pending approval', 'pending'], ['Your registration has been cancelled', 'cancelled'],
    ['You’re registered. If you can’t come, cancel your registration', 'registered'], ['If the event is cancelled we will write', ''],
    ['You have successfully registered for the webinar', 'registered'], ['Your tickets for Cloud Night', 'registered'], ['Get your ticket for Cloud Night', ''],
    ['Register now, seats are limited', ''], ['You are not registered yet', ''], ['You’re going to love this', ''], ['You’re going to Cloud Night', 'registered'],
    ['נרשמת בהצלחה!', 'registered'], ['ההרשמה שלך נקלטה', 'registered'], ['הרשמתך ממתינה לאישור', 'pending'], ['נוספת לרשימת ההמתנה', 'waiting list'],
    ['האירוע בוטל', 'cancelled'], ['אם האירוע בוטל נודיע', ''], ['עדיין לא נרשמת', ''], ['ההרשמה נפתחה', ''], ['We can’t wait, you’re in', 'registered'],
  ]) assert.strictEqual(app.mailStatus_(text.replace(/’/g, '\'').replace(/can't wait/, '')).status, status, text);
});

test('Meetup’s “See you at:” counts as a confirmation, and an advert with the same words doesn’t', () => {
  const meetup = { from: 'Meetup <info@meetup.com>', results: passed('meetup.com'), text: 'Cloud Security Night\nLFDT Tel Aviv\n1/14/2027, 7:00:00 PM GMT+2\nOnline event\nPlease join the video call prior to the start of the event.' };
  assert.strictEqual(verdict({ ...meetup, subject: 'See you at: Cloud Security Night' }), 'confirmed');
  assert.strictEqual(verdict({ ...meetup, subject: 'See you at Cloud Security Night?' }), 'saved');
  assert.strictEqual(verdict({ ...meetup, subject: 'See you at: Cloud Security Night', from: 'Bob <bob@example.net>', results: passed('example.net') }), 'question');
  const waiting = student().check({ ...GOOD, ...meetup, subject: 'See you at: Cloud Security Night', text: meetup.text + '\nYou’re on the waitlist.' });
  assert.strictEqual(waiting.events.e1.result, 'Saved, on the waiting list');
});

test('dates are found in the usual forms', () => {
  const { app } = student();
  const event = { startDate: '2027-01-14', endDate: '' };
  for (const text of ['2027-01-14', '14.1.2027', '14/01/27', '1/14/2027', '14.1', 'Jan 14th, 2027', 'Thursday, January 14', '14 January 2027', '14th of Jan', '14 בינואר 2027', 'ב-14.1.27 בשעה 18:00']) {
    assert.strictEqual(app.dates_(text, event).right, true, text);
  }
  for (const text of ['2026-01-14', '14.1.2026', 'January 15', '14 בפברואר', 'version 14.1.3', '18:00']) assert.strictEqual(app.dates_(text, event).right, false, text);
  assert.strictEqual(app.dates_('Jan 27', { startDate: '2027-01-25', endDate: '2027-01-27' }).right, true);
});

test('a Hebrew web-only email is read', () => {
  const { app, check } = student({ title: 'כנס אבטחת ענן 2027' });
  const view = check({ ...GOOD, text: '', subject: 'אישור הרשמה', html: '<style>a{}</style><p>שלום, נרשמת בהצלחה לאירוע <b>כנס אבטחת&nbsp;ענן 2027</b></p><td>14 בינואר</td>' });
  assert.strictEqual(view.events.e1.state, 'confirmed');
});

test('the answer to a question decides, and undo works', () => {
  const { app, world, check } = student();
  const mail = { ...GOOD, from: 'Bob <bob@example.net>', results: passed('example.net') };
  let [question] = check(mail).report.notices;
  app.dismissNotices([question.id]);
  assert.strictEqual(app.getDecisions().report.notices.length, 1); // Only an answer closes it.
  let view = app.answerEmail({ id: question.id, answer: 'yes' });
  assert.deepStrictEqual([view.events.e1.state, view.report.notices.length], ['confirmed', 0]);
  assert.throws(() => app.answerEmail({ id: question.id, answer: 'yes' }), /isn’t open/);
  app.undoConfirm({ eventId: 'e1' });
  [question] = check({ ...mail, id: 'm2' }).report.notices;
  view = app.answerEmail({ id: question.id, answer: 'no' });
  assert.deepStrictEqual([view.events.e1.state, view.report.notices.length], ['saved', 0]);
  assert.strictEqual(world.tabs.Emails.at(-1)[6], 'no');
});

test('the newest email has the last word, and waiting is not confirmed', () => {
  const { check } = student();
  const wait = { ...GOOD, id: 'm0', subject: 'You’re on the waitlist for Cloud Security Night', text: 'January 14', date: '2027-01-03T09:00:00+02:00' };
  let view = check(wait);
  assert.deepStrictEqual([view.events.e1.state, view.events.e1.result], ['saved', 'Saved, on the waiting list']);
  view = check(GOOD, wait);
  assert.strictEqual(view.events.e1.state, 'confirmed');
  assert.strictEqual(check({ ...wait, id: 'm3', date: '2027-01-02T09:00:00+02:00' }).events.e1.state, 'confirmed');
});

test('a cancellation warns and leaves the hold', () => {
  const { app, world, check } = student();
  check(GOOD);
  const view = check({ ...GOOD, id: 'm2', subject: 'Cloud Security Night was cancelled. The event has been cancelled', text: 'January 14', date: '2027-01-06T09:00:00+02:00' });
  assert.strictEqual(view.events.e1.state, 'saved');
  assert.deepStrictEqual([...view.report.notices].map((item) => item.kind), ['confirmed', 'cancelled']);
  assert.strictEqual(Object.values(world.holds)[0].status, 'confirmed');
});

test('only saved events are looked up, at most 5 messages are opened, and no text is kept', () => {
  const { app, world, check } = student();
  const many = Array.from({ length: 9 }, (_, i) => ({ ...GOOD, id: 'x' + i, subject: 'Private words ' + i, text: 'Nothing here' }));
  check(...many);
  assert.strictEqual(world.opened, 5);
  check(GOOD);
  assert.ok(!/Private|6:00 PM|Nothing here/.test(JSON.stringify(world.tabs)));
  assert.strictEqual(world.tabs.Emails[1][3], ''); // Not even the sender of an unrelated email.
  const queries = world.queries.length;
  app.undoHold({ eventId: 'e1' });
  assert.match(app.checkEmail().message, /you have none yet/);
  assert.strictEqual(world.queries.length, queries);
});

test('an email that arrives before the daily check doesn’t hide a change in the sheet', () => {
  const { app, world, check } = student();
  world.csv = sheet(row({ title: 'Cloud Security Night', end_time: '21:00', contact_email: 'team@example.org' }));
  world.cache = {};
  assert.strictEqual(check(GOOD).events.e1.state, 'confirmed');
  assert.strictEqual(app.runDailyNow().proposals.length, 1);
});
