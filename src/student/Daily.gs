/**
 * Lanyard, student app: the daily check and its report.
 *
 * It runs from a timer around 08:00 with the page closed, or from "Run now". Everything
 * here is exact, so it doesn't use Gemini. It only reads Calendar and Gmail: a moved event
 * becomes a proposal that waits for the student, and nothing here can change a hold or
 * write a draft. What it finds goes to the "Notices" tab, which the page shows as
 * "Since your last visit".
 */

const NOTICES = ['id', 'time', 'event_id', 'event', 'kind', 'key', 'text', 'state', 'message_id', 'until'];
/** Kinds of notice where only the newest one matters. */
const ONE_AT_A_TIME = ['deadline', 'soon', 'clash', 'cancelled', 'question', 'back'];
const LAST_CHECK_KEY = 'LAST_CHECK';
const DAYS_AHEAD = 7;
const RUN_LIMIT_MS = 4 * 60 * 1000; // Google stops a run after 6 minutes.
const CLOSED = /^(registration )?(closed|sold out|full)$/i;
/** Undecided or waiting for the student. When an important fact changes, the agent looks again. */
const REJUDGED = ['Waiting for approval', 'Waiting for an answer', 'Message waiting for approval', 'Alternative offered'];

/** The daily timer calls this, as the student who turned it on. */
function dailyCheck() {
  if (!sheetUrl_()) return; // The student binned their sheet, so there is nothing to check.
  exclusive_(() => daily_('daily check'), 60 * 1000);
}

/** The same check from the page. */
function runDailyNow() {
  return exclusive_(() => {
    const message = daily_('check from the page');
    return { ...getDecisions(), message };
  });
}

/** Hides notices the student has read. A question goes away only with an answer. */
function dismissNotices(ids) {
  return exclusive_(() => {
    readTab_('Notices', NOTICES).filter((row) => Array.isArray(ids) && ids.includes(row.id) && row.state === 'new' && row.kind !== 'question')
      .forEach((row) => setNotice_(row, 'seen'));
    return getDecisions();
  });
}

/** Runs every step. One that fails doesn't stop the others, and both the log and the page say so. */
function daily_(source) {
  const until = Date.now() + RUN_LIMIT_MS;
  const problems = [];
  const step = (name, work) => {
    try {
      return work();
    } catch (error) {
      console.error(name + ' failed: ' + error.message);
      problems.push(name);
      return 0;
    }
  };
  const list = step('the event list', () => {
    CacheService.getScriptCache().remove(CATALOGUE_CACHE_KEY); // Compare with the sheet as it is now.
    const found = readCatalogue_(catalogueCsv_());
    if (!found.events.length) throw new Error('No usable events.'); // An empty list must not look like 20 cancelled events.
    return found;
  });
  const found = {};
  if (list) {
    found.deadlines = step('deadlines', () => checkDeadlines_());
    found.changes = step('changes', () => checkChanges_(list));
  }
  found.clashes = step('your calendar', () => checkClashes_());
  if (list) {
    found.emails = step('your email', () => checkConfirmations_(until));
    found.fresh = step('new events', () => countNew_());
  }
  const parts = [[found.deadlines, 'date coming up', 'dates coming up'], [found.changes, 'change', 'changes'], [found.clashes, 'clash', 'clashes'],
    [found.emails, 'email about your events', 'emails about your events'], [found.fresh, 'event to check', 'events to check']]
    .filter(([count]) => count).map(([count, one, many]) => count + ' ' + (count === 1 ? one : many));
  const summary = (parts.length ? 'Found: ' + parts.join(', ') + '.' : problems.length ? '' : 'Nothing new.')
    + (problems.length ? ' I couldn’t check ' + problems.join(', ') + '.' : '');
  PropertiesService.getUserProperties().setProperty(LAST_CHECK_KEY, JSON.stringify({ time: now_(), problems }));
  appendLog_(source, summary.trim());
  return summary.trim();
}

/** What the page shows since the last visit. Notices about days that are over are left out. */
function report_() {
  const { time = '', problems = [] } = JSON.parse(PropertiesService.getUserProperties().getProperty(LAST_CHECK_KEY) || '{}');
  const today = today_();
  return {
    last: time, problems,
    notices: readTab_('Notices', NOTICES).filter((row) => row.state === 'new' && (!row.until || row.until >= today))
      .map((row) => ({ id: row.id, eventId: row.event_id, event: row.event, kind: row.kind, text: row.text, messageId: row.message_id })),
  };
}

/** Registration that closes, and saved events that start, within 7 days. One reminder in the last week and one the day before. */
function checkDeadlines_() {
  const latest = latest_(readTab_('Decisions', DECISIONS));
  const today = today_();
  const soon = (date) => date >= today && date <= addDays_(today, DAYS_AHEAD);
  const key = (date) => date + (date <= addDays_(today, 1) ? ' last day' : ' last week');
  let count = 0;
  getEvents().forEach((event) => {
    const row = latest[event.id];
    if (!row || !['worth', 'ask', 'saved', 'confirmed'].includes(RESULTS[row.result])) return;
    const { deadlineDate } = event;
    if (deadlineDate && soon(deadlineDate) && row.result !== CONFIRMED && !CLOSED.test(event.status)) {
      count += addNotice_(event, 'deadline', key(deadlineDate), 'Registration closes on ' + event.deadline
        + (event.unconfirmed.includes('registration_deadline') ? ' (not confirmed).' : '.'), { until: deadlineDate });
    }
    if (hasHold_(row) && soon(event.startDate)) {
      count += addNotice_(event, 'soon', key(event.startDate), 'It’s on ' + event.when + '. ' + event.place + '.'
        + (row.result === CONFIRMED ? '' : ' Register on the event page if you haven’t yet.'), { until: event.startDate });
    }
  });
  return count;
}

/** Compares every decided event with the facts of its last decision. */
function checkChanges_({ events, hidden }) {
  const today = today_();
  const profile = getProfile();
  const approvals = readTab_('Approvals', APPROVALS);
  let count = 0;
  let failed = null;
  Object.values(latest_(readTab_('Decisions', DECISIONS))).forEach((row) => {
    // An approval that stopped halfway belongs to the student. Its event waits until they finish it.
    if (row.result === REOPENED) { stillOpen_(events.find((item) => item.id === row.event_id), row); return; }
    if (!RESULTS[row.result] || approvals.some((item) => item.event_id === row.event_id && open_(item) && item.state === 'approved')) return;
    try {
      const event = events.find((item) => item.id === row.event_id);
      count += event && !isCancelled_(event) ? changed_(event, row, approvals, profile, today)
        : hidden.includes(row.event_id) ? 0 : cancelled_(event, row, approvals, today);
    } catch (error) {
      failed = error;
    }
  });
  if (failed) throw failed;
  return count;
}

/** An event that waits for a new look can change again. Its badge and its unread notice must say how it is now. */
function stillOpen_(event, row) {
  const before = readFacts_(row);
  if (!event || !before) return;
  const text = Object.values(changes_(before, JSON.parse(facts_(event)), event)).join(' ');
  if (!text) return;
  decide_(event, { path: row.path, reason: text, skill: DAILY, result: REOPENED });
  const unread = readTab_('Notices', NOTICES).filter((item) => item.event_id === event.id && item.state === 'new' && ['back', 'change'].includes(item.kind));
  if (!unread.length) return; // The student already knows it waits for a new look.
  unread.forEach((item) => setNotice_(item, 'replaced'));
  addNotice_(event, 'back', '', 'This one is waiting for a new look. ' + text);
}

/** A cancelled event, or one that left the list before its day. */
function cancelled_(event, row, approvals, today) {
  closeProposals_(row.event_id, 'event is off');
  if (!hasHold_(row)) return 0;
  const hold = currentHold_(row.event_id, approvals);
  const lastDay = event ? event.endDate || event.startDate : hold ? hold.details.lastDay : '';
  if (!lastDay || lastDay < today) return 0;
  return addNotice_(eventOf_(row), 'cancelled', event ? 'cancelled' : 'gone', event
    ? 'It’s cancelled' + (event.unconfirmed.includes('status') ? ' (not confirmed). ' : '. ') + 'Your hold is still in your calendar.'
    : 'It’s not in my list any more, so it may be cancelled. Look at its page. Your hold is still in your calendar.', { until: lastDay });
}

/** Handles one event that is still on. Returns 1 when there was something to tell. */
function changed_(event, row, approvals, profile, today) {
  if ((event.endDate || event.startDate) < today) {
    closeProposals_(event.id, 'event is over');
    return 0;
  }
  const now = JSON.parse(facts_(event));
  const saved = hasHold_(row);
  let before = readFacts_(row);
  if (!before) {
    // A decision from before the daily check kept no facts. A hold still remembers the time.
    const hold = saved && currentHold_(event.id, approvals);
    if (!hold || hold.details.eventWhen === event.when) {
      Sheets.Spreadsheets.Values.update({ values: [[facts_(event)]] }, sheetId_(), 'Decisions!N' + row.line, { valueInputOption: 'RAW' });
      return 0;
    }
    before = { ...now, when: hold.details.eventWhen };
  }
  const changes = changes_(before, now, event);

  if (RESULTS[row.result] === 'skipped') {
    const back = returns_(before, now);
    if (!back.length || (row.skill === CODE_CHECK && profile && factSkip_(event, profile))) return 0;
    const reason = 'I skipped this one, but something changed. ' + back.map((name) => changes[name]).join(' ');
    decide_(event, { path: row.path, reason, skill: DAILY, result: REOPENED });
    return addNotice_(event, 'back', '', reason);
  }
  if (!Object.keys(changes).length) return 0;
  const text = Object.values(changes).join(' ');
  if (saved) {
    const moved = changes.when && proposeMove_(event, row);
    if (changes.when) settleNotices_(event.id, ['moved']); // An older move is out of date now.
    carry_(event, row, { reason: text, skill: DAILY, facts: facts_(event) });
    return addNotice_(event, moved ? 'moved' : 'change', '', text + (moved ? ' I can move your hold if you say yes.' : ''));
  }
  if (REJUDGED.includes(row.result) && (changes.when || changes.price || changes.status || changes.audience)) {
    closeProposals_(event.id, 'replaced');
    decide_(event, { path: row.path, reason: text, skill: DAILY, result: REOPENED });
    return addNotice_(event, 'change', '', text + ' I’ll look at it again when you press “Check my events”.');
  }
  carry_(event, row, { reason: text, skill: DAILY, facts: facts_(event) });
  const wrote = row.result === 'Draft in Gmail' || row.result === 'Message copied';
  return addNotice_(event, 'change', '', text + (wrote && changes.when ? ' The message you have still says the old date.' : ''));
}

/** What changed, as one sentence for each fact. */
function changes_(before, now, event) {
  const label = (...columns) => (columns.some((name) => event.unconfirmed.includes(name)) ? ' (not confirmed)' : '');
  const same = (name) => String(before[name] || '').trim().toLowerCase() === String(now[name] || '').trim().toLowerCase();
  const changes = {};
  if (!same('when')) changes.when = 'It moved from ' + before.when + ' to ' + now.when + label('start_date', 'end_date', 'start_time', 'end_time') + '.';
  if (!same('place')) changes.place = 'The place is now ' + now.place + label('place', 'area') + '. It was ' + before.place + '.';
  if (!same('price') || before.priceIls !== now.priceIls) changes.price = 'The price is now: ' + now.price + label('price_text', 'price_ils') + '. It was: ' + before.price + '.';
  if (!same('audience')) changes.audience = now.audience ? 'It’s now for: ' + now.audience + label('audience') + '.' : 'The page doesn’t say who it’s for any more.';
  if (!same('status')) changes.status = now.status ? 'Registration now says: ' + now.status + label('status') + '.' : 'The page says nothing about registration any more.';
  if (!same('deadlineDate')) changes.deadline = now.deadlineDate ? 'You can now register until ' + event.deadline + label('registration_deadline') + '.' : 'The registration deadline is gone from the page.';
  return changes;
}

/** Which changes bring a skipped event back. Anything else, such as a new room, doesn't. */
function returns_(before, now) {
  const same = (name) => String(before[name] || '').trim().toLowerCase() === String(now[name] || '').trim().toLowerCase();
  return [
    !same('when') && 'when',
    before.priceIls !== null && now.priceIls !== null && now.priceIls < before.priceIls && 'price',
    !same('audience') && 'audience',
    CLOSED.test(before.status) && !CLOSED.test(now.status) && 'status',
  ].filter(Boolean);
}

/** Something new in the calendar at the time of a hold. A clash the student already accepted isn't news. */
function checkClashes_() {
  const approvals = readTab_('Approvals', APPROVALS);
  const saved = Object.values(latest_(readTab_('Decisions', DECISIONS))).filter(hasHold_)
    .map((row) => ({ row, hold: currentHold_(row.event_id, approvals) }))
    .filter(({ hold }) => hold && hold.details.start > local_(Date.now()) && hold.details.check !== 'clash');
  if (!saved.length) return 0;
  const calendars = chosenCalendars_();
  return saved.reduce((count, { row, hold }) => {
    const { start, end, whenText } = hold.details;
    if (checkTime_({ start, end }, calendars, busyExcept_(hold.row.id)).status !== 'clash') return count;
    return count + addNotice_(eventOf_(row), 'clash', start, 'You now have something else in your calendar on ' + whenText + '. The hold is still there.', { until: start.slice(0, 10) });
  }, 0);
}

/** Events in the student's fields that nobody has judged yet. */
function countNew_() {
  const profile = getProfile();
  if (!profile) return 0;
  const latest = latest_(readTab_('Decisions', DECISIONS));
  return getEvents().filter((event) => event.fields.some((id) => profile.interests.includes(id)) && isOpen_(latest[event.id], event, profile)).length;
}

/** Writes a notice and returns 1, or 0 when the student already got this one. An empty key is always new. */
function addNotice_(event, kind, key, text, { messageId = '', until = '' } = {}) {
  const rows = readTab_('Notices', NOTICES).filter((row) => row.event_id === event.id && row.kind === kind);
  if (key && rows.some((row) => row.key === key)) return 0;
  if (ONE_AT_A_TIME.includes(kind)) rows.filter((row) => row.state === 'new').forEach((row) => setNotice_(row, 'replaced'));
  addRow_('Notices', NOTICES, {
    id: newId_(), time: now_(), event_id: event.id, event: event.title, kind, key, text, state: 'new', message_id: messageId, until,
  });
  return 1;
}

function setNotice_(row, state) {
  Sheets.Spreadsheets.Values.update({ values: [[state]] }, sheetId_(), 'Notices!H' + row.line, { valueInputOption: 'RAW' });
}

/** Notices about a hold make no sense once the hold is gone, and a move that was answered needs no reminder. */
function settleNotices_(eventId, kinds = ['soon', 'change', 'moved', 'clash', 'cancelled', 'confirmed', 'question']) {
  readTab_('Notices', NOTICES).filter((row) => row.event_id === eventId && row.state === 'new' && kinds.includes(row.kind))
    .forEach((row) => setNotice_(row, 'settled'));
}

function readFacts_(row) {
  try {
    return JSON.parse(row.facts);
  } catch (error) {
    return null; // An older row, or one the student edited by hand.
  }
}
