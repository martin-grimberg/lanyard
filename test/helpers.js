const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const vm = require('node:vm');

const read = (path) => readFileSync(join(__dirname, '..', path), 'utf8');
const EVENTS_CSV = read('test/fixtures/events.csv');
const HEADER = EVENTS_CSV.split('\n')[0];

const APPS = {
  student: ['shared/Catalogue.gs', 'shared/Facts.gs', 'shared/Gemini.gs', 'shared/Chat.gs', 'student/Code.gs', 'student/Profile.gs',
    'student/Calendar.gs', 'student/Decisions.gs', 'student/Mail.gs', 'student/Agent.gs', 'student/Daily.gs', 'student/Confirm.gs', 'student/PathTests.gs'],
  guest: ['shared/Catalogue.gs', 'shared/Facts.gs', 'shared/Gemini.gs', 'shared/Chat.gs', 'guest/Code.gs'],
};

/** Same rules as Utilities.parseCsv: quoted cells may hold commas, quotes and new lines. */
function parseCsv(text) {
  const rows = [[]];
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    rows.at(-1).push(quoted === undefined ? plain : quoted.replace(/""/g, '"'));
    if (end === '') break;
    if (end !== ',') rows.push([]);
  }
  return rows.at(-1).join('') ? rows : rows.slice(0, -1);
}

/** Runs one app against small in-memory stand-ins for the Google services. */
function load({ app = 'student', settings = {}, gemini, csv = EVENTS_CSV, now = '2026-12-28T10:00:00Z' } = {}) {
  const store = (data) => ({
    getProperty: (k) => (k in data ? data[k] : null),
    setProperty: (k, v) => { data[k] = String(v); },
    deleteAllProperties: () => Object.keys(data).forEach((k) => delete data[k]),
  });
  const world = {
    now: Date.parse(now), settings: { GEMINI_API_KEY: 'test-key', CATALOGUE_SHEET_ID: 'catalogue', ...settings }, csv,
    triggers: [], rows: [], tabs: {}, files: {}, user: {}, userKey: 'user-1', cache: {}, requests: [], catalogueReads: 0,
    scriptLocked: false, userLocked: false, authorized: true, slept: 0,
    calendars: [{ id: 'noa@example.com', summary: 'Noa', primary: true, accessRole: 'owner' }], busy: {}, holds: {}, inserts: 0, updates: 0, calendarDown: 0, uuid: 0,
    drafts: {}, draftsMade: 0, mail: [], queries: [], opened: 0, primary: [],
  };
  const lock = (name) => () => {
    const mine = { held: false };
    const take = () => { if (world[name]) return false; world[name] = mine.held = true; return true; };
    return {
      tryLock: take,
      waitLock: () => { if (!take()) throw new Error('Lock timeout'); },
      releaseLock: () => { if (mine.held) world[name] = mine.held = false; },
    };
  };
  const cache = {
    get: (k) => (world.cache[k] && world.cache[k].until > world.now ? world.cache[k].value : null),
    put: (k, value, seconds) => { world.cache[k] = { value, until: world.now + seconds * 1000 }; },
    remove: (k) => { delete world.cache[k]; },
  };
  const up = () => { if (world.calendarDown > 0) { world.calendarDown--; throw new Error('Service error'); } };
  class Clock extends Date {
    constructor(...args) { if (args.length) super(...args); else super(world.now); }
    static now() { return world.now; }
  }
  const context = vm.createContext({
    Date: Clock,
    console: { log() {}, warn() {}, error() {} },
    PropertiesService: { getScriptProperties: () => store(world.settings), getUserProperties: () => store(world.user) },
    CacheService: { getScriptCache: () => cache, getUserCache: () => cache },
    HtmlService: { createHtmlOutputFromFile: (name) => ({ getContent: () => read('src/student/' + name + '.html') }) },
    Calendar: {
      CalendarList: { list: () => { up(); return { items: world.calendars }; } },
      Freebusy: { query: (body) => {
        up();
        const inside = (b) => Date.parse(b.start) < Date.parse(body.timeMax) && Date.parse(b.end) > Date.parse(body.timeMin);
        return { calendars: Object.fromEntries(body.items.map(({ id }) => [id, world.busy[id] === 'error'
          ? { errors: [{ reason: 'notFound' }] } : { busy: (world.busy[id] || []).filter(inside) }])) };
      } },
      Events: {
        insert: (body) => {
          up();
          if (world.holds[body.id]) throw new Error('The requested identifier already exists.');
          world.inserts++;
          world.holds[body.id] = { status: 'confirmed', ...JSON.parse(JSON.stringify(body)) };
        },
        get: (calendar, id) => {
          up();
          const hold = world.holds[id];
          if (!hold) throw new Error('Not Found');
          const zoned = (t) => (t.dateTime && !/[Z+]/.test(t.dateTime) ? { dateTime: t.dateTime + '+02:00' } : t);
          return { ...hold, start: zoned(hold.start), end: zoned(hold.end) };
        },
        remove: (calendar, id) => { up(); world.holds[id].status = 'cancelled'; },
        update: (body, calendar, id) => { up(); world.updates++; world.holds[id] = JSON.parse(JSON.stringify(body)); },
        // The holds and world.primary, as Google lists them when only times are asked for.
        list: (calendar, { timeMin, timeMax, fields }) => {
          up();
          if (/summary|description|items\(\*/.test(fields || 'items(*')) throw new Error('This asks for more than times.');
          const time = (side) => Date.parse(side.date ? side.date + 'T00:00:00+02:00' : /[Z+]/.test(side.dateTime) ? side.dateTime : side.dateTime + '+02:00');
          const zoned = (side) => (side.date ? side : { dateTime: new Date(time(side)).toISOString() });
          return { items: [...Object.values(world.holds), ...world.primary]
            .filter((item) => time(item.start) < Date.parse(timeMax) && time(item.end) > Date.parse(timeMin))
            .map(({ id, status, transparency, start, end, attendees }) => ({ id, status, transparency, start: zoned(start), end: zoned(end), attendees })) };
        },
      },
    },
    Gmail: { Users: {
      Messages: {
        list: (me, { q }) => { world.queries.push(q); return { messages: world.mail.map(({ id }) => ({ id })) }; },
        get: (me, id) => {
          world.opened++;
          const { from, results, subject, text = '', html = '', date = '2027-01-05T09:00:00+02:00' } = world.mail.find((item) => item.id === id);
          const part = (mimeType, body) => ({ mimeType, body: { data: [...Buffer.from(body)] } });
          return { id, internalDate: String(Date.parse(date)), payload: { mimeType: 'multipart/alternative',
            headers: [['From', from], ['Subject', subject], ['Authentication-Results', results]].filter(([, value]) => value).map(([name, value]) => ({ name, value })),
            parts: [text && part('text/plain', text), html && part('text/html', html)].filter(Boolean) } };
        },
      },
      Drafts: {
        create: ({ message }) => {
          const id = 'r-' + (++world.draftsMade);
          world.drafts[id] = Buffer.from(message.raw, 'base64url').toString();
          return { id };
        },
        get: (me, id) => {
          if (!world.drafts[id]) throw new Error('Requested entity was not found.');
          const [head, body] = world.drafts[id].split('\r\n\r\n');
          const headers = head.replace(/\r\n /g, ' ').split('\r\n').map((line) => ({ name: line.split(': ')[0], value: line.slice(line.indexOf(': ') + 2) }));
          return { id, message: { payload: { mimeType: 'text/plain', headers, body: { data: [...Buffer.from(body, 'base64')] } } } };
        },
        list: (me, { q }) => ({ drafts: Object.keys(world.drafts).filter((id) => world.drafts[id].includes('To: ' + q.slice(3) + '\r\n')).map((id) => ({ id })) }),
        remove: (me, id) => { delete world.drafts[id]; },
      },
    } },
    LockService: { getUserLock: lock('userLocked'), getScriptLock: lock('scriptLocked') },
    Session: { getTemporaryActiveUserKey: () => world.userKey, getActiveUser: () => ({ getEmail: () => 'noa@example.com' }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (algorithm, text) => [...createHash(algorithm).update(text).digest()],
      base64Encode: (text) => Buffer.from(text).toString('base64'),
      base64Decode: (text) => [...Buffer.from(text, 'base64')],
      newBlob: (bytes) => ({ getDataAsString: () => Buffer.from(bytes).toString() }),
      base64EncodeWebSafe: (bytes) => Buffer.from(bytes).toString('base64url'),
      formatDate: (date, timeZone, pattern) => {
        const text = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(date);
        return text.slice(0, pattern.length);
      },
      parseCsv,
      Charset: { UTF_8: 'utf8' },
      getUuid: () => '00000000-0000-4000-8000-' + String(++world.uuid).padStart(12, '0'),
      parseDate: (text) => new Date(text.replace(' ', 'T') + ':00+02:00'), // Winter time in Israel, as in every test.
      sleep: (ms) => { world.now += ms; world.slept += ms; },
    },
    Sheets: { Spreadsheets: {
      create: () => {
        world.files.s1 = { trashed: false, webViewLink: 'https://sheet' };
        world.tabs = { Log: true };
        return { spreadsheetId: 's1' };
      },
      get: () => ({ sheets: Object.keys(world.tabs).map((title) => ({ properties: { title } })) }),
      batchUpdate: (body) => body.requests.forEach((r) => { world.tabs[r.addSheet.properties.title] = []; }),
      Values: {
        append: (body, id, range) => {
          const tab = range.split('!')[0];
          (tab === 'Log' ? world.rows : world.tabs[tab]).push(...JSON.parse(JSON.stringify(body.values)));
        },
        update: (body, id, range) => {
          const [tab, cells] = range.split('!');
          const cell = /^([A-Z])(\d+)(:[A-Z]\d+)?$/.exec(cells);
          if (!cell || body.values.length > 1) { world.tabs[tab] = JSON.parse(JSON.stringify(body.values)); return; }
          const line = world.tabs[tab][cell[2] - 1] || (world.tabs[tab][cell[2] - 1] = []);
          body.values[0].forEach((value, i) => { line[cell[1].charCodeAt(0) - 65 + i] = value; });
        },
        get: (id, range) => {
          const tab = range.split('!')[0];
          if (tab === 'Log') return { values: world.rows };
          if (!world.tabs[tab]) throw new Error('Unable to parse range: ' + range);
          return { values: world.tabs[tab] };
        },
      },
    } },
    Drive: { Files: {
      get: (id) => { if (!world.files[id]) throw new Error('File not found: ' + id); return world.files[id]; },
      update: (body, id) => Object.assign(world.files[id], body),
    } },
    ScriptApp: {
      newTrigger: (name) => {
        const builder = { timeBased: () => builder, everyDays: () => builder, atHour: () => builder, after: () => builder,
          create: () => world.triggers.push({ getHandlerFunction: () => name }) };
        return builder;
      },
      getProjectTriggers: () => [...world.triggers],
      deleteTrigger: (t) => { world.triggers = world.triggers.filter((x) => x !== t); },
      invalidateAuth: () => { world.authorized = false; },
    },
    UrlFetchApp: { fetch: (url, options) => {
      if (url.startsWith('https://docs.google.com/')) {
        world.catalogueReads++;
        if (world.csv === null) throw new Error('Address unavailable');
        return { getResponseCode: () => 200, getContentText: () => world.csv };
      }
      world.requests.push({ url, options, body: JSON.parse(options.payload), scriptLocked: world.scriptLocked });
      const reply = typeof gemini === 'function' ? gemini(world.requests.at(-1).body, world.requests.length)
        : Array.isArray(gemini) ? gemini[world.requests.length - 1] : gemini;
      return { getResponseCode: () => reply.status, getContentText: () => JSON.stringify(reply.body || {}) };
    } },
  });
  const files = APPS[app];
  files.forEach((file) => vm.runInContext(read('src/' + file), context, { filename: file }));
  return { app: context, world, plain: (value) => JSON.parse(JSON.stringify(value)) };
}

/** One CSV line, starting from a complete event. */
function row(changes = {}) {
  const event = {
    id: 'e1', title: 'Test event', fields: 'cybersecurity', start_date: '2027-01-14', start_time: '18:00', online: 'yes',
    price_ils: '0', source_name: 'Source', source_url: 'https://example.com/e1', checked_on: '2026-12-27',
    ...changes,
  };
  return HEADER.split(',').map((name) => '"' + String(event[name] || '').replace(/"/g, '""') + '"').join(',');
}

const sheet = (...rows) => [HEADER, ...rows].join('\n');
/** One Gemini answer with one or more tool calls. */
const calls = (...list) => ({ status: 200, body: { candidates: [{ content: { role: 'model',
  parts: list.map(([name, args], i) => ({ functionCall: { name, args }, ...(i === 0 && { thoughtSignature: 'signed' }) })) } }] } });
const call = (name, args) => calls([name, args]);

module.exports = { load, row, sheet, call, calls, EVENTS_CSV };
