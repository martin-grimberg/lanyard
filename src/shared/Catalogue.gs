/**
 * Lanyard, shared by the student app and the guest demo: the event catalogue.
 *
 * The catalogue is a public Google Sheet, read through its CSV link. The app's
 * narrow Drive permission can't open a sheet the app didn't create. Everything
 * in a row is data: it is checked here and shown as text, never run or obeyed.
 */

const CACHE_SECONDS = 600;
const CATALOGUE_CACHE_KEY = 'catalogue-csv';

const COLUMNS = [
  'id', 'title', 'fields', 'start_date', 'start_time', 'end_date', 'end_time', 'place', 'area', 'online', 'language',
  'price_text', 'price_ils', 'registration_deadline', 'audience', 'level', 'status', 'unconfirmed', 'source_name',
  'source_url', 'checked_on', 'contact_email', 'contact_url',
];

/** Everything a profile or an event can choose from. Ids are stored, labels are shown. */
const OPTIONS = {
  groups: { tech: 'Technology', ai: 'AI', info: 'Information science' },
  fields: {
    cybersecurity: { label: 'Cybersecurity', group: 'tech', icon: 'shield-check' },
    networks: { label: 'Networks and NOC', group: 'tech', icon: 'network' },
    data: { label: 'Data', group: 'tech', icon: 'database' },
    web: { label: 'Web development', group: 'tech', icon: 'code' },
    'applied-ai': { label: 'Applied AI', group: 'ai', icon: 'sparkle' },
    'human-centered-ai': { label: 'Human-centered AI', group: 'ai', icon: 'user-focus' },
    'machine-learning': { label: 'Machine learning', group: 'ai', icon: 'brain' },
    'data-science': { label: 'Data science', group: 'info', icon: 'chart-bar' },
    'knowledge-management': { label: 'Knowledge and information management', group: 'info', icon: 'books' },
    'digital-humanities': { label: 'Digital humanities', group: 'info', icon: 'scroll' },
    'internet-psychology': { label: 'Internet psychology', group: 'info', icon: 'head-circuit' },
    'network-science': { label: 'Network science', group: 'info', icon: 'graph' },
    'information-ethics': { label: 'Information ethics', group: 'info', icon: 'scales' },
  },
  levels: { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' },
  budgets: { 0: 'Free only', 100: 'Up to ₪100', 500: 'Up to ₪500', 1500: 'Up to ₪1,500', unknown: 'Not sure' },
  areas: {
    'tel-aviv': 'Tel Aviv area', center: 'Rest of the center', jerusalem: 'Jerusalem', north: 'Haifa and the north',
    south: 'Be’er Sheva and the south', online: 'Online',
  },
  languages: { hebrew: 'Hebrew', english: 'English' },
};

/** Other names people write for an area. */
const AREA_NAMES = { haifa: 'north', 'be\'er-sheva': 'south', 'beer-sheva': 'south' };
/** What to call each column that may be unconfirmed. */
const COLUMN_LABELS = {
  start_date: 'date', start_time: 'start time', end_date: 'end date', end_time: 'end time', place: 'place', area: 'area',
  online: 'online access', language: 'language', price_text: 'price', price_ils: 'exact price',
  registration_deadline: 'registration deadline', audience: 'audience', level: 'level', status: 'registration', fields: 'field',
};

/** Upcoming events for the page, soonest first. */
function getEvents() {
  return upcoming_(readCatalogue_(catalogueCsv_()).events);
}

/**
 * How to reach each organizer, by event id: { email, url }. This never goes to Gemini, and the page gets one contact
 * only inside a message the student is about to approve.
 */
function contacts_() {
  return readCatalogue_(catalogueCsv_()).contacts;
}

/** Run this from the Apps Script editor after editing the sheet. It skips the cache. */
function checkCatalogue() {
  CacheService.getScriptCache().remove(CATALOGUE_CACHE_KEY);
  const { events, problems } = readCatalogue_(catalogueCsv_());
  const report = [events.length + ' events are usable, ' + upcoming_(events).length + ' of them upcoming.', ...problems];
  console.log(report.join('\n'));
  return report;
}

/** Puts another HTML file inside a page. */
function include_(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function catalogueCsv_() {
  const cache = CacheService.getScriptCache();
  const saved = cache.get(CATALOGUE_CACHE_KEY);
  if (saved) return saved;

  const id = PropertiesService.getScriptProperties().getProperty('CATALOGUE_SHEET_ID');
  if (!id) throw new Error('The event list is not connected yet. CATALOGUE_SHEET_ID is missing in Script properties.');
  const problem = 'I can’t reach the event list right now. Try again in a few minutes.';
  let response;
  try {
    response = UrlFetchApp.fetch(
      'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(id) + '/export?format=csv', { muteHttpExceptions: true }
    );
  } catch (error) {
    console.error('Catalogue request failed: ' + error.message);
    throw new Error(problem);
  }
  const csv = response.getContentText('UTF-8').replace(/^\uFEFF/, '');
  // A sheet that isn't public answers with a sign-in page, so the header is checked too.
  if (response.getResponseCode() !== 200 || !/^"?id"?,/.test(csv)) {
    console.error('Catalogue answered ' + response.getResponseCode() + '. Is the sheet public, with Events as its first tab?');
    throw new Error(problem);
  }
  try {
    cache.put(CATALOGUE_CACHE_KEY, csv, CACHE_SECONDS);
  } catch (error) {
    console.warn('The catalogue is too large to cache: ' + error.message);
  }
  return csv;
}

/** Turns the CSV into checked events, plus a list of what is wrong with it. `hidden` are the ids of rows with errors. */
function readCatalogue_(csv) {
  const [header, ...rows] = Utilities.parseCsv(csv);
  const names = header.map((name) => name.trim());
  const missing = COLUMNS.filter((name) => !names.includes(name));
  const problems = missing.length ? ['Missing columns: ' + missing.join(', ')] : [];
  const events = [];
  const contacts = {};
  const hidden = [];
  const seen = {};
  rows.forEach((cells, i) => {
    if (!cells.some((cell) => cell.trim())) return;
    const row = {};
    COLUMNS.forEach((name) => { row[name] = String(cells[names.indexOf(name)] || '').trim(); });
    const { event, contact, errors, warnings } = readEvent_(row);
    if (row.id && seen[row.id]) errors.push('the id is used twice');
    seen[row.id] = true;
    const where = 'Row ' + (i + 2) + ' (' + (row.id || 'no id') + ')';
    if (errors.length) problems.push(where + ' is hidden: ' + errors.join('; '));
    if (warnings.length) problems.push(where + ' needs a look: ' + warnings.join('; '));
    if (errors.length) {
      hidden.push(row.id);
      return;
    }
    events.push(event);
    if (contact.email || contact.url) contacts[event.id] = contact;
  });
  return { events, contacts, hidden, problems };
}

/** Errors hide the event. Warnings show it, with the bad value treated as unknown. */
function readEvent_(row) {
  const errors = [];
  const warnings = [];
  const today = today_();
  const optional = (name, value) => {
    if (row[name] && !value) warnings.push(name + ' "' + row[name] + '" is not understood');
    return value;
  };

  if (!row.id) errors.push('no id');
  if (!row.title) errors.push('no title');
  const fields = row.fields.split(/[,;|]/).map((text) => text.trim()).filter(Boolean).map((text) => {
    const id = optionId_(OPTIONS.fields, text);
    if (!id) warnings.push('unknown field "' + text + '"');
    return id;
  }).filter(Boolean);
  if (!fields.length) errors.push('no known field');
  const startDate = isDate_(row.start_date) ? row.start_date : '';
  if (!startDate) errors.push('start_date must look like 2027-01-14');
  if (!isLink_(row.source_url)) errors.push('source_url must be an https link');
  if (!isDate_(row.checked_on)) errors.push('checked_on must look like 2027-01-14');
  else if (row.checked_on > today) errors.push('checked_on is in the future');

  let endDate = optional('end_date', isDate_(row.end_date) ? row.end_date : '');
  if (endDate && endDate < startDate) {
    warnings.push('end_date is before start_date');
    endDate = '';
  }
  const startTime = optional('start_time', time_(row.start_time));
  const endTime = optional('end_time', time_(row.end_time));
  const priceNumber = Number(row.price_ils.replace(/[₪,\s]/g, ''));
  const priceKnown = row.price_ils !== '' && priceNumber >= 0;
  if (row.price_ils && !priceKnown) warnings.push('price_ils "' + row.price_ils + '" is not a number');
  const online = /^(true|yes|1)$/i.test(row.online);
  if (row.online && !online && !/^(false|no|0)$/i.test(row.online)) warnings.push('online must be yes or no');
  const level = OPTIONS.levels[optionId_(OPTIONS.levels, row.level)] || row.level;
  const area = optional('area', optionId_(OPTIONS.areas, row.area) || AREA_NAMES[row.area.toLowerCase().replace(/\s+/g, '-')]);

  const price = row.price_text || (!priceKnown ? '' : priceNumber === 0 ? 'Free' : '₪' + priceNumber.toLocaleString('en-US'));

  // A column named in "unconfirmed" is either filled (seen in a listing or inferred) or empty (unknown).
  const values = { ...row, start_date: startDate, start_time: startTime, end_date: endDate, end_time: endTime, price_ils: priceKnown };
  const named = row.unconfirmed.split(/[,;|]/).map((text) => text.trim().toLowerCase()).filter(Boolean);
  named.filter((name) => !COLUMN_LABELS[name]).forEach((name) => warnings.push('unconfirmed names an unknown column "' + name + '"'));
  const columns = named.filter((name) => COLUMN_LABELS[name]);
  const unknown = columns.filter((name) => !values[name]).map((name) => (name === 'price_ils' && !price ? 'price' : COLUMN_LABELS[name]));
  if (!startTime) unknown.push('start time');
  if (!price) unknown.push('price');
  if (!row.place && !online) unknown.push('place');

  const event = {
    id: row.id,
    title: row.title,
    fields,
    startDate,
    startTime,
    endDate,
    endTime,
    when: when_(startDate, startTime, endDate, endTime),
    place: [row.place, online && !/online|zoom|אונליין|זום/i.test(row.place) ? (row.place ? 'and online' : 'Online') : ''].filter(Boolean).join(', ')
      || 'Place unknown',
    area: area ? OPTIONS.areas[area] : row.area,
    areaId: area,
    online,
    language: row.language,
    price: price || 'Price unknown',
    priceIls: priceKnown ? priceNumber : null,
    deadline: optional('registration_deadline', isDate_(row.registration_deadline) ? dayText_(row.registration_deadline) : ''),
    deadlineDate: isDate_(row.registration_deadline) ? row.registration_deadline : '',
    audience: row.audience,
    level,
    status: row.status,
    unconfirmed: columns.filter((name) => values[name]),
    unknown: unknown.filter((text, i) => unknown.indexOf(text) === i),
    sourceName: row.source_name || 'Event page',
    sourceUrl: row.source_url,
    checkedOn: row.checked_on,
    checked: isDate_(row.checked_on) ? dayText_(row.checked_on) : '',
  };
  const contact = {
    email: optional('contact_email', /^[^\s@<>,;:"']+@[^\s@<>,;:"']+\.[^\s@<>,;:"']+$/.test(row.contact_email) ? row.contact_email : ''),
    url: optional('contact_url', isLink_(row.contact_url) ? row.contact_url : ''),
  };
  return { event, contact, errors, warnings };
}

function isCancelled_(event) {
  return /^cancell?ed/i.test(event.status);
}

function upcoming_(events) {
  const today = today_();
  return events
    .filter((event) => !isCancelled_(event) && (event.endDate || event.startDate) >= today)
    .sort((a, b) => (a.startDate + a.when < b.startDate + b.when ? -1 : 1));
}

function today_() {
  return Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd');
}

/** Finds an option by its id or its label, whatever the letter case. */
function optionId_(options, text) {
  const wanted = String(text).toLowerCase().replace(/[\s_]+/g, '-');
  return Object.keys(options).find((id) => {
    const label = options[id].label || options[id];
    return id === wanted || label.toLowerCase().replace(/\s+/g, '-') === wanted;
  }) || '';
}

function isLink_(text) {
  return /^https:\/\/[^\s/"'<>]+\.[^\s"'<>]+$/.test(text);
}

function isDate_(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(text + 'T00:00:00Z');
  return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/** "9:00" and "09:00:00" become "09:00". Anything else is unknown. */
function time_(text) {
  const match = /^(\d{1,2}):(\d{2})(:\d{2})?$/.exec(text);
  return match && Number(match[1]) < 24 && Number(match[2]) < 60 ? match[1].padStart(2, '0') + ':' + match[2] : '';
}

/** "Thu 14 Jan 2027" */
function dayText_(date) {
  const day = new Date(date + 'T00:00:00Z');
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][day.getUTCMonth()];
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day.getUTCDay()];
  return weekday + ' ' + day.getUTCDate() + ' ' + month + ' ' + day.getUTCFullYear();
}

function when_(startDate, startTime, endDate, endTime) {
  if (!isDate_(startDate)) return '';
  const days = dayText_(startDate) + (endDate && endDate !== startDate ? ' to ' + dayText_(endDate) : '');
  const hours = startTime ? startTime + (endTime ? ' to ' + endTime : '') : 'time not confirmed';
  return days + ', ' + hours;
}
