/**
 * Lanyard, student app: the student's profile.
 *
 * It lives in the "Profile" tab of the student's private sheet. It has no name
 * or ID number, and only values listed in OPTIONS are ever saved or used.
 */

const PROFILE_RANGE = 'Profile!A1:B5';

/** The saved profile, or null when there is none yet. */
function getProfile() {
  if (!sheetUrl_()) return null;
  try {
    const rows = Sheets.Spreadsheets.Values.get(sheetId_(), PROFILE_RANGE).values || [];
    const saved = {};
    rows.forEach(([name, value]) => { saved[name] = value; });
    const list = (text) => String(text || '').split(',').map((id) => id.trim()).filter(Boolean);
    return checkProfile_({
      ...saved, interests: list(saved.interests), areas: list(saved.areas), languages: list(saved.languages),
    });
  } catch (error) {
    // No tab yet, or the student edited it by hand. Either way they can fill it in again.
    if (/unable to parse range/i.test(error.message) || error.state === 'profile') return null;
    throw error;
  }
}

/** Saves the profile, then reads it back before saying so. */
function saveProfile(input) {
  const profile = checkProfile_(input);
  checkSheet();
  const lock = LockService.getUserLock();
  lock.waitLock(30000);
  try {
    const id = sheetId_();
    const tabs = Sheets.Spreadsheets.get(id, { fields: 'sheets.properties.title' }).sheets;
    if (!tabs.some((tab) => tab.properties.title === 'Profile')) {
      Sheets.Spreadsheets.batchUpdate({ requests: [{ addSheet: { properties: { title: 'Profile' } } }] }, id);
    }
    const values = Object.keys(profile).map((name) => [name, [].concat(profile[name]).join(', ')]);
    Sheets.Spreadsheets.Values.update({ values }, id, PROFILE_RANGE, { valueInputOption: 'RAW' });
    const saved = getProfile();
    if (JSON.stringify(saved) !== JSON.stringify(profile)) throw new Error('Your profile wasn’t saved. Try again.');
    return saved;
  } finally {
    lock.releaseLock();
  }
}

/** Returns a clean profile, or throws a message the student can act on. */
function checkProfile_(input) {
  const wrong = (message) => stop_('profile', message);
  const one = (name, options, message) => {
    const value = String((input || {})[name]);
    if (!Object.keys(options).includes(value)) throw wrong(message);
    return value;
  };
  const some = (name, options, message) => {
    const values = (input || {})[name];
    const known = Object.keys(options);
    if (!Array.isArray(values) || !values.length || values.some((id) => !known.includes(id))) throw wrong(message);
    return known.filter((id) => values.includes(id));
  };
  return {
    interests: some('interests', OPTIONS.fields, 'Pick at least one interest.'),
    level: one('level', OPTIONS.levels, 'Pick your level.'),
    budget: one('budget', OPTIONS.budgets, 'Pick a budget. “Not sure” is fine.'),
    areas: some('areas', OPTIONS.areas, 'Pick at least one area.'),
    languages: some('languages', OPTIONS.languages, 'Pick at least one language.'),
  };
}

function sheetId_() {
  return PropertiesService.getUserProperties().getProperty(SHEET_ID_KEY);
}
