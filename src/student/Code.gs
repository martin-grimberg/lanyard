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

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Lanyard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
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

/** Read-only: asks Calendar whether the next 24 hours have anything booked. */
function checkCalendar() {
  const now = new Date();
  const result = Calendar.Freebusy.query({
    timeMin: now.toISOString(),
    timeMax: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
    items: [{ id: 'primary' }],
  });
  const calendar = result.calendars.primary;
  if (calendar.errors && calendar.errors.length) throw new Error('Calendar did not answer.');
  const count = calendar.busy.length;
  return 'Calendar answered. Busy blocks in the next 24 hours: ' + count + '.';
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
  return 'Daily check is on, around 08:00. A test run starts in about a minute, so you can close this page.';
}

/** Runs from the daily trigger, as the student who turned it on. */
function dailyCheck() {
  appendLog_('daily check', 'Ran with the page closed');
}

/** Runs once from the test trigger, then removes that trigger. */
function testCheck() {
  triggersFor_('testCheck').forEach((t) => ScriptApp.deleteTrigger(t));
  appendLog_('test check', 'Ran from a timer');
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
  return 'Disconnected. The timers are off and your sheet is in your Drive bin.';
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

/** The arguments Gemini passed to one named tool, or null. */
function toolCall_(body, name) {
  const candidate = (body.candidates || [])[0] || {};
  const parts = (candidate.content || {}).parts || [];
  const call = parts.map((part) => part.functionCall).find((found) => found && found.name === name);
  return (call && call.args) || null;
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
