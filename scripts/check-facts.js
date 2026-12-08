#!/usr/bin/env node
// Checks that each product's MOQ, mixed-order note, care text and evidence label match across the built
// pages: product page, collection tables, home page, buyer's guide and llms-full.txt. Also fails on
// phrases that were removed because they overstated evidence or customization.
// Run after a build:  SITE_URL=http://localhost:8080 npm run build:static && npm run check:facts
const fs = require('fs'), path = require('path');
process.chdir(path.join(__dirname, '..'));
const { db } = require('../src/db');
const { productFacts } = require('../src/lib/facts');
const { productUrl } = require('../src/lib/seo');
const { COLLECTIONS } = require('../src/lib/catalog');
const read = (u) => fs.readFileSync(path.join('dist', u, 'index.html'), 'utf8');
const txt = (h) => h.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<\/?span[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const cats = Object.fromEntries(db.prepare('select id, slug from categories').all().map((c) => [c.id, c]));
const prods = db.prepare('select * from products where published = 1').all();
const llms = fs.readFileSync('dist/llms-full.txt', 'utf8');
const problems = []; let checked = 0;
for (const p of prods) {
  const f = productFacts(p); const t = txt(read(productUrl(p, cats[p.category_id])));
  checked++;
  if (f.moq && !t.includes('MOQ ' + f.moq)) problems.push(`${p.slug}: keyfacts MOQ`);
  if (f.moqSentence && !t.includes(f.moqSentence)) problems.push(`${p.slug}: order facts MOQ`);
  if (!t.includes(f.mixedText)) problems.push(`${p.slug}: mixed text`);
  if (f.care && !t.includes(f.care)) problems.push(`${p.slug}: care`);
  if (!t.includes('Information source ' + f.evidence.label)) problems.push(`${p.slug}: evidence label`);
  if (f.moqSentence && !llms.includes(f.moqSentence)) problems.push(`${p.slug}: llms-full MOQ`);
  if (f.care && !llms.includes('Care: ' + f.care)) problems.push(`${p.slug}: llms-full care`);
}
for (const c of COLLECTIONS) {
  const t = txt(read('/collections/' + c.slug));
  for (const sku of c.skus) { const p = prods.find((x) => x.sku === sku); if (!p) continue; const f = productFacts(p);
    const esc = (x) => String(x || 'Confirmation required').replace(/[()]/g, '.');
    const row = new RegExp(`${esc(f.name)} ${sku} ${esc(f.material)} ${esc(f.decoration)} ${esc(f.moq)} ${esc(f.careShort)} ${f.evidence.label}`);
    if (!row.test(t)) problems.push(`collection ${c.slug}: row ${sku}`); checked++; }
}
const home = txt(read('/')); for (const sku of ['TMB-PUM-001', 'TMB-MOS-001']) { const f = productFacts(prods.find((x) => x.sku === sku)); if (!home.includes(sku + ' ' + f.moq)) problems.push('home MOQ ' + sku); }
const guide = txt(read('/blog/hand-painted-glassware-wholesale-buyers-guide'));
for (const sku of ['TMB-MOS-001', 'TMB-PUM-001']) { const f = productFacts(prods.find((x) => x.sku === sku)); if (!guide.includes(`(${sku}) ${f.material} ${f.decoration} ${f.moq} ${f.careShort}`)) problems.push('guide row ' + sku); }
if (guide.includes('{{')) problems.push('guide token not expanded');
// Phrases that must be gone everywhere.
const banned = ['All specifications can be adjusted', 'Yes, tested', 'colors and designs can be mixed', 'Colors and designs can be mixed in one order', 'tested for commercial dishwashers', 'OEM/ODM glassware manufacturing', 'fully dishwasher safe'];
const all = []; (function walk(d) { for (const x of fs.readdirSync(d)) { const q = path.join(d, x); fs.statSync(q).isDirectory() ? walk(q) : /\.(html|txt|xml)$/.test(q) && all.push(q); } })('dist');
for (const file of all) { const h = fs.readFileSync(file, 'utf8'); for (const b of banned) if (h.includes(b)) problems.push(`${file}: "${b}"`); }
console.log('checked', checked, 'items;', problems.length, 'problems'); problems.slice(0, 30).forEach((x) => console.log(' -', x));
process.exitCode = problems.length ? 1 : 0;
