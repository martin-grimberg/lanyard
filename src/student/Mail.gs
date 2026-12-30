/**
 * Lanyard, student app: messages to organizers, and everything that touches Gmail drafts.
 *
 * Code writes the message around one or two questions from Gemini. The recipient comes
 * from the event sheet and Gemini never sees it. The functions that change Gmail,
 * createDraft_ and removeDraft_, are called only from Decisions.gs, after the student's
 * approval is recorded there. Nothing in this app sends an email.
 */

const MAX_MAIL = 2000;
const MAX_QUESTION = 200;
const APPROVAL_HEADER = 'X-Lanyard-Approval';

/** Hebrew events get a Hebrew message. An unknown language follows the event's name. */
function mailLanguage_(event) {
  if (event.language) return /hebrew|עברית/i.test(event.language) ? 'Hebrew' : 'English';
  return /[\u05D0-\u05EA]/.test(event.title) ? 'Hebrew' : 'English';
}

/** Subject and text. No name and no personal details: the student adds what they want. */
function message_(event, questions) {
  const list = questions.map((question) => '- ' + question).join('\n');
  if (mailLanguage_(event) === 'Hebrew') {
    const date = event.startDate.split('-').map(Number).reverse().join('.');
    return {
      subject: oneLine_('שאלה לגבי ' + event.title),
      text: rightToLeft_('שלום,\n\nאשמח לברר לגבי ' + oneLine_(event.title) + ' (' + date + '):\n' + list + '\n\nתודה רבה!'),
    };
  }
  return {
    subject: oneLine_('Question about ' + event.title),
    text: 'Hi,\n\nI’m a student and I’d like to come to ' + oneLine_(event.title) + ' on ' + dayText_(event.startDate) + '. '
      + (questions.length === 1 ? 'I have one question:' : 'I have two questions:') + '\n' + list + '\n\nThank you!',
  };
}

/** Some mail apps lay out plain text left to right. An invisible mark around each line keeps its punctuation on the correct side. */
function rightToLeft_(text) {
  return text.replace(/^.+$/gm, '\u200F$&\u200F');
}

/** Gemini's questions without links, addresses or numbers to call. */
function questions_(list) {
  return (Array.isArray(list) ? list : []).filter((text) => typeof text === 'string')
    .map((text) => removeContacts_(plain_(text)).replace(/\[(email|phone|number) removed\]/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** Creates one approved draft and returns its Gmail id. Not repeated on an error, because a second try could add a second draft. */
function createDraft_(approvalId, details) {
  const mail = [
    'To: ' + oneLine_(details.to),
    'Subject: ' + encodeHeader_(details.subject),
    APPROVAL_HEADER + ': ' + approvalId,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Utilities.base64Encode(details.text.replace(/\n/g, '\r\n'), Utilities.Charset.UTF_8).replace(/.{76}(?=.)/g, '$&\r\n'),
  ].join('\r\n');
  return Gmail.Users.Drafts.create({ message: { raw: Utilities.base64EncodeWebSafe(mail) } }, 'me').id;
}

/** The draft as { to, subject, text, approval }, or null when it's gone (sent or deleted). */
function readDraft_(draftId) {
  let message;
  try {
    message = retry_(() => Gmail.Users.Drafts.get('me', draftId, { format: 'full' })).message;
  } catch (error) {
    if (gone_(error)) return null;
    throw error;
  }
  const header = (name) => ((message.payload.headers || []).find((item) => item.name.toLowerCase() === name.toLowerCase()) || {}).value || '';
  return { to: header('To'), subject: decodeHeader_(header('Subject')), text: bodyText_(message.payload), approval: header(APPROVAL_HEADER) };
}

/** Whether the draft still holds exactly what the student approved. */
function sameDraft_(draft, details) {
  const same = (text) => text.replace(/\s+/g, ' ').trim(); // Gmail may wrap lines.
  return draft.to.replace(/^.*<|>.*$/g, '').trim().toLowerCase() === details.to.toLowerCase()
    && same(draft.subject) === same(details.subject) && same(draft.text) === same(details.text);
}

/** Looks for the draft of an approval that stopped halfway. It opens only drafts to that organizer. */
function findDraft_(approvalId, details) {
  const list = retry_(() => Gmail.Users.Drafts.list('me', { q: 'to:' + details.to, maxResults: 20 })).drafts || [];
  const found = list.find(({ id }) => (readDraft_(id) || {}).approval === approvalId);
  return found ? found.id : '';
}

/** Deletes one draft that Lanyard made, then checks that it's gone. */
function removeDraft_(draftId) {
  retry_(() => {
    try {
      Gmail.Users.Drafts.remove('me', draftId);
    } catch (error) {
      if (!gone_(error)) throw error;
    }
  });
  if (readDraft_(draftId)) throw new Error('The draft is still in Gmail. Try again, or delete it there.');
}

/** The plain text of a message, also when Gmail has split it into parts. */
function bodyText_(part) {
  const inner = (part.parts || []).map(bodyText_).find(Boolean);
  if (inner) return inner;
  const data = (part.body || {}).data;
  if (!data || !/^text\/plain/i.test(part.mimeType || 'text/plain')) return '';
  // Apps Script hands the body over as bytes, the plain REST API as base64.
  const bytes = typeof data === 'string' ? Utilities.base64DecodeWebSafe(data) : data;
  return Utilities.newBlob(bytes).getDataAsString('UTF-8').replace(/\r/g, '').trim();
}

function oneLine_(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

/** Mail headers hold only plain ASCII, so other text goes in short encoded pieces that never cut a letter in half. */
function encodeHeader_(text) {
  if (/^[\x20-\x7E]*$/.test(text)) return text;
  const pieces = [];
  Array.from(text).forEach((letter, i) => {
    if (i % 10 === 0) pieces.push('');
    pieces[pieces.length - 1] += letter;
  });
  return pieces.map((piece) => '=?UTF-8?B?' + Utilities.base64Encode(piece, Utilities.Charset.UTF_8) + '?=').join('\r\n ');
}

function decodeHeader_(text) {
  return text.replace(/\?=\s+=\?/g, '?==?').replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (_, data) => (
    Utilities.newBlob(Utilities.base64Decode(data)).getDataAsString('UTF-8')));
}
