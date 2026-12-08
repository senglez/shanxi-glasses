const express = require('express');
const config = require('../config');
const { db, getSettings } = require('../db');
const { productUrl } = require('../lib/seo');
const { isoDate, xmlEscape, plain, parseSpecs, priceRange } = require('../lib/util');

const { COLLECTIONS, collectionPath } = require('../lib/catalog');
const { productFacts, factsLines, renderFactTokens } = require('../lib/facts');
const router = express.Router();

const all = {
  cats: () => db.prepare('SELECT * FROM categories WHERE published = 1 ORDER BY sort, name').all(),
  products: () => db.prepare('SELECT * FROM products WHERE published = 1 ORDER BY sort, id DESC').all(),
  posts: () => db.prepare('SELECT * FROM posts WHERE published = 1 ORDER BY published_at DESC').all(),
  faqs: () => db.prepare('SELECT * FROM faqs WHERE published = 1 ORDER BY sort, id').all(),
};

// One group for every crawler. The site allows search, user-triggered and training crawlers alike, as before;
// named groups only repeated `Allow: /` and, because a named group replaces the `*` group for that bot,
// they dropped the thank-you, download and search-result rules. robots.txt does not protect private pages:
// /admin keeps its own login.
router.get('/robots.txt', (req, res) => {
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /thank-you',
    'Disallow: /catalog-download',
    'Disallow: /downloads/',
    'Disallow: /products?q=',
    'Disallow: /products/?q=',
    '',
    `Sitemap: ${config.SITE_URL}/sitemap.xml`,
    '',
  ];
  res.type('text/plain').send(lines.join('\n'));
});
router.get('/sitemap.xml', (req, res) => {
  const cats = all.cats();
  const byId = Object.fromEntries(cats.map((c) => [c.id, c]));
  const now = new Date().toISOString();
  const urls = [
    { loc: '/', lastmod: now, pri: '1.0' },
    { loc: '/products', lastmod: now, pri: '0.9' },
    { loc: '/oem-custom-glassware', pri: '0.8' },
    { loc: '/about', pri: '0.7' },
    { loc: '/faq', pri: '0.7' },
    { loc: '/blog', lastmod: now, pri: '0.7' },
    { loc: '/contact', pri: '0.8' },
    { loc: '/catalog', pri: '0.7' },
    { loc: '/privacy-policy', pri: '0.2' },
    ...COLLECTIONS.map((c) => ({ loc: collectionPath(c), lastmod: now, pri: '0.8' })),
    ...cats.map((c) => ({ loc: '/products/' + c.slug, lastmod: isoDate(c.updated_at), pri: '0.8' })),
    ...all.products().map((p) => ({
      loc: productUrl(p, byId[p.category_id]),
      lastmod: isoDate(p.updated_at),
      pri: '0.7',
      img: p.image,
    })),
    ...all.posts().map((p) => ({ loc: '/blog/' + p.slug, lastmod: isoDate(p.updated_at), pri: '0.6' })),
  ];
  const abs = (u) => (/^https?:/.test(u) ? u : config.SITE_URL + u);
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...urls.map(
      (u) =>
        `<url><loc>${xmlEscape(abs(u.loc))}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<priority>${u.pri}</priority>${
          u.img ? `<image:image><image:loc>${xmlEscape(abs(u.img))}</image:loc></image:image>` : ''
        }</url>`
    ),
    '</urlset>',
  ].join('\n');
  res.type('application/xml').send(xml);
});

router.get('/feed.xml', (req, res) => {
  const s = getSettings();
  const items = all.posts().slice(0, 30);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>${xmlEscape(s.site_name)} Insights</title>
<link>${config.SITE_URL}/blog</link>
<atom:link href="${config.SITE_URL}/feed.xml" rel="self" type="application/rss+xml"/>
<description>${xmlEscape(s.tagline)}</description>
<language>en</language>
${items
  .map(
    (p) => `<item><title>${xmlEscape(p.title)}</title><link>${config.SITE_URL}/blog/${p.slug}</link><guid>${config.SITE_URL}/blog/${p.slug}</guid><pubDate>${new Date(isoDate(p.published_at)).toUTCString()}</pubDate><description>${xmlEscape(p.excerpt || plain(p.body))}</description></item>`
  )
  .join('\n')}
</channel></rss>`;
  res.type('application/rss+xml').send(xml);
});

// llms.txt: a Markdown map of the site for LLMs (https://llmstxt.org)
router.get('/llms.txt', (req, res) => {
  const s = getSettings();
  const cats = all.cats();
  const byId = Object.fromEntries(cats.map((c) => [c.id, c]));
  const u = (p) => config.SITE_URL + p;
  const out = [
    `# ${s.site_name}`,
    '',
    `> ${s.home_description}`,
    '',
    'Shanxi Glassworks is a glassware sourcing and export business based in Qixian, Shanxi, China. It is not the manufacturer of every item: it coordinates product selection, sampling, production follow-up and export with partner factories. The catalog items with item codes are made by the partner factory Shanxi Qiansheng Glassware Co., Ltd. in Qixian; Durian Cat is that factory\'s brand, not a Shanxi Glassworks brand.',
    '',
    'Minimum quantities are set per design and differ by product. Each product page lists its minimum quantity, process, care information and the source of that information. Mixed-color and mixed-design arrangements are confirmed per order.',
    '',
    `- Contact: ${s.contact_email}${s.phone ? ' / ' + s.phone : ''}`,
    `- Request a quote (send item codes, quantity per design, destination market and customization needs): ${u('/contact')}`,
    `- Full content for LLMs: ${u('/llms-full.txt')}`,
    '',
    '## Product categories',
    ...cats.map((c) => `- [${c.name}](${u('/products/' + c.slug)}): ${c.summary || ''}`),
    '',
    '## Products',
    ...all.products().map((p) => `- [${p.name}](${u(productUrl(p, byId[p.category_id]))}): ${p.summary || ''}`),
    '',
    '## Key pages',
    `- [About](${u('/about')}): business identity, the partner factory and how orders are coordinated`,
    `- [Hand-painted glassware collection](${u('/collections/hand-painted-glassware')}): year-round hand-painted designs with per-design order facts`,
    `- [Holiday glassware collection](${u('/collections/holiday-glassware')}): Halloween, Christmas and Valentine's designs with per-design order facts`,
    `- [OEM & custom glassware](${u('/oem-custom-glassware')}): logo, color and packaging options, which depend on the design and quantity`,
    `- [Hand-painted glassware buyer's guide](${u('/blog/hand-painted-glassware-wholesale-buyers-guide')}): samples, MOQ, packaging and hand-painted vs raised-appliqué designs`,
    `- [FAQ](${u('/faq')}): samples, lead time, payment, shipping`,
    `- [Contact](${u('/contact')}): request a quote`,
    '',
    '## Guides',
    ...all.posts().map((p) => `- [${p.title}](${u('/blog/' + p.slug)}): ${p.excerpt || ''}`),
    '',
  ];
  res.type('text/plain; charset=utf-8').send(out.join('\n'));
});

router.get('/llms-full.txt', (req, res) => {
  const s = getSettings();
  const cats = all.cats();
  const byId = Object.fromEntries(cats.map((c) => [c.id, c]));
  const out = [`# ${s.site_name}`, '', `> ${s.home_description}`, '', `Website: ${config.SITE_URL}`, `Email: ${s.contact_email}`, `Address: ${s.address}`, ''];
  out.push('## FAQ', '');
  for (const f of all.faqs()) out.push(`### ${f.question}`, '', f.answer, '');
  out.push('## Products', '');
  for (const p of all.products()) {
    out.push(`### ${p.name}`, '', `URL: ${config.SITE_URL}${productUrl(p, byId[p.category_id])}`);
    if (byId[p.category_id]) out.push(`Category: ${byId[p.category_id].name}`);
    out.push(...factsLines(productFacts(p)));
    if (p.lead_time) out.push(`Lead time: ${p.lead_time} (reference; confirmed per order)`);
    const pr = priceRange(p);
    if (pr) out.push(`Reference price: ${pr.text} (FOB, depends on quantity and customization)`);
    for (const sp of parseSpecs(p.specs)) out.push(`${sp.k}: ${sp.v}`);
    out.push('', p.description || p.summary || '', '');
  }
  out.push('## Guides', '');
  const products = all.products();
  for (const p of all.posts()) out.push(`### ${p.title}`, '', `URL: ${config.SITE_URL}/blog/${p.slug}`, '', renderFactTokens(p.body, products, (x) => config.SITE_URL + productUrl(x, byId[x.category_id])), '');
  res.type('text/plain; charset=utf-8').send(out.join('\n'));
});

module.exports = router;
