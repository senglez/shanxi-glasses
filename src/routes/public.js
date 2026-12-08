const express = require('express');
const rateLimit = require('express-rate-limit');
const { db, getSettings } = require('../db');
const seo = require('../lib/seo');
const { protectCodes, md, plain, parseSpecs, parseList, fmtDate, priceRange } = require('../lib/util');
const { sameOrigin } = require('../lib/security');
const { notifyInquiry } = require('../lib/mailer');
const seoAuto = require('../lib/seo-auto');
const { buildCollections, findCollection, COLLECTIONS } = require('../lib/catalog');
const { combineMessage, HEARD_OPTIONS } = require('../lib/inquiry');
const { productFacts, renderFactTokens, CUSTOMIZATION_NOTE } = require('../lib/facts');
const fs = require('fs');
const path = require('path');
const CATALOG_PDF = path.join(__dirname, '../../public/downloads/shanxi-glassworks-catalog.pdf');
const config = require('../config');

const router = express.Router();

const q = {
  cats: db.prepare('SELECT * FROM categories WHERE published = 1 ORDER BY sort, name'),
  catBySlug: db.prepare('SELECT * FROM categories WHERE slug = ? AND published = 1'),
  catById: db.prepare('SELECT * FROM categories WHERE id = ?'),
  allProducts: db.prepare('SELECT * FROM products WHERE published = 1 ORDER BY sort, id DESC'),
  search: db.prepare(
    `SELECT * FROM products WHERE published = 1 AND (name LIKE @q OR sku LIKE @q OR summary LIKE @q OR description LIKE @q OR material LIKE @q)
     ORDER BY sort, id DESC LIMIT 60`
  ),
  byCat: db.prepare('SELECT * FROM products WHERE published = 1 AND category_id = ? ORDER BY sort, id DESC'),
  prodBySlug: db.prepare('SELECT * FROM products WHERE slug = ? AND published = 1'),
  prodById: db.prepare('SELECT * FROM products WHERE id = ? AND published = 1'),
  related: db.prepare('SELECT * FROM products WHERE published = 1 AND category_id = ? AND id != ? ORDER BY RANDOM() LIMIT 4'),
  posts: db.prepare('SELECT * FROM posts WHERE published = 1 ORDER BY published_at DESC'),
  latestPosts: db.prepare('SELECT * FROM posts WHERE published = 1 ORDER BY published_at DESC LIMIT 3'),
  postBySlug: db.prepare('SELECT * FROM posts WHERE slug = ? AND published = 1'),
  faqs: db.prepare('SELECT * FROM faqs WHERE published = 1 ORDER BY sort, id'),
  insertInquiry: db.prepare(`INSERT INTO inquiries
    (name, email, company, country, phone, product_id, product_name, quantity, message, source_page, referrer,
     utm_source, utm_medium, utm_campaign, ip, user_agent)
    VALUES (@name, @email, @company, @country, @phone, @product_id, @product_name, @quantity, @message, @source_page,
     @referrer, @utm_source, @utm_medium, @utm_campaign, @ip, @user_agent)`),
};

// Shared locals for every public page
router.use((req, res, next) => {
  const s = getSettings();
  res.locals.s = s;
  res.locals.navCats = q.cats.all();
  res.locals.path = req.path;
  res.locals.md = md;
  // Real product photos (uploaded, usually white background) get a light 'photo stage'; drawn placeholders keep the dark look.
  res.locals.isPhoto = (src) => !!src && !String(src).startsWith('/img/glass/');
  res.locals.plain = plain;
  res.locals.fmtDate = fmtDate;
  res.locals.productUrl = seo.productUrl;
  res.locals.catMap = Object.fromEntries(res.locals.navCats.map((c) => [c.id, c]));
  res.locals.baseGraph = [seo.organization(s), seo.website(s)];
  res.locals.waLink = (product) => whatsappLink(s, req.path, product);
  res.locals.productLabel = productLabel;
  res.locals.protectCodes = protectCodes;
  next();
});

// Product name with its item code, used in inquiries and WhatsApp messages so buyers and staff quote the same code.
function productLabel(p) {
  return p.sku ? `${p.name} (${p.sku})` : p.name;
}
// wa.me link with a pre-filled message, so the visitor only has to press send.
function whatsappLink(s, pagePath, product) {
  if (!s.whatsapp) return '';
  let url = seo.abs(pagePath);
  if (config.STATIC_EXPORT && !url.endsWith('/') && !/\.[a-z0-9]{2,5}$/i.test(url)) url += '/'; // static pages live at /path/
  const tpl = (product ? s.whatsapp_product_message : s.whatsapp_message) || '';
  const text = tpl
    .replace(/\{site\}/g, s.site_name)
    .replace(/\{product\}/g, product ? productLabel(product) : '')
    .replace(/\{url\}/g, url)
    .replace(/\r\n/g, '\n')
    .trim();
  const q = encodeURIComponent(text).replace(/['()*!]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `https://wa.me/${s.whatsapp}` + (text ? '?text=' + q : '');
}

const pick = (e) => ({ title: e.title, description: e.description });

function meta(req, o) {
  return {
    title: o.title,
    description: o.description,
    canonical: seo.abs(o.canonical ?? req.path),
    image: seo.abs(o.image || '') || null,
    type: o.type || 'website',
    noindex: !!o.noindex,
  };
}

// Real product photos shown in the home page hero (resized copies in /img/hero/).
const HERO_SKUS = ['TMB-MOS-001', 'CUP-BFL-001', 'TMB-PUM-001'];
// Collections featured on the home page, in this order, with home-specific copy.
const HOME_COLLECTIONS = [
  {
    slug: 'hand-painted-glassware',
    title: 'Hand-painted tabletop',
    body: 'Mosaic tumblers, striped highballs and matching bowls and plates for colorful tabletop displays. Discuss coordinated colors, retail sets and branded packaging.',
    cta: 'Explore Hand-Painted Glassware',
  },
  {
    slug: 'floral-gift-glassware',
    title: 'Floral & gift glassware',
    body: 'Butterfly glasses, illustrated tumblers and hand-painted tulip vases for spring collections and gifting.',
    cta: 'Explore Floral & Gift Glassware',
  },
  {
    slug: 'holiday-glassware',
    title: 'Seasonal glassware',
    body: 'Raised glass pumpkins, ghosts and Christmas motifs for holiday ranges. Share your required delivery date when requesting a quote.',
    cta: 'Explore Seasonal Glassware',
  },
];
// MOQ examples on the home page. The MOQ itself is read from the product record, so it always matches the product page.
const HOME_MOQ_EXAMPLES = [
  { sku: 'TMB-PUM-001', label: 'Pumpkin borosilicate tumbler' },
  { sku: 'TMB-MOS-001', label: 'Multicolor hand-painted mosaic tumbler' },
];
// Home page FAQ. The /faq page keeps the full list managed in the admin.
const HOME_FAQS = [
  {
    question: 'Are you a manufacturer or a sourcing company?',
    answer: 'We are a glassware sourcing and export company based in Qixian, Shanxi. We work with local factories, including our catalog partner Shanxi Qiansheng Glassware, and coordinate the order through one English-speaking team.',
  },
  {
    question: 'Can I check samples before placing a bulk order?',
    answer: 'Yes. Tell us which designs you want to review. We will confirm sample availability, charges and shipping arrangements before dispatch.',
  },
  {
    question: 'Can I order glassware with my own branding?',
    answer: 'Logo decoration and branded packaging are available, depending on the product and quantity. Send your artwork and packaging brief for review.',
  },
  {
    question: 'Is the glassware dishwasher safe?',
    // Built from the TMB-MOS-001 product record in homeFaqs(), so the answer follows the product data.
    answer: null,
  },
  {
    question: 'Can you help with testing for my market?',
    answer: 'Tell us your destination market and testing requirements. We will confirm available reports and any additional testing needed for the selected product and decoration.',
  },
];
function homeFaqs(mosaic) {
  const f = mosaic && productFacts(mosaic);
  const handWash = f && /^no\b/i.test(f.household || '');
  return HOME_FAQS.map((q) => (q.answer !== null ? q : {
    ...q,
    answer: 'Care requirements vary by design. ' +
      (handWash ? 'Our hand-painted mosaic tumbler is hand-wash only. ' : '') +
      'Ask us to confirm the care instructions and available test reports for each selected item.',
  }));
}
router.get('/', (req, res) => {
  const s = res.locals.s;
  const all = q.allProducts.all();
  const bySku = (sku) => all.find((p) => p.sku === sku);
  const heroProducts = HERO_SKUS.map(bySku).filter(Boolean);
  const homeCollections = HOME_COLLECTIONS.map((c) => {
    const found = findCollection(c.slug, all);
    return found && found.products.length ? { ...c, url: found.url, products: found.products.slice(0, 3) } : null;
  }).filter(Boolean);
  const moqExamples = HOME_MOQ_EXAMPLES.map((x) => ({ ...x, product: bySku(x.sku) }))
    .map((x) => ({ ...x, facts: x.product && productFacts(x.product) }))
    .filter((x) => x.facts && x.facts.moq)
    .map((x) => ({ ...x, moq: x.facts.moq }));
  const faqs = homeFaqs(bySku('TMB-MOS-001'));
  res.render('pages/home', {
    heroProducts,
    homeCollections,
    moqExamples,
    meta: meta(req, { title: s.home_title, description: s.home_description, canonical: '/' }),
    posts: q.latestPosts.all(),
    faqs,
    graph: seo.graph([...res.locals.baseGraph, seo.faqPage(faqs)]),
  });
});
router.get('/products', (req, res) => {
  const term = String(req.query.q || '').trim().slice(0, 80);
  const products = term ? q.search.all({ q: `%${term}%` }) : q.allProducts.all();
  const crumbs = [{ name: 'Home', url: '/' }, { name: 'Products', url: '/products' }];
  res.render('pages/products', {
    meta: meta(req, {
      title: term ? `Search: ${term} | ${res.locals.s.site_name}` : `Wholesale Glassware Catalog: Hand-Painted & Colorful | ${res.locals.s.site_name}`,
      description:
        'Wholesale hand-painted and colorful glassware from Shanxi, China: mosaic tumblers, highballs, rocks glasses, holiday glasses, vases, bowls and plates. OEM and private label.',
      canonical: '/products',
      noindex: !!term,
    }),
    heading: term ? `Results for “${term}”` : 'Wholesale Glassware Catalog',
    intro: term ? `${products.length} product(s) found.` : null,
    category: null,
    products,
    term,
    crumbs,
    collections: buildCollections(products),
    graph: seo.graph([...res.locals.baseGraph, seo.breadcrumb(crumbs), seo.itemList(products, res.locals.navCats)]),
  });
});

router.get('/collections/:slug', (req, res, next) => {
  const c = findCollection(req.params.slug, q.allProducts.all());
  if (!c) return next();
  const crumbs = [
    { name: 'Home', url: '/' },
    { name: 'Products', url: '/products' },
    { name: c.heading, url: c.url },
  ];
  res.render('pages/collection', {
    meta: meta(req, {
      title: c.seoTitle,
      description: c.seoDescription,
      canonical: c.url,
      image: c.products[0] && c.products[0].image,
    }),
    c,
    factRows: c.products.map((p) => ({ p, f: productFacts(p) })),
    crumbs,
    graph: seo.graph([...res.locals.baseGraph, seo.breadcrumb(crumbs), seo.itemList(c.products, res.locals.navCats)]),
  });
});
router.get('/products/:cat', (req, res, next) => {
  const cat = q.catBySlug.get(req.params.cat);
  if (!cat) return next();
  const products = q.byCat.all(cat.id);
  const crumbs = [
    { name: 'Home', url: '/' },
    { name: 'Products', url: '/products' },
    { name: cat.name, url: '/products/' + cat.slug },
  ];
  res.render('pages/products', {
    meta: meta(req, {
      ...pick(seoAuto.effective('categories', cat, res.locals.s.site_name)),
      image: cat.image,
    }),
    heading: cat.name,
    intro: cat.summary,
    category: cat,
    products,
    term: '',
    crumbs,
    collections: [],
    graph: seo.graph([...res.locals.baseGraph, seo.breadcrumb(crumbs), seo.itemList(products, res.locals.navCats)]),
  });
});

router.get('/products/:cat/:slug', (req, res, next) => {
  const p = q.prodBySlug.get(req.params.slug);
  if (!p) return next();
  const cat = p.category_id ? q.catById.get(p.category_id) : null;
  const correct = seo.productUrl(p, cat);
  if (req.path !== correct) return res.redirect(301, correct);
  const specs = parseSpecs(p.specs);
  const crumbs = [
    { name: 'Home', url: '/' },
    { name: 'Products', url: '/products' },
    ...(cat ? [{ name: cat.name, url: '/products/' + cat.slug }] : []),
    { name: p.name, url: correct },
  ];
  res.render('pages/product', {
    meta: meta(req, {
      ...pick(seoAuto.effective('products', p, res.locals.s.site_name)),
      image: p.image,
      type: 'product',
    }),
    p,
    cat,
    specs,
    facts: productFacts(p),
    customizationNote: CUSTOMIZATION_NOTE,
    collection: (() => { const c = COLLECTIONS.find((x) => x.skus.includes(p.sku)); return c ? { url: '/collections/' + c.slug, name: c.heading } : null; })(),
    price: priceRange(p),
    gallery: [p.image, ...parseList(p.gallery)].filter(Boolean),
    related: cat ? q.related.all(cat.id, p.id) : [],
    crumbs,
    graph: seo.graph([...res.locals.baseGraph, seo.breadcrumb(crumbs), seo.product(p, cat, specs)]),
  });
});

const staticPages = {
  '/oem-custom-glassware': {
    view: 'pages/oem',
    title: "OEM & Custom Glassware: Logo, Color, Box",
    description:
      "Custom glassware and glass bottles from Shanxi factories: your design, logo, color and gift box. Samples in 7–15 days, QC inspection and FOB/CIF shipping.",
    name: 'OEM & Custom',
  },
  '/about': {
    view: 'pages/about',
    title: "About Us: Glass Sourcing in Qixian, Shanxi",
    description:
      "We connect overseas buyers with vetted glass factories in Qixian, Shanxi, which makes over 60% of China’s hand-blown glassware. Factory matching, QC, export.",
    name: 'About',
  },
  '/privacy-policy': {
    view: 'pages/privacy',
    title: 'Privacy Policy',
    description: 'How we collect, use and protect the information you send through our inquiry forms.',
    name: 'Privacy Policy',
  },
};

for (const [url, cfg] of Object.entries(staticPages)) {
  router.get(url, (req, res) => {
    const crumbs = [{ name: 'Home', url: '/' }, { name: cfg.name, url }];
    res.render(cfg.view, {
      meta: meta(req, { title: `${cfg.title} | ${res.locals.s.site_name}`, description: cfg.description }),
      crumbs,
      faqs: q.faqs.all(),
      graph: seo.graph([...res.locals.baseGraph, seo.breadcrumb(crumbs)]),
    });
  });
}

router.get('/faq', (req, res) => {
  const faqs = q.faqs.all();
  const crumbs = [{ name: 'Home', url: '/' }, { name: 'FAQ', url: '/faq' }];
  res.render('pages/faq', {
    meta: meta(req, {
      title: `FAQ: MOQ, Samples, Lead Time & Shipping | ${res.locals.s.site_name}`,
      description: 'Answers on MOQ, samples, lead time, packaging, quality control, payment terms and shipping for glassware from China.',
    }),
    faqs,
    crumbs,
    graph: seo.graph([...res.locals.baseGraph, seo.breadcrumb(crumbs), seo.faqPage(faqs)]),
  });
});

router.get('/blog', (req, res) => {
  const posts = q.posts.all();
  const crumbs = [{ name: 'Home', url: '/' }, { name: 'Insights', url: '/blog' }];
  res.render('pages/blog', {
    meta: meta(req, {
      title: `Glassware Buying Guides & Industry Insights | ${res.locals.s.site_name}`,
      description: 'Guides for importers: glass types, quality standards, packaging, costs and sourcing glassware from Shanxi, China.',
    }),
    posts,
    crumbs,
    graph: seo.graph([...res.locals.baseGraph, seo.breadcrumb(crumbs)]),
  });
});

router.get('/blog/:slug', (req, res, next) => {
  const found = q.postBySlug.get(req.params.slug);
  if (!found) return next();
  // Live product facts for {{compare-designs: ...}} tables, so guides never repeat a stale MOQ.
  const post = { ...found, body: renderFactTokens(found.body, q.allProducts.all(), (p) => seo.productUrl(p, res.locals.catMap[p.category_id])) };
  const crumbs = [
    { name: 'Home', url: '/' },
    { name: 'Insights', url: '/blog' },
    { name: post.title, url: '/blog/' + post.slug },
  ];
  res.render('pages/post', {
    meta: meta(req, {
      ...pick(seoAuto.effective('posts', post, res.locals.s.site_name)),
      image: post.cover,
      type: 'article',
    }),
    post,
    more: q.latestPosts.all().filter((x) => x.id !== post.id),
    crumbs,
    graph: seo.graph([...res.locals.baseGraph, seo.breadcrumb(crumbs), seo.article(post, res.locals.s)]),
  });
});

router.get('/contact', (req, res) => {
  const product = req.query.product ? q.prodById.get(Number(req.query.product)) : null;
  const crumbs = [{ name: 'Home', url: '/' }, { name: 'Contact', url: '/contact' }];
  res.render('pages/contact', {
    meta: meta(req, {
      title: `Request a Quote | Contact ${res.locals.s.site_name}`,
      description: 'Send your glassware inquiry: product, quantity and target price. We reply within 24 hours with factory options and a quotation.',
      canonical: '/contact',
    }),
    product,
    errors: [],
    form: {},
    crumbs,
    graph: seo.graph([...res.locals.baseGraph, seo.breadcrumb(crumbs)]),
  });
});

// Email-gated catalog PDF (built by `npm run catalog:pdf`).
router.get('/catalog', (req, res) => {
  const items = q.allProducts.all().filter((p) => p.sku);
  const used = new Set();
  const sections = COLLECTIONS.map((c) => {
    const n = c.skus.filter((sku) => items.some((p) => p.sku === sku));
    n.forEach((sku) => used.add(sku));
    return { title: c.heading, count: n.length };
  });
  const rest = {};
  items.filter((p) => !used.has(p.sku)).forEach((p) => {
    const name = res.locals.catMap[p.category_id] ? res.locals.catMap[p.category_id].name : 'More glassware';
    rest[name] = (rest[name] || 0) + 1;
  });
  Object.entries(rest).forEach(([title, count]) => sections.push({ title, count }));
  const crumbs = [{ name: 'Home', url: '/' }, { name: 'Catalog', url: '/catalog' }];
  res.render('pages/catalog', {
    meta: meta(req, {
      title: `Wholesale Glassware Catalog PDF | ${res.locals.s.site_name}`,
      description: `Download our wholesale glassware catalog: ${items.length} hand-painted, seasonal, wine and storage designs with item codes, sizes, capacity, dishwasher rating and MOQ.`,
      canonical: '/catalog',
    }),
    count: items.length,
    sections: sections.filter((x) => x.count > 0),
    crumbs,
    graph: seo.graph([...res.locals.baseGraph, seo.breadcrumb(crumbs)]),
  });
});
router.get('/catalog-download', (req, res) => {
  let sizeMb = '';
  try { sizeMb = (fs.statSync(CATALOG_PDF).size / 1048576).toFixed(1); } catch (e) { /* PDF not built yet */ }
  res.render('pages/catalog-download', {
    meta: meta(req, { title: 'Your catalog is ready', description: 'Catalog download.', noindex: true }),
    sizeMb,
    graph: seo.graph(res.locals.baseGraph),
  });
});
router.get('/thank-you', (req, res) => {
  res.render('pages/thanks', { meta: meta(req, { title: 'Thank you', description: 'Inquiry received.', noindex: true }), graph: seo.graph(res.locals.baseGraph) });
});

const inquiryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 6,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: 'Too many submissions. Please try again later or email us directly.',
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clip = (v, n) => String(v ?? '').trim().slice(0, n);

router.post('/inquiry', inquiryLimiter, sameOrigin, express.urlencoded({ extended: false, limit: '50kb' }), async (req, res, next) => {
  try {
    const b = req.body || {};
    // Honeypot and time trap: bots fill hidden fields and submit instantly.
    const elapsed = Date.now() - Number(b.ts || 0);
    if (b.website || !b.ts || elapsed < 3000) return res.redirect(303, b.catalog === '1' ? '/catalog-download' : '/thank-you');

    const form = {
      name: clip(b.name, 100),
      email: clip(b.email, 160).toLowerCase(),
      company: clip(b.company, 160),
      country: clip(b.country, 80),
      phone: clip(b.phone, 60),
      quantity: clip(b.quantity, 160),
      products: clip(b.products, 1000),
      message: clip(b.message, 5000),
      heard: HEARD_OPTIONS.includes(b.heard_about) ? b.heard_about : '',
    };
    // The home form asks for products and requirements separately; everything is stored in `message`.
    // Validate the buyer's own text, then append the optional "How did you hear about us?" answer.
    const buyerText = combineMessage(form.products, form.message);
    const fullMessage = combineMessage(form.products, form.message, form.heard);
    const errors = [];
    if (form.name && form.name.length < 2) errors.push('Please enter your full name, or leave it blank.');
    if (!EMAIL_RE.test(form.email)) errors.push('Please enter a valid email address.');
    if (buyerText.length < 10) errors.push('products' in b ? 'Please list the products or item codes you want to source.' : 'Please describe your requirement (at least 10 characters).');

    const product = b.product_id ? q.prodById.get(Number(b.product_id)) : null;

    if (errors.length) {
      // The contact page form has no products field, so show the combined text in the requirements box.
      form.message = buyerText;
      form.heard_about = form.heard;
      return res.status(422).render('pages/contact', {
        meta: meta(req, { title: 'Request a Quote', description: '', canonical: '/contact', noindex: true }),
        product,
        errors,
        form,
        crumbs: [{ name: 'Home', url: '/' }, { name: 'Contact', url: '/contact' }],
        graph: seo.graph(res.locals.baseGraph),
      });
    }

    const { products, heard, ...fields } = form;
    const row = {
      ...fields,
      message: fullMessage,
      product_id: product ? product.id : null,
      product_name: product ? productLabel(product) : clip(b.product_name, 200) || null,
      source_page: clip(b.source_page, 300),
      referrer: clip(b.referrer, 300),
      utm_source: clip(b.utm_source, 100),
      utm_medium: clip(b.utm_medium, 100),
      utm_campaign: clip(b.utm_campaign, 100),
      ip: req.ip,
      user_agent: clip(req.get('user-agent'), 300),
    };
    const info = q.insertInquiry.run(row);
    notifyInquiry({ id: info.lastInsertRowid, ...row }, res.locals.s).catch((e) =>
      console.error('[mail] inquiry notification failed:', e.message)
    );
    res.redirect(303, b.catalog === '1' ? '/catalog-download' : '/thank-you');
  } catch (e) {
    next(e);
  }
});

module.exports = router;
