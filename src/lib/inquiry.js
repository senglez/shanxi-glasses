// Builds the single `message` field that every receiver stores (database, email, Google Sheet).
// Keep in sync with combineMessage() in public/js/site.js, which does the same on static hosting.
const HEARD_OPTIONS = Object.freeze([
  'Google or another search engine',
  'ChatGPT or another AI assistant',
  'Social media',
  'Referral',
  'Other',
]);

function combineMessage(products, requirements, heard) {
  const parts = [];
  if (products) parts.push('Products / item codes: ' + products);
  if (requirements) parts.push(products ? 'Packaging or customization: ' + requirements : requirements);
  if (heard && HEARD_OPTIONS.includes(heard)) parts.push('How did you hear about us: ' + heard);
  return parts.join('\n\n');
}

module.exports = { combineMessage, HEARD_OPTIONS };
