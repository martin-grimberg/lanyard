/**
 * Lanyard, student app: the page, the private sheet, the timers and the
 * connection checks from phase 1.
 *
 * The app runs as the signed-in student, so every Google call below uses that
 * student's own account. Browser code can call any function whose name does not
 * end in "_", so helpers end in "_" and public functions return no secrets.
 */

const SHEET_ID_KEY = 'SHEET_ID';
const LOG_RANGE = 'Log!A:C';

/** Script properties with these names replace the defaults, without a new deployment. The guest demo has 120 a day and 4 a minute. */
const DEFAULT_LIMITS = { GEMINI_DAILY_PER_STUDENT: 20, GEMINI_DAILY_TOTAL: 330, GEMINI_PER_MINUTE: 9 };
const BACKUP_LIMITS = { day: 15, minute: 4 };
const LIMIT_TEXT = {
  person: (answers, time) => 'That’s your ' + answers + ' Gemini answers for today. They come back at ' + time + '.',
  everyone: (time) => 'The whole class has used up today’s Gemini answers. They come back around ' + time + '. Events and your profile still work.',
};

/** What the chat can't do here, and where the student can. */
const CHAT_ACTIONS = `You can't use a calendar, approve a hold, send email or change the profile,
  and you never claim you did. To save a date or write to an organizer, the student presses "Check my events" and approves the
  hold or the message there. The app never sends an email: it prepares a draft and the student sends it.`;
const CHAT_REPLIES = {};

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Lanyard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Answers one chat message. The lock keeps one student from asking twice at once. */
function sendMessage(input) {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return stopped_('I’m still working on your last request. Give me a moment.');
  try {
    return chat_(input, getProfile, studentKey_());
  } finally {
    lock.releaseLock();
  }
}

/** Google's temporary code for this student. It holds no email and changes every 30 days. */
function studentKey_() {
  return Session.getTemporaryActiveUserKey() || 'unknown';
}

/** Who is signed in and what already exists for them. */
function getStatus() {
  const auth = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL);
  const missing = auth.getAuthorizationStatus() === ScriptApp.AuthorizationStatus.REQUIRED;
  return {
    email: Session.getActiveUser().getEmail(),
    permissionUrl: missing ? auth.getAuthorizationUrl() : '',
    sheetUrl: missing ? '' : sheetUrl_(),
    dailyCheckOn: missing ? false : triggersFor_('dailyCheck').length > 0,
    log: missing ? [] : readLog_(),
  };
}

/** Read-only: confirms Gmail access without opening any message. */
function checkGmail() {
  Gmail.Users.getProfile('me');
  return 'Gmail answered. No message was opened.';
}

/** Creates the student's private sheet once, then reads it back. */
function checkSheet() {
  const lock = LockService.getUserLock();
  lock.waitLock(10000);
  try {
    if (!sheetUrl_()) {
      const created = Sheets.Spreadsheets.create({
        properties: { title: 'Lanyard (my data)' },
        sheets: [{ properties: { title: 'Log' } }],
      });
      PropertiesService.getUserProperties().setProperty(SHEET_ID_KEY, created.spreadsheetId);
      appendLog_('setup', 'Private sheet created');
    }
    if (!readLog_().length) throw new Error('The sheet exists but its log is empty.');
    return 'Your private sheet is ready in your Drive.';
  } finally {
    lock.releaseLock();
  }
}

/** Turns on the daily check, plus one test run in about a minute. */
function startDailyCheck() {
  checkSheet();
  if (!triggersFor_('dailyCheck').length) {
    ScriptApp.newTrigger('dailyCheck').timeBased().everyDays(1).atHour(8).create();
  }
  triggersFor_('testCheck').forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('testCheck').timeBased().after(60 * 1000).create();
  return 'Daily check is on, around 08:00. The first run starts in about a minute, so you can close this page.';
}

/** The same check as every morning, once, from the test trigger. It removes that trigger first. */
function testCheck() {
  triggersFor_('testCheck').forEach((t) => ScriptApp.deleteTrigger(t));
  exclusive_(() => daily_('test check'), 60 * 1000);
}

/** Sends one fictional event to Gemini and expects a tool call back. */
function checkGemini() {
  const started = Date.now();
  const { model, body } = askGemini_(geminiTestRequest_());
  const path = chosenPath_(body);
  if (!path) throw new Error('Gemini answered without choosing a path.');
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  return model + ' chose "' + path + '" in ' + seconds + ' seconds.';
}

/** Stops the timers and moves the student's sheet to their Drive bin. */
function disconnect() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  const properties = PropertiesService.getUserProperties();
  if (sheetUrl_()) Drive.Files.update({ trashed: true }, properties.getProperty(SHEET_ID_KEY));
  properties.deleteAllProperties();
  ScriptApp.invalidateAuth();
  return 'Disconnected. The timers are off and your sheet is in your Drive bin. Holds and drafts you approved stay in your calendar and Gmail.';
}

function geminiTestRequest_() {
  return {
    contents: [{
      role: 'user',
      parts: [{
        text: 'Student: beginner in cybersecurity, budget not given. ' +
          'Event: a paid security conference, 1200 ILS. Choose the next step.',
      }],
    }],
    tools: [{
      functionDeclarations: [{
        name: 'choose_path',
        description: 'Choose what Lanyard does next with this event. Ask when a deciding fact is missing.',
        parameters: {
          type: 'OBJECT',
          properties: {
            path: { type: 'STRING', enum: ['skip', 'ask', 'save', 'write', 'alternative'] },
            reason: { type: 'STRING' },
          },
          required: ['path', 'reason'],
        },
      }],
    }],
    toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['choose_path'] } },
  };
}

function chosenPath_(body) {
  const { path } = toolCall_(body, 'choose_path') || {};
  return ['skip', 'ask', 'save', 'write', 'alternative'].includes(path) ? path : '';
}

/** Link to the student's sheet, or '' when there is none or it was binned. */
function sheetUrl_() {
  const id = PropertiesService.getUserProperties().getProperty(SHEET_ID_KEY);
  if (!id) return '';
  try {
    const file = Drive.Files.get(id, { fields: 'trashed,webViewLink' });
    return file.trashed ? '' : file.webViewLink;
  } catch (error) {
    if (/not found/i.test(error.message)) return '';
    throw error;
  }
}

function appendLog_(source, result) {
  const id = PropertiesService.getUserProperties().getProperty(SHEET_ID_KEY);
  const time = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd HH:mm');
  Sheets.Spreadsheets.Values.append(
    { values: [[time, source, result]] }, id, LOG_RANGE, { valueInputOption: 'RAW' }
  );
}

/** Latest five log rows, newest first. */
function readLog_() {
  if (!sheetUrl_()) return [];
  const id = PropertiesService.getUserProperties().getProperty(SHEET_ID_KEY);
  const rows = Sheets.Spreadsheets.Values.get(id, LOG_RANGE).values || [];
  return rows.slice(-5).reverse();
}

function triggersFor_(name) {
  return ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === name);
}
