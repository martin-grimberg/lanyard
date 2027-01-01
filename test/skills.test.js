const { test } = require('node:test');
const assert = require('node:assert');
const { readFileSync, readdirSync } = require('node:fs');

test('each skill has a name that matches its folder, and a description', () => {
  const skills = readdirSync('.claude/skills');
  assert.deepStrictEqual(skills.sort(), ['evaluate-event', 'verify-event']);
  for (const name of skills) {
    const [, top] = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync('.claude/skills/' + name + '/SKILL.md', 'utf8'));
    assert.match(top, new RegExp('^name: ' + name + '$', 'm'));
    assert.match(top, /^description: .{40,}$/m);
  }
});
