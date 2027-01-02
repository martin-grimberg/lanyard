/**
 * Lanyard, guest demo: a profile, the real events that fit it, and the chat.
 *
 * This is a separate Apps Script project. It runs as its owner, so its manifest
 * must never list a permission for anyone's calendar, mail or files.
 * test/manifests.test.js checks that. Its one permission lets it read the public
 * event sheet and ask Gemini. Nothing a guest writes is saved.
 */

/** The guests' own part of the Gemini quota. Script properties with these names replace it, without a new deployment. */
const DEFAULT_LIMITS = { GEMINI_DAILY_PER_STUDENT: 10, GEMINI_DAILY_TOTAL: 120, GEMINI_PER_MINUTE: 4 };
const BACKUP_LIMITS = { day: 0, minute: 0 }; // The backup model is kept for signed-in students.
const LIMIT_TEXT = {
  person: (answers) => 'That’s the ' + answers + ' answers a guest gets. The events still work, and the full version has more.',
  everyone: (time) => 'Guests have used up today’s answers. They come back around ' + time + '. The events still work.',
};

/** What the chat can't do here, and where the student can. */
const CHAT_ACTIONS = `This is the guest demo. You can't save a date, use a calendar, send or draft email or change the
  profile, you remember nothing after the page is closed, and you never claim otherwise. If the student asks for any of that,
  say that the full version of Lanyard does it after signing in with Google.`;

function doGet() {
  const page = HtmlService.createTemplateFromFile('Index');
  page.visit = Utilities.getUuid();
  return page.evaluate()
    .setTitle('Lanyard guest demo')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** The events in the chosen fields: the ones that fit, and the others with the reason. */
function findEvents(input) {
  const profile = checkProfile_(input);
  const events = [];
  const others = [];
  getEvents().filter((event) => event.fields.some((id) => profile.interests.includes(id))).forEach((event) => {
    const why = factSkip_(event, profile) || accessSkip_(event, profile);
    if (why) others.push({ event, why });
    else events.push(event);
  });
  return { profile, events, others };
}

/** In the full version the agent weighs these. Here code does, and only when the detail is confirmed. */
function accessSkip_(event, profile) {
  const sure = (...names) => !names.some((name) => event.unconfirmed.includes(name));
  if (event.areaId === 'online' && !profile.areas.includes('online') && sure('area', 'online')) {
    return 'It’s online only, and you didn’t pick online events.';
  }
  const spoken = Object.keys(OPTIONS.languages).filter((id) => new RegExp(id, 'i').test(event.language));
  if (spoken.length && !spoken.some((id) => profile.languages.includes(id)) && sure('language')) {
    return 'It’s in ' + event.language + ', and you didn’t pick that language.';
  }
  return '';
}

/**
 * Answers one chat message. The profile comes from the page, so it is checked again here. Without sign-in nobody
 * can be told apart for sure: a new visit gets new answers, but never more than all guests have together.
 */
function sendMessage(input) {
  const { profile, visit } = input || {};
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(String(visit))) return stopped_('Reload the page and ask me again.');
  return chat_(input, () => (profile ? checkProfile_(profile) : null), 'visit ' + visit);
}
