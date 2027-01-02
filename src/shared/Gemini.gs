/**
 * Lanyard, shared by the student app and the guest demo: calls to Gemini and the limits on them.
 *
 * Everyone who uses one app shares its part of the Gemini quota. Every attempt
 * books a place here before it is sent, and the counts live in one script
 * property. Each app sets its own DEFAULT_LIMITS, BACKUP_LIMITS and LIMIT_TEXT
 * in Code.gs. Google adds both apps together: 15 requests a minute, 500 a day.
 */

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const BACKUP_MODEL = 'gemini-3.8-flash';
const RETRY_WAIT_MS = 2000;
const MINUTE_MS = 60 * 1000;
const USE_KEY = 'GEMINI_USE';

const MESSAGES_PER_DAY = 30; // Project rule. GEMINI_DAILY_PER_STUDENT can't go past it.

/**
 * Sends one request, with up to 2 retries when Gemini is overloaded, the last
 * one on the backup model. Errors carry a `state` the page can act on:
 * "busy" (with `wait` in seconds), "student" or "everyone". `person` is who asks.
 */
function askGemini_(request, person = studentKey_()) {
  const settings = PropertiesService.getScriptProperties();
  const key = settings.getProperty('GEMINI_API_KEY');
  if (!key) throw new Error('GEMINI_API_KEY is not set in Script properties yet.');
  const main = settings.getProperty('GEMINI_MODEL') || DEFAULT_MODEL;
  const student = shortCode_(person);
  const tries = [{ model: main, use: 'main' }, { model: main, use: 'main' }, { model: BACKUP_MODEL, use: 'backup' }];

  for (let i = 0; i < tries.length; i++) {
    const { model, use } = tries[i];
    if (i > 0) Utilities.sleep(RETRY_WAIT_MS * i);
    if (!book_(student, use)) break;
    const { status, text } = fetchGemini_(key, model, request);
    if (status === 200) return { model, body: JSON.parse(text), left: countAnswer_(student) };
    if (status === 429 && use === 'main') throw googleLimit_(text);
    if (status !== 0 && status !== 429 && status < 500) throw new Error('Gemini answered with error ' + status + '.');
  }
  throw new Error('Gemini is overloaded right now. Try again in a few minutes.');
}

function fetchGemini_(key, model, request) {
  try {
    const response = UrlFetchApp.fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
      {
        method: 'post',
        contentType: 'application/json',
        headers: { 'x-goog-api-key': key },
        muteHttpExceptions: true,
        payload: JSON.stringify(request),
      }
    );
    return { status: response.getResponseCode(), text: response.getContentText() };
  } catch (error) {
    console.error('Gemini did not respond.');
    return { status: 0, text: '' };
  }
}

/** Books a place for one attempt. Returns false only when the backup model has no room. */
function book_(student, use) {
  return withUse_((state) => {
    const now = Date.now();
    const daily = limit_('GEMINI_DAILY_PER_STUDENT');
    const mine = state.students[student] || { answers: 0, tries: 0 };
    if (mine.answers >= daily) {
      throw stop_('student', LIMIT_TEXT.person(daily, resetTime_()));
    }
    if (mine.tries >= daily * 2) {
      throw stop_('student', 'Gemini failed too many times today, so I’m stopping here. Try again after ' + resetTime_() + '.');
    }
    const model = state[use];
    const max = use === 'backup' ? BACKUP_LIMITS
      : { day: limit_('GEMINI_DAILY_TOTAL'), minute: Math.max(1, limit_('GEMINI_PER_MINUTE')) };
    model.recent = model.recent.filter((time) => time > now - MINUTE_MS);
    if (use === 'backup' && (model.day >= max.day || model.recent.length >= max.minute)) return false;
    if (model.day >= max.day) throw everyone_();
    if (model.recent.length >= max.minute) {
      throw busy_((model.recent[model.recent.length - max.minute] + MINUTE_MS - now) / 1000);
    }
    model.day += 1;
    model.recent.push(now);
    mine.tries += 1;
    state.students[student] = mine;
    return true;
  });
}

/** Counts an answer and returns how many the student has left today. */
function countAnswer_(student) {
  return withUse_((state) => {
    const mine = state.students[student] || { answers: 0, tries: 0 };
    mine.answers += 1;
    state.students[student] = mine;
    return Math.max(0, limit_('GEMINI_DAILY_PER_STUDENT') - mine.answers);
  });
}

/** Reads and saves the shared counts under one lock. An error in `change` saves nothing. */
function withUse_(change) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw busy_(5);
  try {
    const properties = PropertiesService.getScriptProperties();
    const day = Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM-dd');
    let state = JSON.parse(properties.getProperty(USE_KEY) || '{}');
    if (state.date !== day) {
      const recent = (use) => (state[use] ? state[use].recent : []);
      state = { date: day, main: { day: 0, recent: recent('main') }, backup: { day: 0, recent: recent('backup') }, students: {} };
    }
    const result = change(state);
    properties.setProperty(USE_KEY, JSON.stringify(state));
    return result;
  } finally {
    lock.releaseLock();
  }
}

function limit_(name) {
  const saved = PropertiesService.getScriptProperties().getProperty(name);
  const value = /^\d+$/.test(String(saved).trim()) ? Number(saved) : DEFAULT_LIMITS[name];
  return name === 'GEMINI_DAILY_PER_STUDENT' ? Math.min(value, MESSAGES_PER_DAY) : value;
}

/** What the counts keep instead of the person's own key. */
function shortCode_(key) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, key)).slice(0, 12);
}

/** Google starts a new day at midnight Pacific time. Shown in Israel time. */
function resetTime_() {
  const pacificDay = (time) => Utilities.formatDate(new Date(time), 'America/Los_Angeles', 'yyyy-MM-dd');
  const hour = 60 * MINUTE_MS;
  const today = pacificDay(Date.now());
  let time = Math.floor(Date.now() / hour) * hour;
  while (pacificDay(time) === today) time += hour;
  return Utilities.formatDate(new Date(time), 'Asia/Jerusalem', 'yyyy-MM-dd HH:mm').slice(11);
}

/** Google's own limit wins over our counts. Its answer says which limit was reached. */
function googleLimit_(text) {
  if (/PerDay/i.test(text)) return everyone_();
  const delay = /"retryDelay":\s*"(\d+)/.exec(text);
  return busy_(delay ? Number(delay[1]) : 60);
}

function busy_(seconds) {
  const wait = Math.max(1, Math.ceil(seconds));
  return stop_('busy', 'Lots of people are asking right now. Try again in about ' + wait + ' seconds.', wait);
}

function everyone_() {
  return stop_('everyone', LIMIT_TEXT.everyone(resetTime_()));
}

function stop_(state, message, wait) {
  const error = new Error(message);
  error.state = state;
  error.wait = wait || 0;
  return error;
}

/** The arguments Gemini passed to one named tool, or null. */
function toolCall_(body, name) {
  const candidate = (body.candidates || [])[0] || {};
  const parts = (candidate.content || {}).parts || [];
  const call = parts.map((part) => part.functionCall).find((found) => found && found.name === name);
  return (call && call.args) || null;
}
