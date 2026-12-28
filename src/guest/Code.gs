/**
 * Lanyard, guest demo: the real event catalogue and three fictional students.
 *
 * This is a separate Apps Script project. It runs as its owner, so its manifest
 * must never list a Calendar, Gmail or Drive scope. test/manifests.test.js
 * checks that. Its one permission lets it read the public event sheet.
 */

/** Fictional students. Never replace them with real people. */
const GUEST_STUDENTS = [
  {
    name: 'Noa', about: 'Second-year information science student who wants a first SOC job.',
    interests: ['cybersecurity', 'networks', 'applied-ai'], level: 'beginner', budget: '100',
    areas: ['tel-aviv', 'online'], languages: ['hebrew', 'english'],
  },
  {
    name: 'Amir', about: 'Final-year computer science student who builds models and websites.',
    interests: ['machine-learning', 'data', 'web', 'data-science'], level: 'advanced', budget: '500',
    areas: ['north', 'online'], languages: ['hebrew', 'english'],
  },
  {
    name: 'Dana', about: 'Curious about people and information, and new to tech events.',
    interests: ['human-centered-ai', 'digital-humanities', 'internet-psychology', 'information-ethics', 'knowledge-management'],
    level: 'beginner', budget: 'unknown', areas: ['tel-aviv', 'jerusalem'], languages: ['hebrew'],
  },
];

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Lanyard guest demo')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
