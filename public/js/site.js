(function () {
  'use strict';
  var doc = document.documentElement;
  doc.classList.add('js');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Mobile menu */
  var btn = document.querySelector('.menu-btn');
  var menu = document.getElementById('menu');
  if (btn && menu) {
    btn.addEventListener('click', function () {
      var open = menu.classList.toggle('open');
      btn.setAttribute('aria-expanded', String(open));
    });
  }

  /* Header state + floating CTA visibility */
  var header = document.querySelector('.site-header');
  function onScroll() {
    var y = window.scrollY;
    if (header) header.classList.toggle('scrolled', y > 30);
    document.body.classList.toggle('past-hero', y > window.innerHeight * 0.7);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* Reveal on scroll + number counters */
  function countUp(el) {
    var end = Number(el.dataset.count), suf = el.dataset.suffix || '', t0 = null;
    function step(t) {
      if (!t0) t0 = t;
      var p = Math.min((t - t0) / 1400, 1);
      el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3))) + suf;
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  if ('IntersectionObserver' in window && !reduce) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add('in');
        e.target.querySelectorAll('[data-count]').forEach(countUp);
        io.unobserve(e.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    document.querySelectorAll('.reveal').forEach(function (el, i) {
      el.style.transitionDelay = (i % 4) * 70 + 'ms';
      io.observe(el);
    });
  } else {
    document.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('in'); });
  }

  /* 3D tilt on cards (pointer devices only) */
  if (!reduce && window.matchMedia('(hover: hover)').matches) {
    document.querySelectorAll('.tilt').forEach(function (el) {
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        el.style.transform = 'perspective(900px) rotateY(' + x * 8 + 'deg) rotateX(' + -y * 8 + 'deg) translateZ(0)';
      });
      el.addEventListener('pointerleave', function () { el.style.transform = ''; });
    });
  }

  /* Static hosting: product search runs in the browser over the full catalog */
  var searchForm = document.querySelector('form.search');
  var term = new URLSearchParams(location.search).get('q');
  if (doc.dataset.static && searchForm && term) {
    var words = term.toLowerCase().split(/\s+/).filter(Boolean);
    var shown = 0;
    var groups = document.querySelectorAll('.collection-list');
    if (groups.length) {
      groups.forEach(function (group) {
        var groupShown = 0;
        group.querySelectorAll('.cards .card').forEach(function (c) {
          var hay = (c.dataset.search || c.textContent).toLowerCase();
          var hit = words.every(function (w) { return hay.indexOf(w) !== -1; });
          c.hidden = !hit;
          if (hit) groupShown++;
        });
        group.hidden = groupShown === 0;
        shown += groupShown;
        var count = group.querySelector('.collection-count');
        if (count) count.textContent = groupShown + ' current item' + (groupShown === 1 ? '' : 's');
      });
    } else {
      document.querySelectorAll('.cards .card').forEach(function (c) {
        var hay = (c.dataset.search || c.textContent).toLowerCase();
        var hit = words.every(function (w) { return hay.indexOf(w) !== -1; });
        c.hidden = !hit;
        if (hit) shown++;
      });
    }
    var h1 = document.querySelector('.page-head h1');
    if (h1) h1.textContent = 'Results for “' + term + '” (' + shown + ')';
    if (searchForm.elements.q) searchForm.elements.q.value = term;
    var empty = document.querySelector('.search-empty');
    if (empty) empty.hidden = shown !== 0;
  }

  /* Product gallery thumbnails */
  var gmain = document.getElementById('gmain');
  document.querySelectorAll('.thumbs button').forEach(function (b) {
    b.addEventListener('click', function () { if (gmain) gmain.src = b.dataset.src; });
  });

  /* Cookie consent. Nothing optional is stored and GA4 / the Pinterest Tag are not loaded until the
     visitor accepts. Only the choice itself is remembered (strictly necessary).
     v2: the Pinterest Tag was added, so earlier answers are asked again. */
  var CONSENT_KEY = 'sgs_consent_v2';
  var getConsent = function () { try { return localStorage.getItem(CONSENT_KEY); } catch (e) { return null; } };
  var consent = getConsent();

  // Attribution (UTM + referrer) for the current visit; kept across pages only with consent.
  var params = new URLSearchParams(location.search);
  var current = {
    utm_source: params.get('utm_source') || '',
    utm_medium: params.get('utm_medium') || '',
    utm_campaign: params.get('utm_campaign') || '',
    referrer: document.referrer && document.referrer.indexOf(location.host) === -1 ? document.referrer : '',
    landing: location.pathname
  };
  if (!current.utm_source && current.referrer) {
    try { current.utm_source = new URL(current.referrer).hostname; current.utm_medium = 'referral'; } catch (e) {}
  }
  var stored = current;
  function persistAttribution() {
    try {
      var prev = JSON.parse(localStorage.getItem('sgs_attr') || 'null');
      if (prev && !current.utm_source) stored = prev; // keep first touch unless a new campaign arrives
      else localStorage.setItem('sgs_attr', JSON.stringify(current));
    } catch (e) {}
  }

  var gaLoaded = false;
  function loadAnalytics() {
    var meta = document.querySelector('meta[name="ga4-id"]');
    if (gaLoaded || !meta || !/^G-[A-Z0-9]+$/i.test(meta.content)) return;
    gaLoaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    gtag('js', new Date());
    gtag('config', meta.content);
    var leadEl = document.querySelector('[data-generate-lead]');
    if (leadEl) gtag('event', 'generate_lead', { lead_type: leadEl.getAttribute('data-generate-lead') || 'inquiry' });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(meta.content);
    document.head.appendChild(s);
  }
  var pinLoaded = false;
  function loadPinterest() {
    var meta = document.querySelector('meta[name="pinterest-tag-id"]');
    if (pinLoaded || !meta || !/^\d+$/.test(meta.content)) return;
    pinLoaded = true;
    // Pinterest base code: queue calls until core.js has loaded
    window.pintrk = function () { window.pintrk.queue.push(Array.prototype.slice.call(arguments)); };
    window.pintrk.queue = [];
    window.pintrk.version = '3.0';
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://s.pinimg.com/ct/core.js';
    document.head.appendChild(s);
    pintrk('load', meta.content);
    pintrk('page');
    pintrk('track', 'pagevisit');
    var pinLead = document.querySelector('[data-generate-lead]');
    if (pinLead) pintrk('track', 'lead', { lead_type: pinLead.getAttribute('data-generate-lead') || 'inquiry' });
  }
  function loadTracking() { loadAnalytics(); loadPinterest(); }

  function clearOptional() {
    try { localStorage.removeItem('sgs_attr'); } catch (e) {}
    // Remove Google Analytics (_ga, _ga_XXXX) and Pinterest (_pin_unauth, _epik) cookies on this host and the parent domain
    var host = location.hostname, parts = host.split('.');
    var domains = ['', host, '.' + host];
    if (parts.length > 2) domains.push('.' + parts.slice(-2).join('.'));
    document.cookie.split(';').forEach(function (c) {
      var name = c.split('=')[0].trim();
      if (!/^(_ga|_pin|_derived_epik|_epik)/.test(name)) return;
      domains.forEach(function (d) {
        document.cookie = name + '=; Max-Age=0; path=/' + (d ? '; domain=' + d : '');
      });
    });
  }

  var bar = document.querySelector('.cookie-bar');
  function showBar(show) {
    if (!bar) return;
    bar.hidden = !show;
    document.body.classList.toggle('cookie-open', show);
  }
  function setConsent(value) {
    try { localStorage.setItem(CONSENT_KEY, value); } catch (e) {}
    var wasGranted = consent === 'granted';
    consent = value;
    showBar(false);
    if (value === 'granted') { persistAttribution(); loadTracking(); }
    else { clearOptional(); if (wasGranted && (gaLoaded || pinLoaded)) location.reload(); } // stop already-running tags
  }
  if (bar) bar.addEventListener('click', function (e) {
    var b = e.target.closest('[data-consent]');
    if (b) setConsent(b.dataset.consent);
  });
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-cookie-settings]')) showBar(true);
  });

  if (consent === 'granted') { persistAttribution(); loadTracking(); }
  else if (consent !== 'denied') showBar(true);

  // Keep in sync with combineMessage() in src/lib/inquiry.js.
  var HEARD = ['Google or another search engine', 'ChatGPT or another AI assistant', 'Social media', 'Referral', 'Other'];
  function combineMessage(products, requirements, heard) {
    var parts = [];
    if (products) parts.push('Products / item codes: ' + products);
    if (requirements) parts.push(products ? 'Packaging or customization: ' + requirements : requirements);
    if (heard && HEARD.indexOf(heard) !== -1) parts.push('How did you hear about us: ' + heard);
    return parts.join('\n\n');
  }
  document.querySelectorAll('form[data-inquiry]').forEach(function (f) {
    var set = function (n, v) { if (f.elements[n]) f.elements[n].value = v || ''; };
    set('ts', Date.now());
    set('source_page', location.pathname);
    set('referrer', stored && stored.referrer);
    set('utm_source', stored && stored.utm_source);
    set('utm_medium', stored && stored.utm_medium);
    set('utm_campaign', stored && stored.utm_campaign);
    var b = f.querySelector('button[type=submit]');
    var label = b ? b.textContent : '';
    f.addEventListener('submit', function (e) {
      if (b) { b.disabled = true; b.textContent = 'Sending…'; }
      // Static hosting: Web3Forms emails the inquiry, Google Apps Script stores the record.
      // Both run in parallel; the visitor sees the thank-you page if either succeeds.
      if (!f.dataset.w3f && !f.dataset.record) return;
      e.preventDefault();
      set('user_agent', navigator.userAgent);
      var data = new FormData(f);
      // The home form asks for products and requirements separately. Both receivers (and the Google
      // Sheet's fixed columns) expect one `message`, so send them combined, as the server route does.
      // The optional "How did you hear about us?" answer is merged in the same way.
      if (data.has('products') || data.get('heard_about')) {
        data.set('message', combineMessage(String(data.get('products') || '').trim(), String(data.get('message') || '').trim(), String(data.get('heard_about') || '')));
      }
      data.delete('products');
      data.delete('heard_about');
      var jobs = [];
      if (f.dataset.w3f) {
        jobs.push(fetch('https://api.web3forms.com/submit', { method: 'POST', body: data, headers: { Accept: 'application/json' } })
          .then(function (r) { return r.json(); })
          .then(function (j) { if (!j.success) throw new Error(j.message || 'Web3Forms error'); }));
      }
      if (f.dataset.record) {
        var rec = new URLSearchParams();
        data.forEach(function (v, k) { if (['access_key', 'botcheck', 'redirect', 'from_name', 'subject'].indexOf(k) === -1) rec.append(k, v); });
        // Name is optional on the form; the record script expects one.
        if (!String(rec.get('name') || '').trim()) rec.set('name', 'Not provided');
        jobs.push(fetch(f.dataset.record, { method: 'POST', mode: 'no-cors', body: rec }));
      }
      Promise.allSettled(jobs).then(function (res) {
        if (res.some(function (r) { return r.status === 'fulfilled'; })) { location.href = f.dataset.thanks; return; }
        if (b) { b.disabled = false; b.textContent = label; }
        alert('Sorry, the form could not be sent. Please email us at ' + f.dataset.fallback);
      });
    });
  });

  /* Hero: molten glass canvas */
  var canvas = document.getElementById('molten');
  if (!canvas || reduce) return;
  var ctx = canvas.getContext('2d');
  var W, H, dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  var mouse = { x: 0.7, y: 0.4, tx: 0.7, ty: 0.4 };
  var colors = [[255, 158, 61], [255, 95, 126], [62, 224, 255], [255, 207, 138], [120, 90, 255]];
  var blobs = colors.map(function (c, i) {
    return { c: c, a: Math.random() * 6.28, s: 0.0015 + i * 0.0004, r: 0.28 + Math.random() * 0.18, ox: 0.3 + Math.random() * 0.6, oy: 0.25 + Math.random() * 0.5 };
  });
  var sparks = Array.from({ length: 60 }, function () {
    return { x: Math.random(), y: Math.random(), v: 0.0006 + Math.random() * 0.0015, r: Math.random() * 1.8 + 0.4, o: Math.random() };
  });
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', function (e) { mouse.tx = e.clientX / W; mouse.ty = e.clientY / H; }, { passive: true });
  resize();

  var visible = true, running = false;
  function start() { if (!running && visible && !document.hidden) { running = true; requestAnimationFrame(frame); } }
  new IntersectionObserver(function (e) { visible = e[0].isIntersecting; start(); }).observe(canvas);

  function frame() {
    if (!visible || document.hidden) { running = false; return; }
    mouse.x += (mouse.tx - mouse.x) * 0.04; mouse.y += (mouse.ty - mouse.y) * 0.04;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#05070d'; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    var m = Math.max(W, H);
    blobs.forEach(function (b, i) {
      b.a += b.s;
      var x = (b.ox + Math.cos(b.a * (1 + i * 0.2)) * 0.18 + (mouse.x - 0.5) * 0.08 * (i + 1)) * W;
      var y = (b.oy + Math.sin(b.a * 1.3) * 0.16 + (mouse.y - 0.5) * 0.06 * (i + 1)) * H;
      var r = b.r * m;
      var g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(' + b.c.join(',') + ',0.30)');
      g.addColorStop(0.5, 'rgba(' + b.c.join(',') + ',0.08)');
      g.addColorStop(1, 'rgba(' + b.c.join(',') + ',0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    });
    // Rising embers from the furnace
    sparks.forEach(function (p) {
      p.y -= p.v; p.x += Math.sin(p.y * 20 + p.o * 6) * 0.0004;
      if (p.y < -0.02) { p.y = 1.02; p.x = Math.random(); }
      ctx.fillStyle = 'rgba(255,190,120,' + (0.25 + 0.5 * Math.abs(Math.sin(p.y * 8 + p.o * 6))) + ')';
      ctx.beginPath(); ctx.arc(p.x * W, p.y * H, p.r, 0, 6.283); ctx.fill();
    });
    requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', start);
  start();
})();
