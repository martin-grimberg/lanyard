/**
 * Lanyard, student app: decisions, approvals and the student's own choices.
 *
 * "Decisions" and "Approvals" are tabs in the student's private sheet. A decision
 * row is never changed: the newest row of an event is its current state, so the tab
 * is both the memory and the log. A hold or a Gmail draft is created, changed or deleted
 * only here, after an approval for that exact action is written to "Approvals".
 */

const DECISIONS = ['time', 'event_id', 'event', 'path', 'reason', 'question_type', 'question', 'answer', 'calendar', 'source', 'skill', 'result', 'alternative', 'facts'];
const APPROVALS = ['id', 'time', 'action', 'event_id', 'details', 'state', 'draft_id'];
/** What an approval row can be waiting for: a new hold, a change to one, a Gmail draft or a text to copy into a contact form. */
const HOLD = ['create'];
const CHANGE = ['update'];
const MESSAGE = ['draft', 'copy'];
const HISTORY_SHOWN = 20;
const CODE_CHECK = 'none (code check)';
const STUDENT = 'none (your choice)';
const DAILY = 'none (daily check)';
const REOPENED = 'Unchecked again';
const SAVED = 'Saved in Calendar';
const CONFIRMED = 'Confirmed';
const NOT_REGISTERED = 'You still need to register on the event page: ';
const REGISTERED = 'You’re registered. Event page: ';
const knownTabs = {}; // Tabs seen in this run, so each new row doesn't ask again.

/** What each result means on the page. */
const RESULTS = {
  Skipped: 'skipped', Cancelled: 'skipped', 'Waiting for an answer': 'ask', Answered: '', 'Waiting for approval': 'worth',
  'Brought back': 'worth', 'Hold removed': 'worth', 'Saved in Calendar': 'saved',
  'Message waiting for approval': 'worth', 'Draft in Gmail': 'worth', 'Message copied': 'worth', 'Message cancelled': 'worth', 'Draft removed': 'worth',
  'Alternative offered': 'ask', 'Swapped for an alternative': 'skipped',
  [CONFIRMED]: 'confirmed', 'Saved, waiting for the organizer': 'saved', 'Saved, on the waiting list': 'saved', [REOPENED]: '',
};

/** Everything the page shows about decisions: one state per event, the proposals waiting for approval, the daily report and the history. */
function getDecisions() {
  if (!sheetUrl_()) return { events: {}, proposals: [], history: [], report: { last: '', problems: [], notices: [] } };
  const rows = readTab_('Decisions', DECISIONS);
  const approvals = readTab_('Approvals', APPROVALS);
  const events = {};
  Object.values(latest_(rows)).forEach((row) => {
    if (!RESULTS[row.result] && row.result !== REOPENED) return;
    const hold = hasHold_(row) && currentHold_(row.event_id, approvals);
    events[row.event_id] = {
      state: RESULTS[row.result], result: row.result, path: row.path, reason: row.reason, calendar: row.calendar,
      ask: row.result === 'Waiting for an answer' ? { type: row.question_type, text: row.question } : null,
      alternative: row.result === 'Alternative offered' ? row.alternative : '',
      draft: approvals.some((item) => item.event_id === row.event_id && item.action === 'draft' && item.state === 'done'),
      rename: Boolean(hold) && hold.details.title !== holdTitle_({ title: row.event }, row),
    };
  });
  const proposals = approvals.filter(open_).map(proposal_);
  return {
    events, proposals, report: report_(),
    history: rows.slice(-HISTORY_SHOWN).reverse().map(({ time, event, path, reason, source, skill, result }) => (
      { time, event, path, reason, source: /^https:\/\//.test(source) ? source : '', skill, result })),
  };
}

/** Builds a hold for the student to look at. Nothing reaches Calendar yet. */
function proposeHold(input) {
  return exclusive_(() => {
    const event = findEvent_(input);
    const row = latest_(readTab_('Decisions', DECISIONS))[event.id];
    if (hasHold_(row)) throw new Error('That one is already in your calendar.');
    const check = checkTime_(slot_(event), chosenCalendars_());
    propose_(event, check);
    decide_(event, { path: 'save', reason: 'You asked me to save this one.', calendar: check.note, skill: STUDENT, result: 'Waiting for approval' });
    return getDecisions();
  });
}

/** Changes the time of a proposal. The old proposal stops being valid and a new one takes its place. */
function editHold(input) {
  return exclusive_(() => {
    const old = findProposal_(input, ['waiting'], HOLD);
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
    const row = findProposal_(input, ['waiting', 'approved', 'done'], HOLD);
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
    decide_(event, { path: 'save', reason: 'You approved it: ' + details.whenText + '.', calendar: details.note, skill: STUDENT, result: SAVED,
      facts: JSON.stringify({ ...JSON.parse(facts_(event)), when: details.eventWhen }) });
    // The events this one stands in for are settled too.
    Object.values(latest_(readTab_('Decisions', DECISIONS))).filter((item) => item.result === 'Alternative offered' && item.alternative === event.id)
      .forEach((item) => decide_({ id: item.event_id, title: item.event, sourceUrl: item.source },
        { path: 'alternative', reason: 'You took ' + event.title + ' instead.', skill: STUDENT, result: 'Swapped for an alternative' }));
    return { ...getDecisions(), done: { eventId: event.id, title: event.title, whenText: details.whenText, url: event.sourceUrl } };
  });
}

/** Undo. The press is recorded as the approval to delete that one hold. Asks first if the student changed the hold. */
function undoHold(input) {
  return exclusive_(() => {
    const last = latest_(readTab_('Decisions', DECISIONS))[String((input || {}).eventId)];
    if (!last) throw new Error('I have no saved hold for that event.');
    const event = eventOf_(last); // A cancelled event isn't in the list any more, but its hold can still go.
    const current = currentHold_(event.id, readTab_('Approvals', APPROVALS));
    if (!current) throw new Error('I have no saved hold for that event.');
    const { row } = current;
    const hold = readHold_(row.id);
    if (hold && !sameHold_(hold, current.details) && input.sure !== true) {
      return { ...getDecisions(), confirm: { eventId: event.id, message: 'You changed this hold in Google Calendar. Delete it anyway?' } };
    }
    const undo = { id: newId_(), time: now_(), action: 'delete', event_id: event.id, details: JSON.stringify({ hold: row.id }), state: 'approved' };
    addRow_('Approvals', APPROVALS, undo);
    removeHold_(row.id);
    setState_(findRow_(undo.id), 'done');
    setState_(row, 'undone');
    closeProposals_(event.id, 'cancelled');
    settleNotices_(event.id);
    decide_(event, { path: 'save', reason: hold ? 'You took the hold out of your calendar.' : 'The hold was already gone from your calendar.',
      skill: STUDENT, result: 'Hold removed' });
    return getDecisions();
  });
}

/** Offers to put "Confirmed" in the name of a hold, or to take it out again. */
function proposeRename(input) {
  return exclusive_(() => {
    const event = findEvent_(input);
    const row = latest_(readTab_('Decisions', DECISIONS))[event.id];
    const current = hasHold_(row) && currentHold_(event.id, readTab_('Approvals', APPROVALS));
    if (!current) throw new Error('I have no saved hold for that event.');
    const title = holdTitle_(event, row);
    if (title === current.details.title) throw new Error('The hold already has that name.');
    closeProposals_(event.id, 'replaced');
    addProposal_('update', event.id, { ...current.details, change: 'rename', title, description: registerNote_(current.details.description, title), hold: current.row.id, was: current.details.title });
    return getDecisions();
  });
}

/** Records the approval, then moves or renames that one hold and reads it back. */
function approveChange(input) {
  return exclusive_(() => {
    const row = findProposal_(input, ['waiting', 'approved', 'done'], CHANGE);
    if (row.state === 'done') return getDecisions();
    const event = findEvent_({ eventId: row.event_id });
    const last = latest_(readTab_('Decisions', DECISIONS))[event.id];
    const details = JSON.parse(row.details);
    const hold = readHold_(details.hold);
    if (!hold) {
      closeProposals_(event.id, 'cancelled');
      decide_(event, { path: 'save', reason: 'The hold was already gone from your calendar.', skill: STUDENT, result: 'Hold removed' });
      return { ...getDecisions(), message: 'That hold isn’t in your calendar any more, so there’s nothing to change.' };
    }
    if (row.state === 'waiting' && details.change === 'move') {
      const again = (message) => { proposeMove_(event, last); return { ...getDecisions(), message }; };
      if (details.eventWhen !== event.when) return again('The event’s time changed again, so here’s the newest one. Look at it once more.');
      const slot = details.allDay ? { start: '' } : { start: details.start, end: details.end };
      if (details.check !== 'clash' && checkTime_(slot, chosenCalendars_(), busyExcept_(details.hold)).status === 'clash') {
        return again('Something new is in your calendar at that time. I haven’t moved anything. Still want it?');
      }
      const current = currentHold_(event.id, readTab_('Approvals', APPROVALS));
      if (!details.changedByYou && !sameHold_(hold, current.details)) return again('You changed this hold in Google Calendar. I haven’t moved it. Look again.');
    }
    if (row.state === 'waiting') setState_(row, 'approved');
    updateHold_(details.hold, details);
    setState_(row, 'done');
    const moved = details.change === 'move';
    if (moved) settleNotices_(event.id, ['moved']);
    carry_(event, last, { reason: moved ? 'You approved the new time: ' + details.whenText + '.' : 'You approved the new name of the hold.',
      ...(moved && { calendar: details.note }), skill: STUDENT });
    return { ...getDecisions(), done: { kind: details.change, eventId: event.id, title: event.title, whenText: details.whenText, name: details.title } };
  });
}

/** The student's "no" to a change. The hold stays as it is. */
function cancelChange(input) {
  return exclusive_(() => {
    const row = findProposal_(input, ['waiting', 'approved'], CHANGE);
    const event = findEvent_({ eventId: row.event_id });
    closeProposals_(event.id, 'cancelled');
    settleNotices_(event.id, ['moved']);
    carry_(event, latest_(readTab_('Decisions', DECISIONS))[event.id], { reason: 'You left the hold as it was.', skill: STUDENT });
    return getDecisions();
  });
}

/** Changes the text of a message. The recipient and subject stay. The old text stops being valid. */
function editMessage(input) {
  return exclusive_(() => {
    const old = findProposal_(input, ['waiting'], MESSAGE);
    const text = String(input.text || '').replace(/\r/g, '').trim();
    if (!text) throw new Error('The message is empty.');
    if (text.length > MAX_MAIL) throw new Error('That’s too long. Keep it under ' + MAX_MAIL + ' characters.');
    closeProposals_(old.event_id, 'replaced');
    addProposal_(old.action, old.event_id, { ...JSON.parse(old.details), text, edited: true });
    return getDecisions();
  });
}

/**
 * Records the approval, then creates that exact draft in Gmail and reads it back. Nothing is ever sent.
 * For a contact form there is nothing to create: the page copied the text, and this only records it.
 */
function approveMessage(input) {
  return exclusive_(() => {
    const row = findProposal_(input, ['waiting', 'approved', 'done'], MESSAGE);
    if (row.state === 'done') return getDecisions();
    const event = findEvent_({ eventId: row.event_id });
    const details = JSON.parse(row.details);
    const contact = contacts_()[event.id];
    if (!contact || (row.action === 'draft' ? contact.email !== details.to : contact.url !== details.form)) {
      closeProposals_(event.id, 'replaced');
      if (contact) proposeMessage_(event, details.questions, contact);
      else decide_(event, { path: 'write', reason: 'The organizer’s contact is gone from my list.', skill: CODE_CHECK, result: 'Message cancelled' });
      return { ...getDecisions(), message: contact ? 'The organizer’s contact changed, so I wrote the message again. Look at it once more.'
        : 'I don’t have a contact for this event any more, so I stopped. Nothing was written.' };
    }
    if (row.state === 'waiting' && details.eventWhen !== event.when) {
      proposeMessage_(event, details.questions, contact);
      return { ...getDecisions(), message: 'The event’s time changed since I wrote this, so here’s a new message. Look at it again.' };
    }
    let draftId = '';
    if (row.action === 'draft') {
      // "approved" means an earlier try stopped halfway, so its draft may already be there.
      if (row.state === 'approved') draftId = findDraft_(row.id, details);
      else setState_(row, 'approved');
      draftId = draftId || createDraft_(row.id, details);
      const draft = readDraft_(draftId);
      if (!draft || !sameDraft_(draft, details)) {
        throw new Error('Gmail didn’t confirm the draft, so I won’t say it’s there. Look in your drafts, or try again.');
      }
    }
    setState_(row, 'done', draftId);
    decide_(event, { path: 'write', skill: STUDENT, ...(draftId
      ? { reason: 'You approved the draft to ' + details.to + '. You send it from Gmail.', result: 'Draft in Gmail' }
      : { reason: 'You copied the message for the organizer’s contact page. I can’t see whether you sent it.', result: 'Message copied' }) });
    return { ...getDecisions(), done: { kind: row.action, eventId: event.id, title: event.title, to: details.to, url: details.form } };
  });
}

/** Drops a message. The event itself stays on the list. */
function cancelMessage(input) {
  return exclusive_(() => {
    const event = findEvent_({ eventId: findProposal_(input, ['waiting', 'approved'], MESSAGE).event_id });
    closeProposals_(event.id, 'cancelled');
    decide_(event, { path: 'write', reason: 'You didn’t want to write to the organizer.', skill: STUDENT, result: 'Message cancelled' });
    return getDecisions();
  });
}

/** Undo for a draft. Recorded as the approval to delete that one draft. Asks first if the student changed it. */
function undoDraft(input) {
  return exclusive_(() => {
    const event = findEvent_(input);
    const row = readTab_('Approvals', APPROVALS).filter((item) => (
      item.event_id === event.id && item.action === 'draft' && item.state === 'done')).pop();
    if (!row) throw new Error('I have no draft for that event.');
    const draft = readDraft_(row.draft_id);
    if (draft && !sameDraft_(draft, JSON.parse(row.details)) && input.sure !== true) {
      return { ...getDecisions(), confirm: { kind: 'draft', eventId: event.id, message: 'You changed this draft in Gmail. Delete it anyway?' } };
    }
    if (draft) {
      const undo = { id: newId_(), time: now_(), action: 'delete', event_id: event.id, details: JSON.stringify({ draft: row.draft_id }), state: 'approved', draft_id: '' };
      addRow_('Approvals', APPROVALS, undo);
      removeDraft_(row.draft_id);
      setState_(findRow_(undo.id), 'done');
    }
    setState_(row, 'undone', row.draft_id);
    // A hold for the same event keeps its own state.
    const latest = latest_(readTab_('Decisions', DECISIONS))[event.id];
    const reason = draft ? 'You took the draft out of Gmail.' : 'The draft was already gone from Gmail. You sent it or deleted it.';
    if (latest.result === 'Draft in Gmail') decide_(event, { path: 'write', reason, skill: STUDENT, result: 'Draft removed' });
    return { ...getDecisions(), message: reason };
  });
}

/** The student's own "no", from a badge or from Cancel on a hold. */
function skipEvent(input) {
  return exclusive_(() => {
    const event = findEvent_(input);
    const row = latest_(readTab_('Decisions', DECISIONS))[event.id];
    if (hasHold_(row)) throw new Error('It’s in your calendar. Undo the hold first.');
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
function exclusive_(work, patience = 10000) {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(patience)) throw new Error('I’m still working on your last request. Give me a moment.');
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

/** The event of a decision, also when it has left the list. */
function eventOf_(row) {
  return allEvents_().find((event) => event.id === row.event_id) || { id: row.event_id, title: row.event, sourceUrl: row.source };
}

/** Every readable event in the sheet, also past and cancelled ones. */
function allEvents_() {
  return readCatalogue_(catalogueCsv_()).events;
}

/** The facts a decision was based on. The daily check compares them with the sheet. */
function facts_(event) {
  const { when, startDate, endDate, place, price, priceIls, audience, status, deadlineDate } = event;
  return when ? JSON.stringify({ when, lastDay: endDate || startDate, place, price, priceIls, audience, status, deadlineDate }) : '';
}

function hasHold_(row) {
  return Boolean(row) && ['saved', 'confirmed'].includes(RESULTS[row.result]);
}

/** The newest hold of an event as { row, details }: the approval that created it, and what the last approval says it looks like. */
function currentHold_(eventId, approvals) {
  const row = approvals.filter((item) => item.event_id === eventId && item.action === 'create' && item.state === 'done').pop();
  if (!row) return null;
  const changes = approvals.filter((item) => item.event_id === eventId && item.action === 'update' && item.state === 'done')
    .map((item) => JSON.parse(item.details)).filter((details) => details.hold === row.id);
  return { row, details: changes.pop() || JSON.parse(row.details) };
}

function holdTitle_(event, row) {
  return (row && row.result === CONFIRMED ? 'Confirmed: ' : 'Hold: ') + event.title;
}

/** The line about registration follows the name of the hold. Anything else in the notes stays. */
function registerNote_(notes, title) {
  return title.startsWith('Confirmed: ') ? String(notes || '').replace(NOT_REGISTERED, REGISTERED) : String(notes || '').replace(REGISTERED, NOT_REGISTERED);
}

/**
 * A new row for something that changed around a decision, while the decision itself stays the same. It keeps the facts
 * the decision was based on, so a change in the sheet isn't missed because an email arrived first.
 */
function carry_(event, row, changes) {
  decide_(event, {
    path: row.path, reason: row.reason, questionType: row.question_type, question: row.question, answer: row.answer, calendar: row.calendar,
    alternative: row.alternative, skill: row.skill, result: row.result, facts: row.facts, ...changes,
  });
}

/** Writes the exact new time of a hold for the student to approve. Returns false when the hold is already right. */
function proposeMove_(event, row) {
  const current = currentHold_(event.id, readTab_('Approvals', APPROVALS));
  const slot = slot_(event);
  const details = holdDetails_(event, checkTime_(slot, chosenCalendars_(), busyExcept_(current.row.id)));
  const same = (name) => details[name] === current.details[name];
  if (['allDay', 'start', 'end', 'firstDay', 'lastDay'].every(same)) {
    closeProposals_(event.id, 'replaced'); // It moved back before the student answered.
    return false;
  }
  const hold = readHold_(current.row.id);
  if (!hold) return false;
  closeProposals_(event.id, 'replaced');
  addProposal_('update', event.id, { ...details, title: current.details.title, description: registerNote_(details.description, current.details.title), change: 'move', hold: current.row.id, was: current.details.whenText,
    changedByYou: !sameHold_(hold, current.details) });
  return true;
}

/** Writes the exact hold for the student to approve. An older open proposal for the event stops being valid. */
function propose_(event, check, chosenSlot) {
  closeProposals_(event.id, 'replaced');
  addProposal_('create', event.id, holdDetails_(event, check, chosenSlot));
}

function holdDetails_(event, check, chosenSlot) {
  const slot = chosenSlot || slot_(event);
  const allDay = !slot.start;
  const clean = (text) => String(text).replace(/[<>]/g, ''); // Calendar shows descriptions as HTML.
  const unsure = (...names) => (names.some((name) => event.unconfirmed.includes(name)) ? ' (not confirmed)' : '');
  return {
    title: 'Hold: ' + event.title, allDay, start: slot.start || '', end: slot.end || '', firstDay: slot.firstDay, lastDay: slot.lastDay,
    whenText: allDay ? dayText_(slot.firstDay) + (slot.lastDay !== slot.firstDay ? ' to ' + dayText_(slot.lastDay) : '') + ', all day'
      : dayText_(slot.start.slice(0, 10)) + ', ' + slot.start.slice(11) + ' to ' + slot.end.slice(11),
    place: event.place === 'Place unknown' ? '' : clean(event.place), url: event.sourceUrl,
    description: [
      NOT_REGISTERED + event.sourceUrl,
      event.deadline && 'Register by: ' + event.deadline + unsure('registration_deadline'),
      'Price: ' + clean(event.price).replace(/^Price unknown$/, 'unknown') + unsure('price_text', 'price_ils'),
      allDay && 'Time not confirmed for one slot, so this is an all-day note.',
      !allDay && !chosenSlot && slot.timeDoubt && 'Time not confirmed by the organizer.',
      !allDay && !chosenSlot && slot.guessedEnd && 'The page gives no end time, so this blocks ' + DEFAULT_HOURS + ' hours.',
      'Event details checked on ' + event.checked + '. Hold created by Lanyard after your approval.',
    ].filter(Boolean).join('\n'),
    check: check.status, note: check.note, eventWhen: event.when, edited: Boolean(chosenSlot),
  };
}

/** Writes the exact message for the student to approve. An email address wins over a contact form. */
function proposeMessage_(event, questions, contact) {
  closeProposals_(event.id, 'replaced');
  addProposal_(contact.email ? 'draft' : 'copy', event.id, {
    ...message_(event, questions), to: contact.email, form: contact.email ? '' : contact.url, questions, eventWhen: event.when,
  });
}

function addProposal_(action, eventId, details) {
  addRow_('Approvals', APPROVALS, {
    id: newId_(), time: now_(), action, event_id: eventId, details: JSON.stringify(details), state: 'waiting', draft_id: '',
  });
}

/** What the page shows. `code` ties an approval to these exact details. */
function proposal_(row) {
  const details = JSON.parse(row.details);
  if (MESSAGE.includes(row.action)) {
    const { to, form, subject, text } = details;
    return { kind: row.action, id: row.id, code: code_(row.details), eventId: row.event_id, to, form, subject, text, retry: row.state === 'approved' };
  }
  return {
    kind: details.change || 'hold', was: details.was || '', changedByYou: Boolean(details.changedByYou), id: row.id, code: code_(row.details), eventId: row.event_id, title: details.title, whenText: details.whenText, allDay: details.allDay,
    start: details.start, end: details.end, firstDay: details.firstDay, lastDay: details.lastDay,
    place: details.place, description: details.description, check: details.check, note: details.note, retry: row.state === 'approved',
  };
}

function findProposal_(input, states, actions) {
  const thing = actions === MESSAGE ? 'message' : 'hold';
  const row = findRow_(String((input || {}).id));
  if (!row || !actions.includes(row.action) || !states.includes(row.state)) throw new Error('That ' + thing + ' isn’t waiting for you any more. Refresh the page.');
  if (code_(row.details) !== input.code) throw new Error('This isn’t the ' + thing + ' you were shown, so I stopped. Refresh the page and look again.');
  return row;
}

function open_(row) {
  return [...HOLD, ...CHANGE, ...MESSAGE].includes(row.action) && (row.state === 'waiting' || row.state === 'approved');
}

function closeProposals_(eventId, state) {
  readTab_('Approvals', APPROVALS).filter((row) => row.event_id === eventId && open_(row)).forEach((row) => {
    // An approval that stopped halfway may already have a hold or a draft behind it. Take that out first.
    if (row.state === 'approved' && row.action === 'create') removeHold_(row.id);
    if (row.state === 'approved' && row.action === 'update') {
      // The change may have reached the calendar before it stopped. Then it counts as done.
      const details = JSON.parse(row.details);
      const hold = readHold_(details.hold);
      if (hold && (details.change === 'rename' ? hold.summary === details.title : sameHold_(hold, details))) {
        setState_(row, 'done');
        return;
      }
    }
    if (row.state === 'approved' && row.action === 'draft') {
      const draftId = findDraft_(row.id, JSON.parse(row.details));
      if (draftId) removeDraft_(draftId);
    }
    setState_(row, state);
  });
}

function decide_(event, { path, reason, questionType = '', question = '', answer = '', calendar = '', alternative = '', skill, result, facts = facts_(event) }) {
  addRow_('Decisions', DECISIONS, {
    time: now_(), event_id: event.id, event: event.title, path, reason, question_type: questionType, question, answer, calendar,
    source: event.sourceUrl, skill, result, alternative, facts,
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

function setState_(row, state, draftId = '') {
  Sheets.Spreadsheets.Values.update({ values: [[state, draftId]] }, sheetId_(), 'Approvals!F' + row.line + ':G' + row.line, { valueInputOption: 'RAW' });
}

/** Rows as objects, with their line in the sheet. A tab that doesn't exist yet has no rows. */
function readTab_(tab, columns) {
  try {
    const values = Sheets.Spreadsheets.Values.get(sheetId_(), tabRange_(tab, columns)).values || [];
    // A sheet from an earlier version of the app gets the headers of the new columns.
    if (values.length && values[0].length < columns.length) {
      Sheets.Spreadsheets.Values.update({ values: [columns] }, sheetId_(), tab + '!A1', { valueInputOption: 'RAW' });
    }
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
