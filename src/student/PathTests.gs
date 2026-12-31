/**
 * Lanyard, student app: the 10 test cases for the five paths.
 *
 * Run runPathTests from the Apps Script editor. It uses the real Gemini and the real
 * event sheet with fictional students and a made-up calendar. Results go to the "Tests"
 * tab of your private sheet. It never touches Calendar, Gmail or your decisions.
 */

const TESTS = ['time', 'case', 'event_id', 'student', 'expected', 'got', 'match', 'reason', 'detail', 'steps'];
const ALL_AREAS = ['tel-aviv', 'center', 'north', 'online'];
const CLASS_ON_JAN_14 = ['2027-01-14T18:00', '2027-01-14T21:00'];
const BUSY_ALL_SPRING = ['2027-01-01T00:00', '2027-06-30T23:00'];

/** Students and their cases. The events of one student are judged together, as in the app. */
const PATH_TESTS = [{
  student: 'Learns security, free events only, no classes', profile: { interests: ['cybersecurity', 'applied-ai'], budget: '0' },
  cases: { 1: ['agent-identity-ai-gateway-2027-01-14', 'save'], 7: ['selling-cyber-ciso-2027-01-21', 'skip'], 8: ['cybertech-global-2027-01-25', 'save'] },
}, {
  student: 'Class on Jan 14 at 18:00', profile: { interests: ['cybersecurity', 'applied-ai'], budget: '0' }, busy: [CLASS_ON_JAN_14],
  cases: { 2: ['agent-identity-ai-gateway-2027-01-14', 'alternative'] },
}, {
  student: 'Busy at every other event too', profile: { interests: ['cybersecurity', 'applied-ai'], budget: '0' }, busy: [BUSY_ALL_SPRING],
  cases: { 3: ['agent-identity-ai-gateway-2027-01-14', 'ask: clash'] },
}, {
  student: 'Into AI and people, studies outside the Technion', profile: { interests: ['applied-ai', 'human-centered-ai', 'machine-learning'], budget: '500' },
  answers: { 'technion-research-day-2027-01-20': { question: 'Do you study or work at the Technion?', answer: 'no' } },
  cases: { 4: ['deep-agent-2027-02-18', 'write'], 9: ['israhci-2027-02-16', 'ask: fit'], 10: ['technion-research-day-2027-01-20', 'skip'] },
}, {
  student: 'Into data, budget not sure', profile: { interests: ['data', 'data-science'], budget: 'unknown' },
  cases: { 5: ['datacraft-2027-03-31', 'ask: budget'] },
}, {
  student: 'Into data, up to ₪100', profile: { interests: ['data', 'data-science'], budget: '100' },
  cases: { 6: ['datacraft-2027-03-31', 'skip'] },
}];

function runPathTests() {
  return exclusive_(() => {
    const rows = PATH_TESTS.flatMap(testStudent_).sort((a, b) => a.case - b.case);
    rows.forEach((row) => addRow_('Tests', TESTS, row));
    const passed = rows.filter((row) => row.match === 'yes').length;
    const report = [passed + ' of ' + rows.length + ' followed the expected path.',
      ...rows.map((row) => row.case + '. ' + row.event_id + ': expected ' + row.expected + ', got ' + row.got + (row.match === 'yes' ? '' : '  <-- different'))];
    console.log(report.join('\n'));
    return report;
  });
}

/** Judges one student's cases and returns a row for each. A problem is written down as a result, never hidden. */
function testStudent_({ student, profile, busy = [], answers = {}, cases }) {
  const full = { level: 'beginner', areas: ALL_AREAS, languages: ['hebrew', 'english'], ...profile };
  const blocks = busy.map(([from, to]) => [instant_(from), instant_(to)]);
  const got = {};
  const events = [];
  const upcoming = getEvents();
  Object.values(cases).forEach(([id]) => {
    const event = upcoming.find((item) => item.id === id);
    const reason = event && factSkip_(event, full);
    if (!event) got[id] = { path: 'not run', reason: 'The event is over or no longer in the sheet.' };
    else if (reason) got[id] = { path: 'skip', reason, detail: 'decided by code' };
    else events.push(event);
  });
  const run = newRun_({
    profile: full, answers, events, calendars: ['made-up'], busy: () => blocks,
    keep: (event, decision, { reason, questions, contact }) => {
      const { path } = decision;
      got[event.id] = {
        path: path === 'ask' ? 'ask: ' + decision.question_type : path, reason,
        detail: path === 'ask' ? questionText_(event, decision.question_type, questions[0]) : path === 'alternative' ? decision.alternative_id
          : path === 'write' ? (contact.email ? 'By email' : 'Through the contact page') + '\n' + message_(event, questions).text : '',
      };
    },
  });
  let steps = 0;
  let problem = '';
  try {
    if (events.length) steps = workInSteps_(run);
    if (run.open.length) problem = 'Ran out of steps.';
  } catch (error) {
    problem = error.message;
  }
  return Object.entries(cases).map(([number, [id, expected]]) => {
    const result = got[id] || { path: 'no decision', reason: problem };
    return { time: now_(), case: Number(number), event_id: id, student, expected, got: result.path, match: result.path === expected ? 'yes' : 'no',
      reason: result.reason, detail: [result.detail, ...run.refusals.filter((item) => item.event_id === id)
        .map((item) => 'Refused ' + item.path + ': ' + item.why)].filter(Boolean).join('\n'), steps };
  });
}
