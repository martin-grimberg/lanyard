/**
 * Lanyard, guest demo. Phase 1: opens without signing in.
 *
 * This is a separate Apps Script project. It runs as its owner, so its manifest
 * must never list a Calendar or Gmail scope. test/manifests.test.js checks that.
 */

function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Lanyard guest demo')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Proves the server answers a visitor who has not signed in. */
function checkServer() {
  return 'The server answered at ' + Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'HH:mm:ss') + '.';
}
