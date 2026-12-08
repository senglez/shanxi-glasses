const test = require('node:test');
const assert = require('node:assert/strict');
const { productFacts, renderFactTokens, MIXED_DEFAULT } = require('../src/lib/facts');

const mosaic = {
  sku: 'TMB-MOS-001', name: 'Multicolor Mosaic Tumbler', material: 'Soda-lime glass', moq: '20,000 pcs per design',
  evidence_type: 'factory', evidence_source: 'Partner factory data sheet', evidence_checked_date: '2026-11-18',
  specs: 'Forming: Pressed\nDecoration: Hand-painted\nHousehold dishwasher: No, hand wash only (factory data)\nCommercial dishwasher: Not tested (factory data)',
};
const pumpkin = {
  sku: 'TMB-PUM-001', name: 'Pumpkin Glass Tumbler', material: 'Borosilicate glass', moq: '500 pcs per design',
  evidence_type: 'factory', evidence_source: 'Partner factory data sheet', evidence_checked_date: '2026-11-18',
  specs: 'Forming: Blown\nDecoration: Raised 3D glass appliqués\nHousehold dishwasher: Suitable (factory statement)\nCommercial dishwasher: Suitable (factory statement)',
};

test('MOQ is stated per design and mixed orders are not assumed', () => {
  const f = productFacts(mosaic);
  assert.equal(f.moqSentence, 'Minimum quantity: 20,000 pieces per design.');
  assert.equal(f.mixedText, MIXED_DEFAULT);
});

test('a documented mixed-order rule replaces the default caution', () => {
  const f = productFacts({ ...mosaic, mixed_order_rule: 'Up to 4 designs per order; each design needs 20,000 pieces.' });
  assert.equal(f.mixedText, 'Up to 4 designs per order; each design needs 20,000 pieces.');
});

test('factory care data stays attributed to the factory', () => {
  assert.match(productFacts(mosaic).care, /^According to factory data, this design is hand wash only/);
  assert.match(productFacts(pumpkin).care, /^The factory states that this design is suitable for household and commercial dishwashers/);
  assert.equal(productFacts(pumpkin).evidence.label, 'Factory-provided specification');
});

test('no evidence means confirmation required, not "not tested"', () => {
  const f = productFacts({ name: 'Old item', specs: 'Dishwasher safe: Confirmation required' });
  assert.equal(f.evidence.label, 'Confirmation required');
  assert.equal(f.care, null);
  assert.equal(f.careShort, 'Confirmation required');
});

test('only a real report gets the report label', () => {
  assert.equal(productFacts({ ...pumpkin, evidence_type: 'report' }).evidence.label, 'Supported by an available report');
  assert.equal(productFacts({ ...pumpkin, evidence_type: 'certified' }).evidence.label, 'Confirmation required');
});

test('guide comparison table uses live product values', () => {
  const md = renderFactTokens('x\n{{compare-designs: TMB-MOS-001, TMB-PUM-001}}\ny', [mosaic, pumpkin], (p) => '/p/' + p.sku);
  assert.match(md, /\| \[Multicolor Mosaic Tumbler \(TMB-MOS-001\)\]\(\/p\/TMB-MOS-001\) \| Soda-lime glass \| Hand-painted \| 20,000 pieces per design \| Hand wash only \(factory data\) \|/);
  assert.match(md, /\| 500 pieces per design \| Suitable for household and commercial dishwashers \(factory statement\) \|/);
});
