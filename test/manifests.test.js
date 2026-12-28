const { test } = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const manifest = (app) => JSON.parse(readFileSync(join(__dirname, '../src', app, 'appsscript.json'), 'utf8'));

test('the guest demo can only read web addresses and opens without sign-in', () => {
  const guest = manifest('guest');
  assert.deepStrictEqual(guest.oauthScopes, ['https://www.googleapis.com/auth/script.external_request']);
  assert.strictEqual(guest.dependencies, undefined);
  assert.strictEqual(guest.webapp.access, 'ANYONE_ANONYMOUS');
});

test('the student app runs as the signed-in student with narrow permissions', () => {
  const student = manifest('student');
  assert.strictEqual(student.webapp.executeAs, 'USER_ACCESSING');
  for (const broad of ['https://mail.google.com/', 'https://www.googleapis.com/auth/drive', 'https://www.googleapis.com/auth/calendar']) {
    assert.ok(!student.oauthScopes.includes(broad), broad);
  }
});
