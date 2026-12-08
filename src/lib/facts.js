// Product facts with their evidence status, built from the product record (columns + spec lines).
// The product page, collection pages, home page, llms files and JSON-LD all use this, so a product's
// MOQ, material, process and care information comes from one place.
const { parseSpecs } = require('./util');

const EVIDENCE_LABELS = {
  factory: 'Factory-provided specification',
  report: 'Supported by an available report',
  '': 'Confirmation required',
};

const MIXED_DEFAULT =
  'Mixed-color and mixed-design arrangements are subject to confirmation. Do not assume that combining designs reduces the minimum quantity for each design.';

const CUSTOMIZATION_NOTE =
  'Customization options depend on the design and order quantity. Changes to size, decoration or materials require a separate feasibility review and may require new samples or testing.';

function spec(specs, ...keys) {
  for (const k of keys) {
    const hit = specs.find((s) => s.k.toLowerCase() === k.toLowerCase());
    if (hit && hit.v) return hit.v;
  }
  return null;
}

// "20,000 pcs per design" -> "20,000 pieces per design"
const pieces = (t) => (t ? String(t).replace(/\bpcs\b/gi, 'pieces') : t);

function fmtCheckedDate(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
  if (!m) return null;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}`;
}

// Care sentence written from the factory values, attributed to the factory. Never upgraded to a test result.
function careSummary(household, commercial, evidenceType) {
  if (!household && !commercial) return null;
  const h = (household || '').toLowerCase();
  const c = (commercial || '').toLowerCase();
  const from = evidenceType === 'report' ? 'The supporting report states' : 'According to factory data,';
  if (h.startsWith('no')) {
    return `${from} this design is hand wash only${c.startsWith('not tested') ? ' and has not been tested in commercial dishwashers' : ''}.`;
  }
  if (h.startsWith('suitable') || h.startsWith('yes')) {
    const both = c.startsWith('suitable') || c.startsWith('yes');
    const who = evidenceType === 'report' ? 'The supporting report states' : 'The factory states';
    return `${who} that this design is suitable for household${both ? ' and commercial' : ''} dishwashers.`;
  }
  return null;
}

// Short care text for tables.
function careShort(household, commercial, evidenceType) {
  const h = (household || '').toLowerCase();
  const c = (commercial || '').toLowerCase();
  const tag = evidenceType === 'report' ? 'per available report' : 'factory data';
  if (h.startsWith('no')) return `Hand wash only (${tag})`;
  if (h.startsWith('suitable') || h.startsWith('yes')) {
    return `Suitable for household${c.startsWith('suitable') || c.startsWith('yes') ? ' and commercial' : ''} dishwashers (${evidenceType === 'report' ? 'per available report' : 'factory statement'})`;
  }
  return 'Confirmation required';
}

function productFacts(p) {
  const specs = parseSpecs(p.specs);
  const type = EVIDENCE_LABELS[p.evidence_type || ''] ? p.evidence_type || '' : '';
  const household = spec(specs, 'Household dishwasher', 'Dishwasher safe');
  const commercial = spec(specs, 'Commercial dishwasher');
  const thermal = spec(specs, 'Thermal shock resistance');
  const moq = pieces(p.moq) || null;
  return {
    sku: p.sku || null,
    name: p.name,
    material: p.material || null,
    forming: spec(specs, 'Forming'),
    decoration: spec(specs, 'Decoration'),
    capacity: spec(specs, 'Capacity'),
    rimDecoration: spec(specs, 'Decoration within 20 mm of rim'),
    madeBy: spec(specs, 'Made by'),
    moq,
    moqSentence: moq ? `Minimum quantity: ${moq.replace(/\.$/, '')}.` : null,
    moqPerColor: pieces(p.moq_per_color) || null,
    mixedRule: p.mixed_order_rule || null,
    mixedText: p.mixed_order_rule || MIXED_DEFAULT,
    household,
    commercial,
    thermal,
    care: careSummary(household, commercial, type),
    careShort: careShort(household, commercial, type),
    careConfirm: household || commercial ? 'Ask us to confirm the supporting documentation for your selected specification.' : 'Care instructions are confirmed for your selected specification.',
    evidence: {
      type,
      label: EVIDENCE_LABELS[type],
      source: p.evidence_source || null,
      checked: p.evidence_checked_date || null,
      checkedText: fmtCheckedDate(p.evidence_checked_date),
    },
  };
}

// One line for llms files: what is known and how it is supported.
function factsLines(f) {
  const out = [];
  if (f.sku) out.push(`Item code: ${f.sku}`);
  if (f.material) out.push(`Material: ${f.material}`);
  if (f.forming) out.push(`Forming: ${f.forming}`);
  if (f.decoration) out.push(`Decoration: ${f.decoration}`);
  if (f.moqSentence) out.push(f.moqSentence + ' ' + f.mixedText);
  if (f.care) out.push(`Care: ${f.care}`);
  out.push(`Evidence status: ${f.evidence.label}${f.evidence.source ? ' (' + f.evidence.source + ')' : ''}${f.evidence.checked ? ', source checked ' + f.evidence.checked : ''}`);
  return out;
}

// Markdown comparison table for buyer guides: {{compare-designs: TMB-MOS-001, TMB-PUM-001}} in a post body
// is replaced with live product facts, so the guide never repeats a stale MOQ or care value.
function renderFactTokens(body, products, urlFor) {
  return String(body || '').replace(/\{\{compare-designs:\s*([A-Z0-9,\s-]+)\}\}/g, (all, list) => {
    const rows = list.split(',').map((x) => x.trim()).filter(Boolean).map((sku) => products.find((p) => p.sku === sku)).filter(Boolean);
    if (!rows.length) return '';
    const cell = (t) => String(t || 'Confirmation required').replace(/\|/g, '/');
    return [
      '| Example design | Material | Decoration | Published MOQ | Care information | What to confirm |',
      '|---|---|---|---|---|---|',
      ...rows.map((p) => {
        const f = productFacts(p);
        return `| [${f.name} (${f.sku})](${urlFor(p)}) | ${cell(f.material)} | ${cell(f.decoration)} | ${cell(f.moq)} | ${cell(f.careShort)} | Mixed-order rules, packaging and ${f.evidence.type === 'report' ? 'report scope' : 'supporting documentation'} |`;
      }),
    ].join('\n');
  });
}

module.exports = { productFacts, factsLines, renderFactTokens, EVIDENCE_LABELS, MIXED_DEFAULT, CUSTOMIZATION_NOTE, pieces };
