const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const vm = require('node:vm');

const read = (path) => readFileSync(join(__dirname, '..', path), 'utf8');
const EVENTS_CSV = read('test/fixtures/events.csv');
const HEADER = EVENTS_CSV.split('\n')[0];

const APPS = {
  student: ['shared/Catalogue.gs', 'student/Code.gs', 'student/Gemini.gs', 'student/Profile.gs', 'student/Chat.gs'],
  guest: ['shared/Catalogue.gs', 'guest/Code.gs'],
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
    scriptLocked: false, userLocked: false, authorized: true,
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
  class Clock extends Date {
    constructor(...args) { if (args.length) super(...args); else super(world.now); }
    static now() { return world.now; }
  }
  const context = vm.createContext({
    Date: Clock,
    console: { log() {}, warn() {}, error() {} },
    PropertiesService: { getScriptProperties: () => store(world.settings), getUserProperties: () => store(world.user) },
    CacheService: { getScriptCache: () => ({
      get: (k) => (world.cache[k] && world.cache[k].until > world.now ? world.cache[k].value : null),
      put: (k, value, seconds) => { world.cache[k] = { value, until: world.now + seconds * 1000 }; },
      remove: (k) => { delete world.cache[k]; },
    }) },
    LockService: { getUserLock: lock('userLocked'), getScriptLock: lock('scriptLocked') },
    Session: { getTemporaryActiveUserKey: () => world.userKey, getActiveUser: () => ({ getEmail: () => 'noa@example.com' }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (algorithm, text) => [...createHash(algorithm).update(text).digest()],
      base64EncodeWebSafe: (bytes) => Buffer.from(bytes).toString('base64url'),
      formatDate: (date, timeZone, pattern) => {
        const text = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(date);
        return text.slice(0, pattern.length);
      },
      parseCsv,
      sleep: (ms) => { world.now += ms; },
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
        append: (body) => { world.rows.push(...body.values); },
        update: (body, id, range) => { world.tabs[range.split('!')[0]] = JSON.parse(JSON.stringify(body.values)); },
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
      const reply = Array.isArray(gemini) ? gemini[world.requests.length - 1] : gemini;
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
    id: 'e1', title: 'Test event', fields: 'cybersecurity', start_date: '2027-01-14', start_time: '18:00', online: 'TRUE',
    price_ils: '0', status: 'confirmed', source_name: 'Source', source_url: 'https://example.com/e1', checked_on: '2026-12-27',
    ...changes,
  };
  return HEADER.split(',').map((name) => '"' + String(event[name] || '').replace(/"/g, '""') + '"').join(',');
}

const sheet = (...rows) => [HEADER, ...rows].join('\n');
const call = (name, args) => ({ status: 200, body: { candidates: [{ content: { parts: [{ functionCall: { name, args } }] } }] } });

module.exports = { load, row, sheet, call, EVENTS_CSV };
