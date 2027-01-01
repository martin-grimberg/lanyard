/**
 * Lanyard, student app: confirmation emails.
 *
 * Only events with a saved hold are looked up in Gmail. Code reads the messages, and
 * Gemini never gets one. An email is data: its words can say what it is about, but the
 * "Confirmed" stamp needs the event's name, its date and a sender that Gmail has checked.
 * Anything less becomes a question for the student. The sheet keeps the message's id,
 * the sender's domain, the date and the status, never the text.
 */

const EMAILS = ['time', 'event_id', 'message_id', 'domain', 'date', 'status', 'result'];
const MAILS_PER_EVENT = 5;
const MAX_MAIL_TEXT = 20000;
const NEAR = 400; // How far from the event's name the confirmation may stand, in characters.
/** Sites that run registration for many organizers, by the domain their emails come from. */
const REGISTRATION_SITES = ['luma.com', 'luma-mail.com', 'meetup.com', 'eventbrite.com', 'microsoft.com'];
/** Anyone can get an address or a page here, so these say nothing about the organizer. */
const SHARED_SITES = ['gmail.com', 'google.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'yahoo.com', 'walla.co.il', 'forms.gle', 'github.io',
  'linktr.ee', 'linkedin.com', 'facebook.com', 'wixsite.com', 'bit.ly'];
const COMMON_WORDS = ['the', 'and', 'for', 'with', 'from', 'your', 'how', 'into', 'של', 'על', 'עם', 'את', 'או'];
const MAIL_WORDS = '{registered registration registering confirmed confirmation approved waitlist "waiting list" pending ticket tickets RSVP going "see you at" cancelled canceled '
  + 'נרשמת נרשמתם נרשמתי הרשמה הרשמתך הרשמתכם ההרשמה הרישום אישור אושר אושרה כרטיס המתנה ההמתנה בוטל בוטלה}';
/** A sentence that only says what could happen. */
const MAYBE = /\b(if|unless|in case|should you|can be|may be|to cancel|until|not|never)\b|n't\b|(^|\s)(אם|במידה|במקרה|לא|טרם|ניתן לבטל)\s/i;
/** The first one that fits wins, so "Thanks for registering, you're on the waitlist" is a waiting list. */
const STATUSES = [
  ['cancelled', /\b(registration|rsvp|ticket|order|event|meetup|spot|booking|webinar|session)\b.{0,80}\bcancell?ed\b|\bcancell?ed\s*:|^\s*cancell?ed\b|(האירוע|הכנס|ההרשמה|הרשמתך|הכרטיס|המפגש).{0,60}בוטל/i],
  ['waiting list', /\bwait(ing)?[ -]?list(ed)?\b|רשימת (ה)?המתנה/i],
  ['pending', /\b(pending|awaiting|waiting for|subject to) (host |organi[sz]er |final )?(approval|confirmation|review)\b|\brequest (has been |was )?(received|submitted)\b|\bwill be reviewed\b|(ממתין|ממתינה|ממתינים|בהמתנה|כפוף|כפופה) לאישור|בקשתך (התקבלה|נשלחה)/i],
  ['registered', /\byou('re| are| have been|'ve been)( now| all| successfully| officially)* (registered|confirmed|signed up|set|in|approved|going(?! to (love|need|want|be|have|learn|see|hear|get|enjoy|like|miss|find)))\b|\b(registration|rsvp|ticket|spot|place|seat|booking|order)\b.{0,60}\b(confirmed|complete|completed|successful|approved|reserved|secured)\b|\b(registration|booking|order|rsvp) confirmation\b|\bthank(s| you)( so much)? for (registering|signing up|your registration)\b|\bsuccessfully registered\b|\byou have (now |successfully )?registered\b|^\s*your tickets? for\b|\b(here is|here's|here are) your tickets?\b|נרשמת(ם)?(?![א-ת])|(ההרשמה|הרשמתך|הרשמתכם|הרישום|השתתפותך).{0,40}(אושר|נקלט|הושל|התקבל|בוצע)|אישור (הרשמה|רישום|השתתפות)|תודה (שנרשמת|על הרשמתך|על ההרשמה)/i],
];
const STATUS_WORDS = {
  registered: 'you’re registered', 'waiting list': 'you’re on the waiting list', pending: 'the organizer still has to approve you', cancelled: 'your registration or the event is cancelled',
};
const STATUS_RESULTS = { registered: CONFIRMED, 'waiting list': 'Saved, on the waiting list', pending: 'Saved, waiting for the organizer', cancelled: SAVED };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const HEBREW_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

/** The "Check my email" button. */
function checkEmail() {
  return exclusive_(() => {
    const saved = Object.values(latest_(readTab_('Decisions', DECISIONS))).some(hasHold_);
    if (!saved) return { ...getDecisions(), message: 'I only look for emails about events you’ve saved, and you have none yet.' };
    const count = checkConfirmations_(Date.now() + RUN_LIMIT_MS);
    const message = count ? 'I found ' + count + (count === 1 ? ' email' : ' emails') + ' about your events.' : 'No new emails about your saved events.';
    appendLog_('email check', message);
    return { ...getDecisions(), message };
  });
}

/** The student's answer to "Is this your confirmation?". */
function answerEmail(input) {
  return exclusive_(() => {
    const { id, answer } = input || {};
    const notice = readTab_('Notices', NOTICES).find((row) => row.id === String(id) && row.kind === 'question' && row.state === 'new');
    const mail = notice && readTab_('Emails', EMAILS).filter((row) => row.message_id === notice.message_id && row.event_id === notice.event_id).pop();
    if (!mail || !STATUS_RESULTS[mail.status]) throw new Error('That question isn’t open any more. Refresh the page.');
    if (answer !== 'yes' && answer !== 'no') throw new Error('Answer yes or no.');
    if (answer === 'yes') {
      const row = latest_(readTab_('Decisions', DECISIONS))[notice.event_id];
      if (!hasHold_(row)) throw new Error('You took that hold out, so there’s nothing to confirm.');
      applyStatus_(findEvent_({ eventId: notice.event_id }), row, mail.status, 'You said this email is yours: ' + STATUS_WORDS[mail.status] + '.', STUDENT);
    }
    setEmail_(mail, answer);
    setNotice_(notice, answer);
    return getDecisions();
  });
}

/** Undo for the stamp. The same email won't set it again. */
function undoConfirm(input) {
  return exclusive_(() => {
    const event = findEvent_(input);
    const row = latest_(readTab_('Decisions', DECISIONS))[event.id];
    if (!hasHold_(row) || row.result === SAVED) throw new Error('That one isn’t marked as confirmed.');
    carry_(event, row, { reason: 'You said you’re not confirmed yet.', skill: STUDENT, result: SAVED });
    return getDecisions();
  });
}

/** Looks for emails about each saved event. Returns how many said something new. */
function checkConfirmations_(until) {
  const contacts = contacts_();
  const events = getEvents();
  let count = 0;
  let failed = null;
  Object.values(latest_(readTab_('Decisions', DECISIONS))).filter(hasHold_).forEach((row) => {
    const event = events.find((item) => item.id === row.event_id);
    if (!event || failed) return;
    if (Date.now() > until) failed = new Error('Out of time.');
    else {
      try {
        count += checkMail_(event, contacts[event.id] || {});
      } catch (error) {
        failed = error;
      }
    }
  });
  if (failed) throw failed;
  return count;
}

function checkMail_(event, contact) {
  const seen = readTab_('Emails', EMAILS).filter((row) => row.event_id === event.id);
  const list = retry_(() => Gmail.Users.Messages.list('me', { q: mailQuery_(event), maxResults: 25 })).messages || [];
  const mails = list.filter(({ id }) => !seen.some((row) => row.message_id === id)).slice(0, MAILS_PER_EVENT)
    .map(({ id }) => readMail_(retry_(() => Gmail.Users.Messages.get('me', id, { format: 'full' })), event, contact))
    .sort((a, b) => (a.date < b.date ? -1 : 1)); // The newest one has the last word.
  let newest = seen.filter((row) => ['applied', 'yes'].includes(row.result)).map((row) => row.date).sort().pop() || '';
  return mails.reduce((count, mail) => {
    const save = (result) => addRow_('Emails', EMAILS, { time: now_(), event_id: event.id, message_id: mail.id, domain: mail.status && mail.domain, date: mail.date, status: mail.status, result });
    if (!mail.status) { save('not a confirmation'); return count; }
    if (mail.date < newest) { save('older'); return count; }
    const row = latest_(readTab_('Decisions', DECISIONS))[event.id];
    if (mail.status !== 'cancelled' && row.result === STATUS_RESULTS[mail.status]) { save('repeat'); return count; }
    const said = 'An email from ' + (mail.domain || 'an unknown address') + ' says ' + STATUS_WORDS[mail.status] + '.';
    if (mail.doubts.length) {
      save('asked');
      return count + addNotice_(event, 'question', mail.id, said + ' ' + mail.doubts.join(' ') + ' Is this about your registration?', { messageId: mail.id, until: event.endDate || event.startDate });
    }
    applyStatus_(event, row, mail.status, said, DAILY);
    if (mail.status !== 'cancelled') addNotice_(event, 'confirmed', '', said, { messageId: mail.id, until: event.endDate || event.startDate });
    save('applied');
    newest = mail.date;
    return count + 1;
  }, 0);
}

/** Changes only what the app shows. The hold in Calendar stays as it is until the student approves a change. */
function applyStatus_(event, row, status, reason, skill) {
  const result = STATUS_RESULTS[status];
  if (row.result !== result) carry_(event, row, { reason, skill, result });
  if (status === 'cancelled') {
    addNotice_(event, 'cancelled', '', reason + ' Your hold is still in your calendar.', { until: event.endDate || event.startDate });
  }
}

/** The longest words of the name, plus one word that a confirmation would use. */
function mailQuery_(event) {
  const words = (event.title.replace(/[[(].*?[\])]/g, ' ').match(/[\p{L}\p{N}]+(?:['’"״׳-][\p{L}\p{N}]+)*/gu) || [])
    .filter((word) => word.length > 2 && !COMMON_WORDS.includes(word.toLowerCase()) && !/^\d+$/.test(word));
  const longest = words.filter((word, i) => words.indexOf(word) === i).sort((a, b) => b.length - a.length).slice(0, 3);
  const name = (longest.length ? longest : [event.title]).map((word) => '"' + word.replace(/"/g, ' ') + '"').join(' ');
  return name + ' ' + MAIL_WORDS + ' newer_than:90d -from:me -in:drafts -in:chats';
}

/** What one email says about one event: { id, domain, date, status, doubts }. No doubts means it counts as a confirmation. */
function readMail_(message, event, contact) {
  const { payload } = message;
  const headers = payload.headers || [];
  const header = (name) => (headers.find((item) => item.name.toLowerCase() === name) || {}).value || '';
  const subject = decodeHeader_(header('subject'));
  const body = [bodyText_(payload), htmlText_(payload)].map((text) => text.slice(0, MAX_MAIL_TEXT)).join('\n')
    .split('\n').filter((line) => !/^\s*>/.test(line)).join('\n'); // Quoted lines belong to an older email.
  const text = (subject + '\n' + body)
    .replace(/[’`]/g, '\'').replace(/\bcan't wait\b/gi, ' ');
  const found = mailStatus_(text);
  const at = found.at;
  // Meetup's confirmation has no other word for it. The colon keeps out adverts such as "See you at Cyber Week!".
  const status = found.status || (/^\s*see you at:/i.test(subject) ? 'registered' : '');
  const from = sender_(header('from'), header('authentication-results'));
  const doubts = [];
  if (status) {
    if (!hasName_(subject, event) && !hasName_(text.slice(Math.max(0, at - NEAR), at + NEAR), event)) doubts.push('It doesn’t clearly name this event.');
    const dates = dates_(text, event);
    if (!dates.right) doubts.push(dates.any ? 'It has a different date.' : 'It doesn’t give the date.');
    if (!from.checked || !isOrganizer_(from, event, contact)) doubts.push('I can’t tell if the sender is the organizer.');
  }
  return { id: message.id, domain: from.domain, date: local_(Number(message.internalDate)).replace('T', ' '), status, doubts };
}

/** The status and where it stands in the text. "Off the waiting list" is good news and not a waiting list. */
function mailStatus_(text) {
  const sentences = [];
  let at = 0;
  text.split(/([.!?\n]+)/).forEach((part, i) => {
    if (i % 2 === 0) sentences.push({ at, text: part.replace(/\b(off|from) the wait(ing)?[ -]?list\b/gi, ' ') });
    at += part.length;
  });
  const real = sentences.filter((sentence) => sentence.text.trim() && !MAYBE.test(sentence.text));
  for (const [status, words] of STATUSES) {
    const found = real.find((sentence) => words.test(sentence.text));
    if (found) return { status, at: found.at };
  }
  return { status: '', at: 0 };
}

/** The full name of the event, or its part before a colon when that's long enough to be clear. */
function hasName_(text, event) {
  const simple = (words) => ' ' + words.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
  const title = event.title.replace(/[[(].*?[\])]/g, ' ');
  const start = title.split(':')[0];
  return [title, start.trim().split(/\s+/).length >= 3 ? start : ''].map(simple).some((name) => name.trim() && simple(text).includes(name));
}

/** Whether the text has the event's date, and whether it has any date at all. A year may be missing but never wrong. */
function dates_(text, event) {
  const found = [];
  const add = (year, month, day) => {
    if (month < 1 || month > 12 || day < 1 || day > 31) return;
    found.push({ year: !year ? '' : year.length === 2 ? '20' + year : year, day: String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0') });
  };
  const month = (name, names) => names.findIndex((item) => item.startsWith(name.toLowerCase())) + 1;
  const english = MONTHS.map((name) => name.slice(0, 3) + '(?:' + name.slice(3) + ')?').join('|');
  for (const [, y, m, d] of text.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/g)) add(y, Number(m), Number(d));
  for (const [, d, separator, m, y] of text.matchAll(/(?<![\d./]|\d-)(\d{1,2})([./])(\d{1,2})(?:\2(20\d\d|\d\d))?(?!\d|[./]\d)/g)) {
    add(y, Number(m), Number(d));
    if (separator === '/') add(y, Number(d), Number(m)); // American order.
  }
  for (const [, m, d, y] of text.matchAll(new RegExp('\\b(' + english + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d\\d))?', 'gi'))) add(y, month(m.slice(0, 3), MONTHS), Number(d));
  for (const [, d, m, y] of text.matchAll(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+(' + english + ')\\b\\.?(?:,?\\s+(20\\d\\d))?', 'gi'))) add(y, month(m.slice(0, 3), MONTHS), Number(d));
  for (const [, d, m, y] of text.matchAll(new RegExp('(?<!\\d)(\\d{1,2})\\s+[בל]?(' + HEBREW_MONTHS.join('|') + ')(?:,?\\s+(20\\d\\d))?', 'g'))) add(y, HEBREW_MONTHS.indexOf(m) + 1, Number(d));
  const last = event.endDate || event.startDate;
  const right = found.some(({ year, day }) => [...new Set([event.startDate.slice(0, 4), last.slice(0, 4)])].some((guess) => {
    const date = (year || guess) + '-' + day;
    return date >= event.startDate && date <= last;
  }));
  return { right, any: found.length > 0 };
}

/**
 * Who sent it, and whether Gmail could prove it. Gmail writes its own result on top of any other. The proof is DMARC,
 * or a signature of the same domain.
 */
function sender_(from, results) {
  const address = (/<([^<>]*)>\s*$/.exec(from) || [null, from])[1].trim().toLowerCase();
  const domain = (/^[^\s@"]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/.exec(address) || [])[1] || '';
  const [server, ...checks] = results.replace(/"[^"]*"/g, '').split(';').map((text) => text.trim().toLowerCase());
  const passed = checks.some((text) => {
    const by = /^dmarc=pass\b.*\bheader\.from=([a-z0-9.-]+)/.exec(text) || /^dkim=pass\b.*\bheader\.[id]=@?([a-z0-9.-]+)/.exec(text);
    return Boolean(by) && baseDomain_(by[1]) === baseDomain_(domain);
  });
  return { address, domain, checked: Boolean(domain) && server === 'mx.google.com' && passed };
}

function isOrganizer_({ address, domain }, event, contact) {
  if (contact.email && address === contact.email.toLowerCase()) return true;
  const host = (url) => (/^https:\/\/([^/:?#]+)/.exec(url || '') || [])[1] || '';
  const own = [contact.email && contact.email.split('@')[1], host(contact.url), host(event.sourceUrl)].filter(Boolean).map(baseDomain_)
    .filter((name) => !SHARED_SITES.includes(name));
  return [...REGISTRATION_SITES, ...own].includes(baseDomain_(domain));
}

/** "calendar.luma-mail.com" is luma-mail.com, and "www.events.co.il" is events.co.il. */
function baseDomain_(domain) {
  const parts = domain.toLowerCase().split('.');
  return parts.slice(/^(co|org|ac|gov|net|muni|com|edu)$/.test(parts[parts.length - 2]) ? -3 : -2).join('.');
}

/** The words of an email that has only a web version, or whose plain version says little. */
function htmlText_(part) {
  const inner = (part.parts || []).map(htmlText_).find(Boolean);
  if (inner) return inner;
  const data = (part.body || {}).data;
  if (!data || !/^text\/html/i.test(part.mimeType || '')) return '';
  const bytes = typeof data === 'string' ? Utilities.base64DecodeWebSafe(data) : data;
  const marks = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', rsquo: '\'', '#39': '\'', '#x27': '\'' };
  return Utilities.newBlob(bytes).getDataAsString('UTF-8').replace(/<(style|script|head|title)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/?(p|div|br|tr|td|h\d|li|table)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' ')
    .replace(/&([a-z]+|#x?[0-9a-f]+);/gi, (whole, name) => marks[name.toLowerCase()] || ' ').replace(/[^\S\n]+/g, ' ').trim();
}

function setEmail_(row, result) {
  Sheets.Spreadsheets.Values.update({ values: [[result]] }, sheetId_(), 'Emails!G' + row.line, { valueInputOption: 'RAW' });
}
