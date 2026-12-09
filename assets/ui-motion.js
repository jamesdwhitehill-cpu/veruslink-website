/* ui-motion.js: shared interaction motion. Pairs with ui-motion.css.
 *
 * Optional per-site config, set before this script loads:
 *   window.UIMotionConfig = {
 *     press:     'button, .btn',          // 01 extra selectors for press feedback
 *     tabs:      '.nav-links',            // 02 extra containers that get an indicator
 *     counters:  '.stat strong',          // 03 extra number elements to count up
 *     magnetic:  '.btn-primary',          // 05
 *     spotlight: '.card',                 // 06
 *     flip:      '.results',              // 10
 *     dropzones: '.upload',               // 11
 *     slides:    '.wizard'                // 09
 *   };
 *
 * Markup hooks (no config needed):
 *   [role=tablist] / [data-tabs="line|pill"]  tab indicator + directional panel slide
 *   [data-count]                              count up when visible (data-count="1,240+" or text)
 *   [data-count-live]                         animate between values when the text changes
 *   details                                   smooth open/close, interruptible
 *   [data-expand-card] > [data-expand-trigger] + [data-expand-body]
 *   [data-magnetic], [data-spotlight]
 *   [data-morph="a"] > [data-morph-state="a"], [data-morph-state="b"]   (sync: data-morph-sync="aria-expanded")
 *   .um-burger (3 x <i>) inside a button with aria-expanded
 *   .um-xbtn > svg + .um-xbtn-label > span    icon button that expands to show its label
 *   [data-autowidth]                          width animates when the label changes
 *   [data-slide-steps] > children             newly shown step slides in from the side it comes from
 *   [data-flip]                               children animate to new positions on reorder/insert
 *   [data-sortable] > [data-id]               drag to reorder (and Alt+Arrow keys); fires "um:reorder"
 *   [data-dropzone]                           file drag-over feedback
 *
 * CSS knobs: --um-press-scale (0.97 default; 1 turns press off for an element), --um-spot, --um-ind-*, --um-toast-*
 * API: UIMotion.undo({ message, el, onCommit, onUndo, duration })
 *      UIMotion.flip(container, mutate)   UIMotion.slideIn(el, dir)
 *      UIMotion.count(el, to)             UIMotion.morph(el, state)
 *      UIMotion.remove(el)                UIMotion.scan(root)
 */
(function () {
  'use strict';
  if (window.UIMotion) return;

  var cfg = window.UIMotionConfig || {};
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mqFine = window.matchMedia('(hover: hover) and (pointer: fine)');
  var EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';
  var reduced = function () { return mqReduce.matches; };
  var done = new WeakMap(); // element -> Set of features applied

  function mark(el, f) {
    var s = done.get(el);
    if (!s) { s = new Set(); done.set(el, s); }
    if (s.has(f)) return false;
    s.add(f); return true;
  }
  function sel(base, extra) { return extra ? base + ', ' + extra : base; }
  function each(root, selector, fn) {
    if (!selector) return;
    var list;
    try { list = root.querySelectorAll(selector); } catch (e) { return; }
    if (root.matches && root.matches(selector)) fn(root);
    for (var i = 0; i < list.length; i++) fn(list[i]);
  }
  function ensurePositioned(el) {
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  }
  function anim(el, frames, opts) {
    if (!el.animate) return null;
    return el.animate(frames, Object.assign({ duration: 320, easing: EASE }, opts || {}));
  }

  /* 01 Button press: WAAPI on the independent scale property, so the site's own transitions
     (hover colour fades etc.) are never overwritten. */
  var PRESS = 'button, [role="button"], input[type="submit"], input[type="button"], .btn, .button, a[class*="btn"], a[class*="button"], a[class*="cta"]';
  function press(el) {
    if (el.closest('[data-motion="off"]') || !mark(el, 'press')) return;
    el.classList.add('um-press');
  }
  function pressTo(el, to) {
    if (!el.animate || reduced()) return;
    var cur = el._umPress ? parseFloat(getComputedStyle(el).scale) || 1 : 1;
    if (el._umPress) el._umPress.cancel();
    el._umPress = el.animate([{ scale: String(cur) }, { scale: String(to) }], { duration: to === 1 ? 220 : 120, easing: EASE, fill: 'forwards' });
    if (to === 1) el._umPress.onfinish = function () { if (el._umPress) { el._umPress.cancel(); el._umPress = null; } };
  }
  function pressTarget(e) {
    var el = e.target && e.target.closest && e.target.closest('.um-press');
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return null;
    return el;
  }
  var pressed = null;
  document.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    var el = pressTarget(e); if (!el) return;
    // Sites tune or switch off the press per element in CSS: --um-press-scale: 0.95 / 1 (off).
    var s = parseFloat(getComputedStyle(el).getPropertyValue('--um-press-scale'));
    if (isNaN(s)) s = 0.97;
    if (s >= 1) return;
    pressed = el; pressTo(el, s);
  }, true);
  function release() { if (pressed) { pressTo(pressed, 1); pressed = null; } }
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
  document.addEventListener('pointerout', function (e) { if (pressed && e.target === pressed && !pressed.contains(e.relatedTarget)) release(); }, true);

  /* 02 Tab indicator + 09 slide direction for tab panels */
  function tabItems(c) {
    var t = c.querySelectorAll(':scope > [role="tab"], :scope > * > [role="tab"]');
    if (t.length) return Array.prototype.slice.call(t);
    return Array.prototype.slice.call(c.querySelectorAll(':scope > a, :scope > button, :scope > li > a, :scope > li > button'));
  }
  function isActive(t) {
    return t.getAttribute('aria-selected') === 'true' || t.getAttribute('aria-current') === 'page' ||
      t.getAttribute('aria-current') === 'true' || t.classList.contains('active') || t.classList.contains('is-active');
  }
  function tabs(c) {
    if (c.closest('[data-motion="off"]') || !mark(c, 'tabs')) return;
    var style = c.getAttribute('data-tabs') || c.getAttribute('data-um-ind') || 'line';
    c.setAttribute('data-um-ind', style === 'pill' ? 'pill' : 'line');
    c.classList.add('um-tabs', 'um-ind-init');
    ensurePositioned(c);
    // React/Next: render <span className="um-ind" aria-hidden /> yourself and it is reused, not injected.
    var ind = c.querySelector(':scope > .um-ind');
    if (!ind) {
      ind = document.createElement('span');
      ind.className = 'um-ind'; ind.setAttribute('aria-hidden', 'true');
      c.appendChild(ind);
    }
    var lastIdx = -1;

    function place() {
      var items = tabItems(c), idx = -1;
      for (var i = 0; i < items.length; i++) if (isActive(items[i])) { idx = i; break; }
      if (idx < 0) { ind.style.opacity = '0'; return; }
      var a = items[idx], cr = c.getBoundingClientRect(), r = a.getBoundingClientRect();
      var x = r.left - cr.left + c.scrollLeft - c.clientLeft;
      var y = r.top - cr.top + c.scrollTop - c.clientTop;
      ind.style.opacity = '1';
      ind.style.width = r.width + 'px';
      if (c.getAttribute('data-um-ind') === 'pill') {
        ind.style.height = r.height + 'px';
        ind.style.translate = x + 'px ' + y + 'px';
      } else {
        ind.style.translate = x + 'px ' + (y + r.height - 2) + 'px';
      }
      if (lastIdx >= 0 && idx !== lastIdx) {
        var panelId = a.getAttribute('aria-controls');
        var panel = panelId && document.getElementById(panelId);
        if (panel) slideIn(panel, idx > lastIdx ? 1 : -1);
      }
      lastIdx = idx;
    }
    place();
    requestAnimationFrame(function () { requestAnimationFrame(function () { c.classList.remove('um-ind-init'); }); });
    new MutationObserver(function () { requestAnimationFrame(place); })
      .observe(c, { subtree: true, attributes: true, attributeFilter: ['aria-selected', 'aria-current', 'class'] });
    if (window.ResizeObserver) new ResizeObserver(function () { place(); }).observe(c);
    c.addEventListener('click', function () { requestAnimationFrame(place); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
  }

  /* 03 Number counter */
  var NUM = /^([^\d\-]*?)(-?[\d,]*\.?\d+)(.*)$/;
  function parseNum(text) {
    var m = NUM.exec((text || '').trim());
    if (!m) return null;
    if (/\d/.test(m[3]) || /\d/.test(m[1])) return null;
    var raw = m[2], dec = raw.indexOf('.') >= 0 ? raw.split('.')[1].length : 0;
    return { pre: m[1], value: parseFloat(raw.replace(/,/g, '')), dec: dec, comma: raw.indexOf(',') >= 0 || Math.abs(parseFloat(raw.replace(/,/g, ''))) >= 10000, post: m[3] };
  }
  function fmt(p, v) {
    var s = v.toFixed(p.dec);
    if (p.comma) { var parts = s.split('.'); parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); s = parts.join('.'); }
    return p.pre + s + p.post;
  }
  function runCount(el, p, from, to, ms) {
    if (reduced() || from === to) { el._umWrote = fmt(p, to); el.textContent = el._umWrote; return; }
    if (el._umRaf) cancelAnimationFrame(el._umRaf);
    var t0 = performance.now();
    (function step(now) {
      var k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 4);
      el._umCur = from + (to - from) * e;
      el._umWrote = fmt(p, from + (to - from) * e);
      el.textContent = el._umWrote;
      if (k < 1) el._umRaf = requestAnimationFrame(step); else el._umRaf = 0;
    })(t0);
  }
  var countIO = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      countIO.unobserve(en.target);
      var el = en.target, p = el._umP;
      runCount(el, p, 0, p.value, p.value >= 100 ? 1600 : 1100);
    });
  }, { threshold: 0.4 }) : null;
  function counter(el) {
    if (el.closest('[data-motion="off"]') || !mark(el, 'count')) return;
    if (el.children.length) return; // only plain-text numbers
    var target = el.getAttribute('data-count') || el.textContent;
    var p = parseNum(target);
    if (!p || !isFinite(p.value)) return;
    el._umP = p;
    el.classList.add('um-count');
    if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', fmt(p, p.value));
    if (!countIO || reduced()) { el.textContent = fmt(p, p.value); return; }
    var r = el.getBoundingClientRect();
    if (r.top < innerHeight && r.bottom > 0 && document.readyState === 'complete' && performance.now() > 3000) {
      el.textContent = fmt(p, p.value); return; // already on screen long after load: leave it alone
    }
    el.textContent = fmt(p, 0);
    countIO.observe(el);
  }
  function liveCounter(el) {
    if (!mark(el, 'live')) return;
    el.classList.add('um-count');
    var last = parseNum(el.textContent);
    new MutationObserver(function () {
      if (el._umWrote != null && el.textContent === el._umWrote) return;
      var next = parseNum(el.textContent);
      var from = last ? (el._umRaf && el._umCur != null ? el._umCur : last.value) : null;
      last = next;
      if (next && from != null && isFinite(next.value)) runCount(el, next, from, next.value, 600);
    }).observe(el, { childList: true, characterData: true, subtree: true });
  }
  function count(el, to) {
    var p = parseNum(el.textContent) || { pre: '', value: 0, dec: 0, comma: false, post: '' };
    var q = Object.assign({}, p, { value: to });
    runCount(el, q, p.value, to, 600);
  }

  /* 04 Expanding cards (interruptible height animation) */
  function animateHeight(el, open, after) {
    var from = el.getBoundingClientRect().height;
    if (el._umHA) { el._umHA.cancel(); }
    el.classList.add('um-expanding');
    el.style.boxSizing = 'border-box';
    el.style.height = 'auto';
    var full = el.getBoundingClientRect().height;
    var collapsed = el._umCollapsed != null ? el._umCollapsed : 0;
    var to = open ? full : collapsed;
    el.style.height = from + 'px';
    if (reduced()) { el.style.height = ''; el.style.boxSizing = ''; el.classList.remove('um-expanding'); if (after) after(); return; }
    var a = anim(el, [{ height: from + 'px' }, { height: to + 'px' }], { duration: Math.min(420, 200 + Math.abs(to - from) * 0.4) });
    el._umHA = a;
    a.onfinish = function () {
      el._umHA = null; el.style.height = ''; el.style.boxSizing = ''; el.classList.remove('um-expanding');
      if (after) after();
    };
  }
  function details(d) {
    if (d.closest('[data-motion="off"]') || !mark(d, 'details')) return;
    var s = d.querySelector(':scope > summary');
    if (!s) return;
    d.classList.add('um-details');
    s.addEventListener('click', function (e) {
      if (reduced()) return;
      e.preventDefault();
      d._umCollapsed = s.getBoundingClientRect().height + parseFloat(getComputedStyle(d).paddingTop) + parseFloat(getComputedStyle(d).paddingBottom) + parseFloat(getComputedStyle(d).borderTopWidth) + parseFloat(getComputedStyle(d).borderBottomWidth);
      var opening = !d.open || d.classList.contains('um-closing');
      if (opening) {
        d.classList.remove('um-closing');
        var from = d.getBoundingClientRect().height;
        d.open = true;
        if (d._umHA) d._umHA.cancel();
        d.style.height = from + 'px';
        animateHeight(d, true);
      } else {
        d.classList.add('um-closing');
        animateHeight(d, false, function () { if (d.classList.contains('um-closing')) { d.open = false; d.classList.remove('um-closing'); } });
      }
    });
  }
  function expandCard(card) {
    if (!mark(card, 'xcard')) return;
    var trig = card.querySelector('[data-expand-trigger]') || card;
    var body = card.querySelector('[data-expand-body]');
    if (!body) return;
    if (trig !== card && !trig.hasAttribute('aria-expanded')) trig.setAttribute('aria-expanded', String(card.getAttribute('data-open') === 'true'));
    trig.addEventListener('click', function (e) {
      if (e.target.closest('a[href]') && e.target.closest('a[href]') !== trig) return;
      var open = card.getAttribute('data-open') !== 'true';
      var from = body.getBoundingClientRect().height;
      card.setAttribute('data-open', String(open));
      if (trig.hasAttribute('aria-expanded')) trig.setAttribute('aria-expanded', String(open));
      body._umCollapsed = 0;
      if (body._umHA) body._umHA.cancel();
      body.style.height = from + 'px';
      animateHeight(body, open);
    });
  }

  /* 05 Magnetic buttons: rAF follow on the independent translate property, so the site's own
     transition list is never overwritten. */
  function magnetic(el) {
    if (!mqFine.matches || reduced() || !mark(el, 'mag')) return;
    el.classList.add('um-magnetic');
    var strength = parseFloat(el.getAttribute('data-magnetic')) || 0.3, max = 10;
    var tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
    function tick() {
      var k = (tx === 0 && ty === 0) ? 0.12 : 0.22;
      cx += (tx - cx) * k; cy += (ty - cy) * k;
      if (Math.abs(tx - cx) < 0.05 && Math.abs(ty - cy) < 0.05) { cx = tx; cy = ty; raf = 0; }
      el.style.translate = (cx === 0 && cy === 0) ? '' : cx.toFixed(2) + 'px ' + cy.toFixed(2) + 'px';
      if (raf) raf = requestAnimationFrame(tick);
    }
    function go() { if (!raf) raf = requestAnimationFrame(tick); }
    el.addEventListener('pointermove', function (e) {
      var r = el.getBoundingClientRect();
      tx = Math.max(-max, Math.min(max, (e.clientX - (r.left + r.width / 2)) * strength));
      ty = Math.max(-max, Math.min(max, (e.clientY - (r.top + r.height / 2)) * strength));
      go();
    });
    el.addEventListener('pointerleave', function () { tx = 0; ty = 0; go(); });
  }

  /* 06 Mouse spotlight */
  function spotlight(el) {
    if (!mqFine.matches || !mark(el, 'spot')) return;
    ensurePositioned(el);
    el.classList.add('um-spot-host');
    if (!el.querySelector(':scope > .um-spot')) {
      var s = document.createElement('span');
      s.className = 'um-spot'; s.setAttribute('aria-hidden', 'true');
      el.insertBefore(s, el.firstChild);
    }
    el.addEventListener('pointermove', function (e) {
      var r = el.getBoundingClientRect();
      el.style.setProperty('--um-mx', (e.clientX - r.left) + 'px');
      el.style.setProperty('--um-my', (e.clientY - r.top) + 'px');
    });
  }

  /* 07 Icon morphing */
  function morph(el, state) {
    if (state != null) el.setAttribute('data-morph', state);
    var cur = el.getAttribute('data-morph');
    el.querySelectorAll(':scope > [data-morph-state]').forEach(function (c) {
      c.classList.toggle('um-on', c.getAttribute('data-morph-state') === cur);
    });
  }
  function morphInit(el) {
    if (!mark(el, 'morph')) return;
    morph(el);
    new MutationObserver(function () { morph(el); }).observe(el, { attributes: true, attributeFilter: ['data-morph'] });
    var syncAttr = el.getAttribute('data-morph-sync');
    if (syncAttr) {
      var host = el.closest('[' + syncAttr + ']') || el;
      var sync = function () { morph(el, host.getAttribute(syncAttr) === 'true' ? 'open' : 'closed'); };
      sync();
      new MutationObserver(sync).observe(host, { attributes: true, attributeFilter: [syncAttr] });
    }
  }

  /* 08 Expanding buttons: auto width on label change (WAAPI, leaves site transitions alone) */
  function autowidth(el) {
    if (!mark(el, 'aw')) return;
    el.classList.add('um-autowidth');
    var last = el.getBoundingClientRect().width, a = null;
    new MutationObserver(function () {
      var from = a ? el.getBoundingClientRect().width : last;
      if (a) { a.cancel(); a = null; }
      var next = el.getBoundingClientRect().width;
      last = next;
      if (reduced() || Math.abs(next - from) < 1) return;
      a = anim(el, [{ width: from + 'px' }, { width: next + 'px' }], { duration: 260 });
      if (a) a.onfinish = function () { a = null; };
    }).observe(el, { childList: true, characterData: true, subtree: true });
  }

  /* 09 Slide direction */
  function slideIn(el, dir) {
    if (!el) return;
    var dx = reduced() ? 0 : 24 * (dir || 1);
    if (el._umSlide) el._umSlide.cancel();
    el._umSlide = anim(el, [{ opacity: 0, translate: dx + 'px 0' }, { opacity: 1, translate: '0 0' }], { duration: reduced() ? 150 : 340 });
  }
  function shown(n) { return !n.hidden && n.getAttribute('aria-hidden') !== 'true' && n.offsetParent !== null; }
  function slideSteps(c) {
    if (!mark(c, 'steps')) return;
    var kids = function () { return Array.prototype.filter.call(c.children, function (n) { return n.nodeType === 1; }); };
    var cur = kids().findIndex(shown);
    new MutationObserver(function () {
      var k = kids(), idx = k.findIndex(shown);
      if (idx >= 0 && idx !== cur) { if (cur >= 0) slideIn(k[idx], idx > cur ? 1 : -1); cur = idx; }
    }).observe(c, { subtree: false, childList: true, attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'class', 'style'], attributeOldValue: false, characterData: false });
    Array.prototype.forEach.call(c.children, function (n) {
      new MutationObserver(function () {
        var k = kids(), idx = k.findIndex(shown);
        if (idx >= 0 && idx !== cur) { if (cur >= 0) slideIn(k[idx], idx > cur ? 1 : -1); cur = idx; }
      }).observe(n, { attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'class', 'style'] });
    });
  }

  /* 10 Animated sorting (FLIP) */
  function rects(c) {
    var m = new Map(), cr = c.getBoundingClientRect();
    Array.prototype.forEach.call(c.children, function (n) {
      if (n.nodeType !== 1 || n.classList.contains('um-ind')) return;
      var r = n.getBoundingClientRect();
      m.set(n, { x: r.left - cr.left, y: r.top - cr.top });
    });
    return m;
  }
  function playFlip(c, before) {
    if (reduced()) return;
    var after = rects(c);
    after.forEach(function (pos, n) {
      var old = before.get(n);
      if (n.classList.contains('um-dragging')) return;
      if (!old) { anim(n, [{ opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1 }], { duration: 280 }); return; }
      var dx = old.x - pos.x, dy = old.y - pos.y;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      if (n._umFlip) n._umFlip.cancel();
      n._umFlip = anim(n, [{ translate: dx + 'px ' + dy + 'px' }, { translate: '0 0' }], { duration: 380 });
    });
  }
  function flip(c, mutate) { var b = rects(c); mutate(); playFlip(c, b); }
  function flipAuto(c) {
    if (!mark(c, 'flip')) return;
    var cache = rects(c);
    var refresh = function () { cache = rects(c); };
    new MutationObserver(function () {
      if (c._umDragging) { refresh(); return; }
      playFlip(c, cache); setTimeout(refresh, 400);
    }).observe(c, { childList: true });
    addEventListener('resize', refresh, { passive: true });
    addEventListener('scroll', refresh, { passive: true });
  }
  function remove(el) {
    return new Promise(function (res) {
      if (reduced()) { el.remove(); return res(); }
      var h = el.getBoundingClientRect().height;
      el.style.overflow = 'hidden';
      var a = anim(el, [{ height: h + 'px', opacity: 1 }, { height: '0px', opacity: 0, marginTop: '0px', marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px' }], { duration: 300, fill: 'forwards' });
      a.onfinish = function () { el.remove(); res(); };
    });
  }

  /* 11 Drag and drop: sortable lists */
  function sortable(c) {
    if (!mark(c, 'sort')) return;
    ensurePositioned(c); // children's offsetParent must be the list
    flipAuto(c);
    var drag = null;
    function items() { return Array.prototype.filter.call(c.children, function (n) { return n.nodeType === 1 && !n.classList.contains('um-ind'); }); }
    function emit() {
      c.dispatchEvent(new CustomEvent('um:reorder', { bubbles: true, detail: { order: items().map(function (n) { return n.getAttribute('data-id'); }) } }));
    }
    c.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      var item = e.target.closest('[data-sortable] > *');
      if (!item || item.parentElement !== c) return;
      var handle = c.querySelector('[data-drag-handle]');
      if (handle && !e.target.closest('[data-drag-handle]')) return;
      if (!handle && e.target.closest('a, button, input, select, textarea, [contenteditable]')) return;
      var r = item.getBoundingClientRect();
      drag = { item: item, id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top, live: false };
    });
    addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var it = drag.item;
      if (!drag.live) {
        if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
        drag.live = true; c._umDragging = true;
        try { it.setPointerCapture(e.pointerId); } catch (x) {}
        it.classList.add('um-dragging');
        document.body.style.userSelect = 'none';
      }
      e.preventDefault();
      // Hit-test against layout boxes (offset*), not visual rects, so siblings mid-FLIP don't dodge the pointer.
      var cr = c.getBoundingClientRect();
      var bl = cr.left + c.clientLeft - c.scrollLeft, bt = cr.top + c.clientTop - c.scrollTop;
      var px = e.clientX - bl, py = e.clientY - bt;
      var list = items();
      for (var i = 0; i < list.length; i++) {
        var n = list[i]; if (n === it) continue;
        if (px >= n.offsetLeft && px <= n.offsetLeft + n.offsetWidth && py >= n.offsetTop && py <= n.offsetTop + n.offsetHeight) {
          var before = rects(c), mine = list.indexOf(it);
          c.insertBefore(it, i > mine ? n.nextSibling : n);
          playFlip(c, before);
          break;
        }
      }
      it.style.translate = (px - drag.ox - it.offsetLeft) + 'px ' + (py - drag.oy - it.offsetTop) + 'px';
    }, { passive: false });
    function end(e) {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      var it = drag.item, live = drag.live;
      drag = null; c._umDragging = false;
      if (!live) return;
      document.body.style.userSelect = '';
      var t = it.style.translate || '0px 0px';
      it.style.translate = '';
      it.classList.remove('um-dragging');
      if (!reduced()) anim(it, [{ translate: t }, { translate: '0 0' }], { duration: 420, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
      emit();
    }
    addEventListener('pointerup', end); addEventListener('pointercancel', end);
    c.addEventListener('keydown', function (e) {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      var it = e.target.closest('[data-sortable] > *');
      if (!it || it.parentElement !== c) return;
      e.preventDefault();
      var sib = e.key === 'ArrowUp' ? it.previousElementSibling : it.nextElementSibling;
      if (!sib) return;
      flip(c, function () { c.insertBefore(it, e.key === 'ArrowUp' ? sib : sib.nextSibling); });
      it.focus(); emit();
    });
  }
  /* 11 Drag and drop: file drop zones */
  function dropzone(z) {
    if (!mark(z, 'drop')) return;
    z.classList.add('um-drop');
    var depth = 0;
    z.addEventListener('dragenter', function () { depth++; z.classList.add('um-over'); });
    z.addEventListener('dragleave', function () { if (--depth <= 0) { depth = 0; z.classList.remove('um-over'); } });
    z.addEventListener('drop', function () {
      depth = 0; z.classList.remove('um-over');
      anim(z, [{ scale: 1.03 }, { scale: 1 }], { duration: 360, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
    });
  }

  /* 13 Animated undo */
  var stack = null;
  function undo(o) {
    o = o || {};
    var duration = o.duration || 5000, el = o.el, settled = false;
    if (!stack) { stack = document.createElement('div'); stack.className = 'um-toasts'; document.body.appendChild(stack); }
    var placeholderH = 0;
    if (el) {
      placeholderH = el.getBoundingClientRect().height;
      el._umDisplay = el.style.display;
      if (reduced()) el.style.display = 'none';
      else {
        el.style.overflow = 'hidden';
        el._umUndoA = anim(el, [{ height: placeholderH + 'px', opacity: 1 }, { height: '0px', opacity: 0, marginTop: '0px', marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px' }], { duration: 300, fill: 'forwards' });
      }
    }
    var t = document.createElement('div');
    t.className = 'um-toast'; t.setAttribute('role', 'status'); t.setAttribute('data-state', 'enter');
    var msg = document.createElement('span'); msg.textContent = o.message || 'Deleted';
    var btn = document.createElement('button'); btn.type = 'button'; btn.textContent = o.undoLabel || 'Undo';
    var bar = document.createElement('span'); bar.className = 'um-toast-bar';
    t.appendChild(msg); t.appendChild(btn); t.appendChild(bar);
    stack.appendChild(t);
    requestAnimationFrame(function () { requestAnimationFrame(function () { t.setAttribute('data-state', 'in'); }); });
    var barA = bar.animate ? bar.animate([{ scale: '1 1' }, { scale: '0 1' }], { duration: duration, easing: 'linear', fill: 'forwards' }) : null;
    var timer = null, left = duration, started = performance.now();
    function arm() { started = performance.now(); timer = setTimeout(commit, left); if (barA) barA.play(); }
    function pause() { clearTimeout(timer); left -= performance.now() - started; if (barA) barA.pause(); }
    t.addEventListener('pointerenter', pause); t.addEventListener('pointerleave', arm);
    function close() {
      t.setAttribute('data-state', 'exit');
      setTimeout(function () { t.remove(); }, 360);
    }
    function commit() {
      if (settled) return; settled = true; clearTimeout(timer); close();
      if (el) el.remove();
      if (o.onCommit) o.onCommit();
    }
    btn.addEventListener('click', function () {
      if (settled) return; settled = true; clearTimeout(timer); close();
      if (el) {
        if (el._umUndoA) el._umUndoA.cancel();
        el.style.display = el._umDisplay || '';
        el.style.overflow = '';
        if (!reduced()) anim(el, [{ height: '0px', opacity: 0 }, { height: placeholderH + 'px', opacity: 1 }], { duration: 320 }).onfinish = function () { el.style.height = ''; };
      }
      if (o.onUndo) o.onUndo();
    });
    arm();
    return { commit: commit };
  }

  /* Scan */
  function scan(root) {
    root = root && root.querySelectorAll ? root : document;
    each(root, sel(PRESS, cfg.press), press);
    each(root, sel('[role="tablist"], [data-tabs]', cfg.tabs), tabs);
    each(root, sel('[data-count]', cfg.counters), counter);
    each(root, '[data-count-live]', liveCounter);
    each(root, 'details', details);
    each(root, '[data-expand-card]', expandCard);
    each(root, sel('[data-magnetic]', cfg.magnetic), magnetic);
    each(root, sel('[data-spotlight]', cfg.spotlight), spotlight);
    each(root, '[data-morph]', morphInit);
    each(root, '[data-autowidth]', autowidth);
    each(root, sel('[data-slide-steps]', cfg.slides), slideSteps);
    each(root, sel('[data-flip]', cfg.flip), flipAuto);
    each(root, '[data-sortable]', sortable);
    each(root, sel('[data-dropzone]', cfg.dropzones), dropzone);
  }

  window.UIMotion = { scan: scan, undo: undo, flip: flip, slideIn: slideIn, count: count, morph: morph, remove: remove, animateHeight: animateHeight };

  function start() {
    scan(document);
    var pending = [], queued = false;
    new MutationObserver(function (muts) {
      muts.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType === 1 && !(n.classList && (n.classList.contains('um-spot') || n.classList.contains('um-ind') || n.classList.contains('um-toast')))) pending.push(n); }); });
      if (queued || !pending.length) return;
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        var list = pending; pending = [];
        list.forEach(function (n) { if (n.isConnected) scan(n); });
      });
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
