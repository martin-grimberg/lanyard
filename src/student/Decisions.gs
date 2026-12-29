/**
 * Lanyard, student app: decisions, approvals and the student's own choices.
 *
 * "Decisions" and "Approvals" are tabs in the student's private sheet. A decision
 * row is never changed: the newest row of an event is its current state, so the tab
 * is both the memory and the log. A hold is created or deleted only here, after an
 * approval for that exact action is written to "Approvals".
 */

const DECISIONS = ['time', 'event_id', 'event', 'path', 'reason', 'question_type', 'question', 'answer', 'calendar', 'source', 'skill', 'result'];
const APPROVALS = ['id', 'time', 'action', 'event_id', 'details', 'state'];
const HISTORY_SHOWN = 20;
const CODE_CHECK = 'none (code check)';
const STUDENT = 'none (your choice)';
const knownTabs = {}; // Tabs seen in this run, so each new row doesn't ask again.

/** What each result means on the page. */
const RESULTS = {
  Skipped: 'skipped', Cancelled: 'skipped', 'Waiting for an answer': 'ask', Answered: '', 'Waiting for approval': 'worth',
  'Brought back': 'worth', 'Hold removed': 'worth', 'Saved in Calendar': 'saved',
};

/** Everything the page shows about decisions: one state per event, the proposals waiting for approval and the history. */
function getDecisions() {
  if (!sheetUrl_()) return { events: {}, proposals: [], history: [] };
  const rows = readTab_('Decisions', DECISIONS);
  const events = {};
  Object.values(latest_(rows)).forEach((row) => {
    if (!RESULTS[row.result]) return;
    events[row.event_id] = {
      state: RESULTS[row.result], result: row.result, path: row.path, reason: row.reason, calendar: row.calendar,
      ask: row.result === 'Waiting for an answer' ? { type: row.question_type, text: row.question } : null,
    };
  });
  const proposals = readTab_('Approvals', APPROVALS).filter(open_).map(proposal_);
  return {
    events, proposals,
    history: rows.slice(-HISTORY_SHOWN).reverse().map(({ time, event, path, reason, source, skill, result }) => (
      { time, event, path, reason, source: /^https:\/\//.test(source) ? source : '', skill, result })),
  };
}

/** Builds a hold for the student to look at. Nothing reaches Calendar yet. */
function proposeHold(input) {
  return exclusive_(() => {
    const event = findEvent_(input);
    const row = latest_(readTab_('Decisions', DECISIONS))[event.id];
    if (row && row.result === 'Saved in Calendar') throw new Error('That one is already in your calendar.');
    const check = checkTime_(slot_(event), chosenCalendars_());
    propose_(event, check);
    decide_(event, { path: 'save', reason: 'You asked me to save this one.', calendar: check.note, skill: STUDENT, result: 'Waiting for approval' });
    return getDecisions();
  });
}

/** Changes the time of a proposal. The old proposal stops being valid and a new one takes its place. */
function editHold(input) {
  return exclusive_(() => {
    const old = findProposal_(input, ['waiting']);
    const event = findEvent_({ eventId: old.event_id });
    const { date, start, end } = input;
    const lastDay = event.endDate || event.startDate;
    if (!isDate_(date) || date < event.startDate || date > lastDay) throw new Error('Pick a day when the event is on.');
    if (!time_(start) || !time_(end)) throw new Error('Pick a start and an end time.');
    if (time_(end) <= time_(start)) throw new Error('The end must be after the start.');
    const slot = { start: date + 'T' + time_(start), end: date + 'T' + time_(end), firstDay: date, lastDay: date };
    propose_(event, checkTime_(slot, chosenCalendars_()), slot);
    return getDecisions();
  });
}

/** Records the approval, creates that exact hold, reads it back, and only then says it's saved. */
function approveHold(input) {
  return exclusive_(() => {
    // "approved" means an earlier try stopped halfway. The hold keeps the same id, so trying again is safe.
    const row = findProposal_(input, ['waiting', 'approved', 'done']);
    if (row.state === 'done') return getDecisions();
    const event = findEvent_({ eventId: row.event_id });
    const details = JSON.parse(row.details);
    if (row.state === 'waiting') {
      if (details.eventWhen !== event.when) {
        propose_(event, checkTime_(slot_(event), chosenCalendars_()));
        return { ...getDecisions(), message: 'The event’s time changed since I wrote this, so here’s a new hold. Look at it again.' };
      }
      const slot = details.allDay ? { start: '' } : { start: details.start, end: details.end };
      if (details.check !== 'clash' && checkTime_(slot, chosenCalendars_()).status === 'clash') {
        propose_(event, checkTime_(slot, chosenCalendars_()), details.edited ? { ...slot, firstDay: details.firstDay, lastDay: details.lastDay } : undefined);
        return { ...getDecisions(), message: 'Something new is in your calendar at that time. Nothing was added. Still want it?' };
      }
      setState_(row, 'approved');
    }
    insertHold_(row.id, details);
    setState_(row, 'done');
    decide_(event, { path: 'save', reason: 'You approved it: ' + details.whenText + '.', calendar: details.note, skill: STUDENT, result: 'Saved in Calendar' });
    return { ...getDecisions(), done: { eventId: event.id, title: event.title, whenText: details.whenText, url: event.sourceUrl } };
  });
}

/** Undo. The press is recorded as the approval to delete that one hold. Asks first if the student changed the hold. */
function undoHold(input) {
  return exclusive_(() => {
    const event = findEvent_(input);
    const row = readTab_('Approvals', APPROVALS).filter((item) => (
      item.event_id === event.id && item.action === 'create' && item.state === 'done')).pop();
    if (!row) throw new Error('I have no saved hold for that event.');
    const hold = readHold_(row.id);
    if (hold && !sameHold_(hold, JSON.parse(row.details)) && input.sure !== true) {
      return { ...getDecisions(), confirm: { eventId: event.id, message: 'You changed this hold in Google Calendar. Delete it anyway?' } };
    }
    const undo = { id: newId_(), time: now_(), action: 'delete', event_id: event.id, details: JSON.stringify({ hold: row.id }), state: 'approved' };
    addRow_('Approvals', APPROVALS, undo);
    removeHold_(row.id);
    setState_(findRow_(undo.id), 'done');
    setState_(row, 'undone');
    decide_(event, { path: 'save', reason: hold ? 'You took the hold out of your calendar.' : 'The hold was already gone from your calendar.',
      skill: STUDENT, result: 'Hold removed' });
    return getDecisions();
  });
}

/** The student's own "no", from a badge or from Cancel on a hold. */
function skipEvent(input) {
  return exclusive_(() => {
    const event = findEvent_(input);
    const row = latest_(readTab_('Decisions', DECISIONS))[event.id];
    if (row && row.result === 'Saved in Calendar') throw new Error('It’s in your calendar. Undo the hold first.');
    closeProposals_(event.id, 'cancelled');
    decide_(event, { path: 'skip', reason: 'You said no, so I won’t bring it up again.', skill: STUDENT, result: 'Cancelled' });
    return getDecisions();
  });
}

/** Undo for a skipped event. The agent won't decide it again. */
function bringBack(input) {
  return exclusive_(() => {
    const event = findEvent_(input);
    const row = latest_(readTab_('Decisions', DECISIONS))[event.id];
    if (!row || RESULTS[row.result] !== 'skipped') throw new Error('That one isn’t skipped.');
    decide_(event, { path: 'save', reason: 'Fine, your call. It’s back on the list.', skill: STUDENT, result: 'Brought back' });
    return getDecisions();
  });
}

// Helpers. Callers hold the student's lock.

/** One change at a time for each student, so two open tabs can't act on the same proposal. */
function exclusive_(work) {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(10000)) throw new Error('I’m still working on your last request. Give me a moment.');
  try {
    if (!sheetUrl_()) throw new Error('Fill in your profile first.');
    return work();
  } finally {
    lock.releaseLock();
  }
}

function findEvent_(input) {
  const event = getEvents().find((item) => item.id === String((input || {}).eventId));
  if (!event) throw new Error('That event isn’t in the list any more.');
  return event;
}

/** Writes the exact hold for the student to approve. An older open proposal for the event stops being valid. */
function propose_(event, check, chosenSlot) {
  closeProposals_(event.id, 'replaced');
  const slot = chosenSlot || slot_(event);
  const allDay = !slot.start;
  const clean = (text) => String(text).replace(/[<>]/g, ''); // Calendar shows descriptions as HTML.
  const unsure = (...names) => (names.some((name) => event.unconfirmed.includes(name)) ? ' (not confirmed)' : '');
  const details = {
    title: 'Hold: ' + event.title, allDay, start: slot.start || '', end: slot.end || '', firstDay: slot.firstDay, lastDay: slot.lastDay,
    whenText: allDay ? dayText_(slot.firstDay) + (slot.lastDay !== slot.firstDay ? ' to ' + dayText_(slot.lastDay) : '') + ', all day'
      : dayText_(slot.start.slice(0, 10)) + ', ' + slot.start.slice(11) + ' to ' + slot.end.slice(11),
    place: event.place === 'Place unknown' ? '' : clean(event.place), url: event.sourceUrl,
    description: [
      'You still need to register on the event page: ' + event.sourceUrl,
      event.deadline && 'Register by: ' + event.deadline + unsure('registration_deadline'),
      'Price: ' + clean(event.price).replace(/^Price unknown$/, 'unknown') + unsure('price_text', 'price_ils'),
      allDay && 'Time not confirmed for one slot, so this is an all-day note.',
      !allDay && !chosenSlot && slot.timeDoubt && 'Time not confirmed by the organizer.',
      !allDay && !chosenSlot && slot.guessedEnd && 'The page gives no end time, so this blocks ' + DEFAULT_HOURS + ' hours.',
      'Event details checked on ' + event.checked + '. Hold created by Lanyard after your approval.',
    ].filter(Boolean).join('\n'),
    check: check.status, note: check.note, eventWhen: event.when, edited: Boolean(chosenSlot),
  };
  addRow_('Approvals', APPROVALS, {
    id: newId_(), time: now_(), action: 'create', event_id: event.id, details: JSON.stringify(details), state: 'waiting',
  });
}

/** What the page shows. `code` ties an approval to these exact details. */
function proposal_(row) {
  const details = JSON.parse(row.details);
  return {
    id: row.id, code: code_(row.details), eventId: row.event_id, title: details.title, whenText: details.whenText, allDay: details.allDay,
    start: details.start, end: details.end, firstDay: details.firstDay, lastDay: details.lastDay,
    place: details.place, description: details.description, check: details.check, note: details.note, retry: row.state === 'approved',
  };
}

function findProposal_(input, states) {
  const row = findRow_(String((input || {}).id));
  if (!row || row.action !== 'create' || !states.includes(row.state)) throw new Error('That hold isn’t waiting for you any more. Refresh the page.');
  if (code_(row.details) !== input.code) throw new Error('This isn’t the hold you were shown, so I stopped. Refresh the page and look again.');
  return row;
}

function open_(row) {
  return row.action === 'create' && (row.state === 'waiting' || row.state === 'approved');
}

function closeProposals_(eventId, state) {
  readTab_('Approvals', APPROVALS).filter((row) => row.event_id === eventId && open_(row)).forEach((row) => {
    // An approval that stopped halfway may already have a hold behind it. Take that out first.
    if (row.state === 'approved') removeHold_(row.id);
    setState_(row, state);
  });
}

function decide_(event, { path, reason, questionType = '', question = '', answer = '', calendar = '', skill, result }) {
  addRow_('Decisions', DECISIONS, {
    time: now_(), event_id: event.id, event: event.title, path, reason, question_type: questionType, question, answer, calendar,
    source: event.sourceUrl, skill, result,
  });
}

/** The newest row of each event. */
function latest_(rows) {
  const latest = {};
  rows.forEach((row) => { latest[row.event_id] = row; });
  return latest;
}

function findRow_(id) {
  return readTab_('Approvals', APPROVALS).find((row) => row.id === id);
}

function setState_(row, state) {
  Sheets.Spreadsheets.Values.update({ values: [[state]] }, sheetId_(), 'Approvals!F' + row.line, { valueInputOption: 'RAW' });
}

/** Rows as objects, with their line in the sheet. A tab that doesn't exist yet has no rows. */
function readTab_(tab, columns) {
  try {
    const values = Sheets.Spreadsheets.Values.get(sheetId_(), tabRange_(tab, columns)).values || [];
    return values.map((cells, i) => {
      const row = { line: i + 1 };
      columns.forEach((name, at) => { row[name] = String(cells[at] || ''); });
      return row;
    }).slice(1).filter((row) => row.event_id);
  } catch (error) {
    if (/unable to parse range/i.test(error.message)) return [];
    throw error;
  }
}

function addRow_(tab, columns, row) {
  ensureTab_(tab, columns);
  Sheets.Spreadsheets.Values.append({ values: [columns.map((name) => row[name])] }, sheetId_(), tabRange_(tab, columns),
    { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' });
}

/** Adds a tab, with its header row, to the student's sheet if it isn't there yet. */
function ensureTab_(title, header) {
  const id = sheetId_();
  if (knownTabs[id + title]) return;
  knownTabs[id + title] = true;
  const tabs = Sheets.Spreadsheets.get(id, { fields: 'sheets.properties.title' }).sheets;
  if (tabs.some((tab) => tab.properties.title === title)) return;
  Sheets.Spreadsheets.batchUpdate({ requests: [{ addSheet: { properties: { title } } }] }, id);
  if (header) Sheets.Spreadsheets.Values.update({ values: [header] }, id, title + '!A1', { valueInputOption: 'RAW' });
}

function tabRange_(tab, columns) {
  return tab + '!A:' + String.fromCharCode(64 + columns.length);
}

function now_() {
  return Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd HH:mm');
}

function newId_() {
  return Utilities.getUuid().replace(/-/g, '');
}

function code_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8));
}
