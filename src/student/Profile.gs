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
    ensureTab_('Profile');
    const values = Object.keys(profile).map((name) => [name, [].concat(profile[name]).join(', ')]);
    Sheets.Spreadsheets.Values.update({ values }, id, PROFILE_RANGE, { valueInputOption: 'RAW' });
    const saved = getProfile();
    if (JSON.stringify(saved) !== JSON.stringify(profile)) throw new Error('Your profile wasn’t saved. Try again.');
    return saved;
  } finally {
    lock.releaseLock();
  }
}

function sheetId_() {
  return PropertiesService.getUserProperties().getProperty(SHEET_ID_KEY);
}
