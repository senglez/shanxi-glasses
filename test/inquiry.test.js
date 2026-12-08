// Run with `npm test` (Node's built-in test runner, no extra dependencies).
const test = require('node:test');
const assert = require('node:assert/strict');
const { combineMessage, HEARD_OPTIONS } = require('../src/lib/inquiry');

test('home form: products and requirements are both kept in message', () => {
  assert.equal(
    combineMessage('TMB-PUM-001, TMB-MOS-001', 'Gift box with our logo'),
    'Products / item codes: TMB-PUM-001, TMB-MOS-001\n\nPackaging or customization: Gift box with our logo'
  );
});

test('contact and product forms: requirements alone are unchanged', () => {
  assert.equal(combineMessage('', 'Please quote 500 vases'), 'Please quote 500 vases');
});

test('optional "How did you hear about us?" is appended when valid', () => {
  assert.equal(
    combineMessage('', 'Please quote 500 vases', 'ChatGPT or another AI assistant'),
    'Please quote 500 vases\n\nHow did you hear about us: ChatGPT or another AI assistant'
  );
});

test('unknown heard-about values are dropped', () => {
  assert.equal(combineMessage('', 'Please quote 500 vases', '<script>'), 'Please quote 500 vases');
});

test('the client copy in site.js uses the same options', () => {
  const js = require('fs').readFileSync(require('path').join(__dirname, '../public/js/site.js'), 'utf8');
  for (const o of HEARD_OPTIONS) assert.ok(js.includes(`'${o}'`), o);
  const form = require('fs').readFileSync(require('path').join(__dirname, '../views/partials/inquiry-form.ejs'), 'utf8');
  for (const o of HEARD_OPTIONS) assert.ok(form.includes(`'${o}'`), o);
});
