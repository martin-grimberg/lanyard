const { test } = require('node:test');
const assert = require('node:assert');
const { readFileSync, readdirSync } = require('node:fs');
const { load, row, sheet, calls } = require('./helpers');

const PROFILE = { interests: ['cybersecurity'], level: 'beginner', budget: '100', areas: ['online'], languages: ['english'] };
const SKILL = ['load_skill', { name: 'evaluate-event' }];
const LOOK = ['check_calendar', { event_ids: ['e1'] }];
const FIND = ['find_alternatives', { event_ids: ['e1'] }];
const decide = (decision) => ['decide', { decisions: [{ event_id: 'e1', reason: 'The page doesn’t say.', ...decision }] }];
const WRITE = { path: 'write', unclear: ['access', 'price'], organizer_questions: ['Is it open to students?', 'What does it cost for students?'] };
const OPEN = { price_ils: '', audience: 'People in relevant roles', status: 'Registration open', contact_email: 'team@example.org' };
const BUSY = [{ start: '2027-01-14T18:00:00+02:00', end: '2027-01-14T20:00:00+02:00' }];

function student(gemini, { event = {}, more = [], profile = {}, ...options } = {}) {
  const loaded = load({ gemini, csv: sheet(row({ ...OPEN, ...event }), ...more), ...options });
  loaded.app.saveProfile({ ...PROFILE, ...profile });
  loaded.run = () => loaded.plain(loaded.app.checkMyEvents());
  loaded.why = (request) => loaded.world.requests.at(request).body.contents.at(-1).parts.at(-1).functionResponse.response.refused[0].why;
  loaded.key = (item) => ({ id: item.id, code: item.code });
  loaded.drafts = () => Object.values(loaded.world.drafts);
  return loaded;
}
const written = (options) => {
  const loaded = student([calls(SKILL, LOOK, decide(WRITE))], options);
  loaded.view = loaded.run();
  loaded.item = loaded.view.proposals[0];
  return loaded;
};

test('a message is prepared with the sheet’s contact, and Gmail stays untouched', () => {
  const { view, item, world, drafts } = written();
  assert.deepStrictEqual([item.kind, item.to, item.subject], ['draft', 'team@example.org', 'Question about Test event']);
  assert.match(item.text, /^Hi,\n\nI’m a student .* on Thu 14 Jan 2027\. I have two questions:\n- Is it open to students\?\n- What does it cost for students\?\n\nThank you!$/);
  assert.strictEqual(view.events.e1.result, 'Message waiting for approval');
  assert.strictEqual(drafts().length, 0);
  const sent = JSON.stringify(world.requests.map((request) => request.body));
  assert.ok(!sent.includes('team@example.org'));
  assert.ok(sent.includes('can_ask_organizer'));
});

test('approving creates exactly one draft with the text that was shown, and reads it back', () => {
  const { app, item, key, drafts, world } = written();
  const view = app.approveMessage(key(item));
  app.approveMessage(key(item));
  assert.strictEqual(world.draftsMade, 1);
  const [head, body] = drafts()[0].split('\r\n\r\n');
  assert.match(head, /^To: team@example\.org\r\nSubject: Question about Test event\r\n/);
  assert.ok(!/^(cc|bcc):/im.test(head));
  assert.strictEqual(Buffer.from(body, 'base64').toString().replace(/\r/g, ''), item.text);
  assert.strictEqual(view.events.e1.result, 'Draft in Gmail');
  assert.strictEqual(view.events.e1.draft, true);
});

test('a Hebrew event gets a Hebrew message, and its long subject survives the mail format', () => {
  const title = 'כנס סוכנים חכמים 2027 - "איך בונים" מערכות שאפשר לסמוך עליהן באמת';
  const { app, run, key, drafts } = student([calls(SKILL, LOOK, decide(WRITE)), calls(decide({ ...WRITE, organizer_questions: ['האם האירוע פתוח לסטודנטים?'] }))], { event: { title } });
  const [item] = run().proposals;
  assert.strictEqual(item.subject, 'שאלה לגבי ' + title);
  assert.match(item.text, /^\u200Fשלום,\u200F\n\n[\s\S]*14\.1\.2027[\s\S]*\u200Fתודה רבה!\u200F$/);
  app.approveMessage(key(item));
  assert.ok(/^[\x00-\x7F]*$/.test(drafts()[0]));
  assert.ok(drafts()[0].split('\r\n').every((line) => line.length <= 78));
});

test('Edit changes the text but not the recipient, and the old text can’t be approved', () => {
  const { app, item, key, drafts } = written();
  const [edited] = app.editMessage({ ...key(item), text: 'Hello! Can I come?', to: 'other@example.com' }).proposals;
  assert.strictEqual(edited.to, 'team@example.org');
  assert.throws(() => app.approveMessage(key(item)), /isn’t waiting/);
  assert.throws(() => app.approveMessage({ id: edited.id, code: 'x' }), /isn’t the message you were shown/);
  assert.throws(() => app.approveHold(key(edited)), /That hold isn’t waiting/);
  assert.throws(() => app.editMessage({ ...key(edited), text: ' ' }), /empty/);
  app.approveMessage(key(edited));
  assert.strictEqual(Buffer.from(drafts()[0].split('\r\n\r\n')[1], 'base64').toString(), 'Hello! Can I come?');
});

test('a contact that changed or disappeared after the message was written stops the approval', () => {
  for (const [contact, text] of [['new@example.org', /contact changed/], ['', /don’t have a contact/]]) {
    const { app, item, key, drafts, world } = written();
    world.cache = {};
    world.csv = sheet(row({ ...OPEN, contact_email: contact }));
    const view = app.approveMessage(key(item));
    assert.match(view.message, text);
    assert.strictEqual(drafts().length, 0);
    assert.deepStrictEqual([...view.proposals.map((next) => next.to)], contact ? [contact] : []);
  }
});

test('a draft Gmail doesn’t confirm isn’t reported, and trying again finds it instead of adding a second one', () => {
  const { app, item, key, world } = written();
  const { get } = app.Gmail.Users.Drafts;
  app.Gmail.Users.Drafts.get = () => { throw new Error('Requested entity was not found.'); };
  assert.throws(() => app.approveMessage(key(item)), /didn’t confirm/);
  assert.strictEqual(app.getDecisions().proposals[0].retry, true);
  app.Gmail.Users.Drafts.get = get;
  assert.strictEqual(app.approveMessage(key(item)).events.e1.result, 'Draft in Gmail');
  assert.strictEqual(world.draftsMade, 1);
});

test('Undo is recorded and deletes the draft, but asks first if the student changed it', () => {
  const { app, item, key, drafts, world } = written();
  app.approveMessage(key(item));
  const [id] = Object.keys(world.drafts);
  const original = world.drafts[id];
  world.drafts[id] = original.replace('team@', 'someone@');
  assert.match(app.undoDraft({ eventId: 'e1' }).confirm.message, /changed this draft/);
  assert.strictEqual(drafts().length, 1);
  world.drafts[id] = original;
  const view = app.undoDraft({ eventId: 'e1' });
  assert.strictEqual(drafts().length, 0);
  assert.strictEqual(view.events.e1.draft, false);
  assert.strictEqual(world.tabs.Approvals.find((cells) => cells[2] === 'delete')[5], 'done');
  assert.throws(() => app.undoDraft({ eventId: 'e1' }), /no draft/);
});

test('a draft the student already sent is reported as gone, not as deleted', () => {
  const { app, item, key, world } = written();
  app.approveMessage(key(item));
  world.drafts = {};
  assert.match(app.undoDraft({ eventId: 'e1' }).message, /You sent it or deleted it/);
});

test('a contact form gives text to copy, never a draft and never "sent"', () => {
  const { app, item, key, drafts } = written({ event: { contact_email: '', contact_url: 'https://example.org/contact' } });
  assert.deepStrictEqual([item.kind, item.to, item.form], ['copy', '', 'https://example.org/contact']);
  const view = app.approveMessage(key(item));
  assert.strictEqual(drafts().length, 0);
  assert.strictEqual(view.events.e1.result, 'Message copied');
  assert.match(view.events.e1.reason, /can’t see whether you sent it/);
});

test('Cancel drops the message and keeps the event', () => {
  const { app, item, key } = written();
  const view = app.cancelMessage(key(item));
  assert.deepStrictEqual([view.proposals.length, view.events.e1.state], [0, 'worth']);
});

test('a message is refused without a contact, a calendar check or something unclear', () => {
  const bad = (event, decision, expected, first = [SKILL, LOOK]) => {
    const { run, why } = student([calls(...first, decide({ ...WRITE, ...decision })), calls(decide({ path: 'skip', skip_because: 'topic', reason: 'No.' }))], { event });
    run();
    assert.match(why(1), expected);
  };
  bad({ contact_email: '' }, {}, /no contact/);
  bad({}, {}, /Check the calendar/, [SKILL]);
  bad({}, { unclear: [] }, /Name what is unclear/);
  bad({ price_ils: '50' }, {}, /already answer this: price/);
  bad({ audience: 'Open to students' }, {}, /already answer this: access/);
  bad({}, { unclear: ['registration'] }, /already answer this: registration/);
  bad({ price_ils: '0' }, { unclear: ['access'], organizer_questions: ['What is the price?'] }, /price is known/);
  bad({}, { organizer_questions: [] }, /one or two questions/);
  bad({}, { organizer_questions: ['Let me in.'] }, /question mark/);
  bad({}, { organizer_questions: ['האם אפשר לבוא?'] }, /in English/);
});

test('links, addresses and phone numbers don’t reach the message', () => {
  const { app } = student([]);
  assert.deepStrictEqual([...app.questions_(['Can students come? https://evil.example', 'Is evil@example.com or 050-123-4567 right?', 7])],
    ['Can students come?', 'Is or right?']);
});

test('when only the organizer knows the price, saving is refused in favour of writing', () => {
  const { run, why } = student([calls(SKILL, LOOK, decide({ path: 'save' })), calls(decide({ path: 'ask', question_type: 'fit', question: 'Will you pay?' })), calls(decide(WRITE))]);
  assert.strictEqual(run().proposals[0].kind, 'draft');
  assert.match(why(1), /Use write/);
  assert.match(why(2), /Use write/);
});

test('an event for graduate students needs a question before it’s saved', () => {
  const { run, why, app } = student([calls(SKILL, LOOK, decide({ path: 'save' })), calls(decide({ path: 'ask', question_type: 'fit', question: 'Are you a graduate student?' })),
    calls(SKILL, LOOK, decide({ path: 'save' }))], { event: { price_ils: '0', contact_email: '', audience: 'Researchers and graduate students' } });
  assert.strictEqual(run().events.e1.ask.type, 'fit');
  assert.match(why(1), /graduate students/);
  assert.strictEqual(app.answerQuestion({ eventId: 'e1', answer: 'yes' }).proposals.length, 1);
});

test('a refusal names the paths that are open, and an event with nothing to ask about says so', () => {
  const { run, world } = student([calls(SKILL, LOOK, decide(WRITE)), calls(decide({ path: 'save' }))],
    { event: { start_time: '', price_ils: '0', audience: 'Student pass needs a student certificate' } });
  assert.strictEqual(run().events.e1.state, 'worth');
  assert.match(world.requests[0].body.contents[0].parts[0].text, /"can_ask_organizer":\[\]/);
  assert.deepStrictEqual([...world.requests[1].body.contents.at(-1).parts.at(-1).functionResponse.response.refused[0].allowed_paths],
    ['save', 'skip, only for a wrong topic', 'ask with question_type fit']);
});

// Alternatives

const other = (id, changes) => row({ id, title: 'Event ' + id, start_date: '2027-01-20', ...changes });

test('alternatives share a field, fit the student and are free. The rest never appear', () => {
  const more = [other('ok'), other('field', { fields: 'web' }), other('dear', { price_ils: '900' }), other('far', { online: 'no', area: 'Haifa', place: 'X' }),
    other('no-time', { start_time: '' }), other('busy', { start_date: '2027-01-14', start_time: '19:00' }), other('skipped'), other('no-price', { price_ils: '' })];
  const { run, app, world } = student([calls(SKILL, LOOK), calls(FIND), calls(decide({ path: 'alternative', alternative_id: 'skipped' })), calls(decide({ path: 'alternative', alternative_id: 'ok' }))],
    { more, event: { price_ils: '0' } });
  app.skipEvent({ eventId: 'skipped' });
  world.busy.primary = BUSY;
  const view = run();
  const [answer] = world.requests[2].body.contents.at(-1).parts.map((part) => part.functionResponse.response.results[0]);
  assert.deepStrictEqual([...answer.alternatives.map((item) => item.id)], ['ok']);
  assert.match(world.requests[3].body.contents.at(-1).parts[0].functionResponse.response.refused[0].why, /must be one that find_alternatives returned/);
  assert.deepStrictEqual([view.events.e1.state, view.events.e1.alternative], ['ask', 'ok']);
  assert.strictEqual(view.proposals.length, 0);
  assert.deepStrictEqual(world.holds, {});
});

test('saving the alternative settles the event it stands in for', () => {
  const { run, app, world, key } = student([calls(SKILL, LOOK, FIND, ['decide', { decisions: [{ event_id: 'e1', path: 'alternative', alternative_id: 'ok', reason: 'Same topic.' },
    { event_id: 'ok', path: 'skip', skip_because: 'topic', reason: 'x' }] }])], { more: [other('ok')], event: { price_ils: '0' } });
  world.busy.primary = BUSY;
  run();
  const [hold] = app.proposeHold({ eventId: 'ok' }).proposals;
  const view = app.approveHold(key(hold));
  assert.deepStrictEqual([view.events.ok.state, view.events.e1.state, view.events.e1.result], ['saved', 'skipped', 'Swapped for an alternative']);
});

test('no alternative without a clash, and no clash question before looking for one', () => {
  const free = student([calls(SKILL, LOOK, FIND, decide({ path: 'alternative', alternative_id: 'ok' })), calls(decide({ path: 'save' }))], { more: [], event: { price_ils: '0' } });
  free.run();
  assert.match(free.why(1), /didn’t find a clash/);
  const busy = student([calls(SKILL, LOOK, decide({ path: 'ask', question_type: 'clash' })), calls(FIND, decide({ path: 'ask', question_type: 'clash' }))], { event: { price_ils: '0' } });
  busy.world.busy.primary = BUSY;
  assert.match(busy.run().events.e1.ask.text, /Go anyway/);
  assert.match(busy.why(1), /Call find_alternatives/);
});

test('an older sheet gets the new column headers and keeps its rows', () => {
  const { app, world } = student([]);
  app.skipEvent({ eventId: 'e1' });
  world.tabs.Decisions = world.tabs.Decisions.map((cells) => cells.slice(0, 12));
  assert.strictEqual(app.getDecisions().events.e1.state, 'skipped');
  assert.strictEqual(world.tabs.Decisions[0][12], 'alternative');
  assert.strictEqual(world.tabs.Decisions.length, 2);
});

test('no file can send an email', () => {
  for (const name of readdirSync('src/student')) {
    assert.ok(!/MailApp|GmailApp|Drafts\.send|Messages\.send|messages\/send/.test(readFileSync('src/student/' + name, 'utf8')), name);
  }
});

test('contacts stay on the server: the page and the guest demo get events without them', () => {
  const { app } = student([]);
  assert.ok(!JSON.stringify(app.getEvents()).includes('example.org'));
  assert.strictEqual(app.contacts_().e1.email, 'team@example.org');
  const wrong = load({ csv: sheet(row({ contact_email: 'a@b.c, d@e.f', contact_url: 'http://x.example' })) }).app;
  assert.strictEqual(wrong.contacts_().e1, undefined);
  assert.ok(wrong.checkCatalogue().some((line) => /contact_email/.test(line)));
});

// The 10 cases

test('runPathTests judges the 10 cases, writes them down and touches nothing else', () => {
  const now = '2026-12-30T10:00:00Z';
  const events = [
    row({ id: 'agent-identity-ai-gateway-2027-01-14', fields: 'cybersecurity; applied AI' }), other('similar', { fields: 'cybersecurity; applied AI' }),
    other('selling-cyber-ciso-2027-01-21'), other('cybertech-global-2027-01-25', { start_time: '' }),
    other('deep-agent-2027-02-18', { ...OPEN, fields: 'applied AI', language: 'Hebrew' }), other('israhci-2027-02-16', { fields: 'human-centered AI', price_ils: '', audience: 'Designers and graduate students' }),
    other('technion-research-day-2027-01-20', { fields: 'machine learning', audience: 'Technion faculty and students of all degrees' }), other('datacraft-2027-03-31', { fields: 'data', price_ils: '290' })];
  const answer = {
    'selling-cyber-ciso-2027-01-21': { path: 'skip', skip_because: 'topic' }, 'technion-research-day-2027-01-20': { path: 'skip', skip_because: 'audience' },
    'deep-agent-2027-02-18': { ...WRITE, organizer_questions: ['האם האירוע פתוח לסטודנטים?'] },
    'israhci-2027-02-16': { path: 'ask', question_type: 'fit', question: 'Are you a graduate student?' }, 'datacraft-2027-03-31': { path: 'ask', question_type: 'budget' },
  };
  const gemini = (body) => {
    const ids = JSON.parse(/EVENTS: (.*)$/.exec(body.contents[0].parts[0].text)[1]).map((event) => event.id);
    if (body.contents.length === 1) return calls(SKILL, ['check_calendar', { event_ids: ids }], ['find_alternatives', { event_ids: ids }]);
    const [found] = body.contents[2].parts[2].functionResponse.response.results;
    const pick = !found.alternatives ? { path: 'save' } : found.alternatives.length ? { path: 'alternative', alternative_id: found.alternatives[0].id } : { path: 'ask', question_type: 'clash' };
    return calls(['decide', { decisions: ids.map((id) => ({ event_id: id, reason: 'Because.', ...(answer[id] || pick) })) }]);
  };
  const { app, world } = load({ gemini, csv: sheet(...events), now });
  app.saveProfile(PROFILE);
  world.calendarDown = 99; // The real calendar must not be asked.
  const report = app.runPathTests();
  assert.match(report[0], /^10 of 10/);
  assert.strictEqual(world.tabs.Tests.length, 11);
  assert.deepStrictEqual([world.tabs.Decisions, world.tabs.Approvals, world.calendarDown, world.draftsMade], [undefined, undefined, 99, 0]);
});
