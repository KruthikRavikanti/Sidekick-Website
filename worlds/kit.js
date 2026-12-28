/* Sidekick game kit (kit-1).
 *
 * This file runs only inside the locked game frame. A generated game is plain
 * JavaScript that calls Sidekick.game({...}); the kit supplies the brand, the
 * stage, dragging, the round flow, hints, scoring and the report back to the app.
 * The same hooks the kit exposes on window.__SK are what the robot player drives.
 */
(function () {
  'use strict';
  var KIT = 'kit-1';
  // The host page only trusts messages that carry this token. It lives in this closure and the
  // kit removes its own script tag, so game code that runs afterwards cannot read or forge it.
  var TOKEN = 'preview';
  var HOST = window.parent;
  try { if (document.currentScript && document.currentScript.parentNode) document.currentScript.parentNode.removeChild(document.currentScript); } catch (_) { /* keep running */ }
  var INIT = window.__SK_INIT || {};
  var root = document.getElementById('sk-root');
  var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var PALETTE = { forest: '#054a29', lime: '#b7ce63', orange: '#f79256', berry: '#aa6da3', cream: '#fff9f0', night: '#1c1b22',
    sky: '#6ec3f4', sun: '#ffd45c', coral: '#ff7f6b', mint: '#7fd8b5', grape: '#8a6fe8', sand: '#f4dfb5', white: '#ffffff',
    leaf: '#58b368', border: '#e8e4d4', muted: '#5c7060' };
  var SCENES = ['meadow', 'sky', 'kitchen', 'ocean', 'space', 'night', 'desk', 'candy', 'sand', 'forest', 'city', 'paper', 'snow', 'field'];

  // ------------------------------------------------------------ small helpers
  function post(type, data) {
    var message = { sidekick: KIT, type: type, token: TOKEN };
    for (var key in data || {}) if (key !== 'token' && key !== 'sidekick') message[key] = data[key];
    try { HOST.postMessage(message, '*'); } catch (_) { /* no host in tests */ }
  }
  function h(tag, cls, text) { var el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; }
  function esc(text) { return String(text).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Kid-facing text is escaped. {3/4} becomes a stacked fraction; x^2, 10^{-3} and 2^(3t) become raised exponents.
  function rich(text) {
    return esc(text == null ? '' : text)
      .replace(/\{\s*([^{}\/]{1,12}?)\s*\/\s*([^{}\/]{1,12}?)\s*\}/g, '<span class="sk-frac"><span>$1</span><span>$2</span></span>')
      .replace(/((?:[$\d−-]+)?<span class="sk-frac"><span>[^<]*<\/span><span>[^<]*<\/span><\/span>[.,?!;:%)’]+)/g, '<span style="white-space:nowrap">$1</span>')   // a period never starts a line by itself
      .replace(/\^\{([^{}]{1,12})\}/g, '<sup>$1</sup>').replace(/\^\(([^()<>]{1,14})\)/g, '<sup>$1</sup>').replace(/\^(−?-?(?:[0-9]{1,3}|[A-Za-z]))/g, '<sup>$1</sup>')
      .replace(/\n/g, '<br>');
  }
  function plain(text) { return String(text == null ? '' : text).replace(/\{\s*([^{}\/]+?)\s*\/\s*([^{}\/]+?)\s*\}/g, '$1/$2'); }
  function color(name) { return PALETTE[name] || name; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function hash(text) { var x = 2166136261; for (var i = 0; i < text.length; i++) { x ^= text.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; }
  function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = b; b = a % b; a = t; } return a || 1; }
  function restart(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

  // ------------------------------------------------------------------- stage
  function Stage(game) {
    this.game = game; this.H = 70; this.locked = false;
    this.sprites = {}; this.zones = {}; this.widgets = {}; this.handles = {}; this.tracks = {};
    this.listeners = []; this.timers = []; this.picked = null; this.counter = 0; this.dirty = false;
    var el = this.el = h('div', 'sk-stage');
    el.setAttribute('role', 'application'); el.setAttribute('aria-label', 'Game stage');
    var st = this;
    el.addEventListener('click', function (event) { if (event.target === el && st.picked) st._release(st.picked); });
    this.size(70);
  }
  Stage.prototype._auto = function (prefix) { this.counter += 1; return prefix + this.counter; };
  Stage.prototype.size = function (height) { this.H = clamp(Number(height) || 70, 40, 130); this.el.style.aspectRatio = '100 / ' + this.H; return this; };
  Stage.prototype.scene = function (name) {
    var el = this.el; SCENES.forEach(function (s) { el.classList.remove('sk-scene-' + s); });
    if (SCENES.indexOf(name) >= 0) el.classList.add('sk-scene-' + name); else if (name) el.style.background = String(name);
    return this;
  };
  Stage.prototype.unit = function () { return this.el.getBoundingClientRect().width / 100 || 1; };
  Stage.prototype.toUnits = function (clientX, clientY) { var r = this.el.getBoundingClientRect(), u = r.width / 100 || 1; return { x: (clientX - r.left) / u, y: (clientY - r.top) / u }; };
  Stage.prototype.toClient = function (x, y) { var r = this.el.getBoundingClientRect(), u = r.width / 100 || 1; return { x: r.left + x * u, y: r.top + y * u }; };
  Stage.prototype.on = function (name, fn) { if (name === 'change' && typeof fn === 'function') this.listeners.push(fn); return this; };
  Stage.prototype.changed = function () {
    this.dirty = true;
    if (this.notifying) return;
    this.notifying = true;
    try { for (var i = 0; i < this.listeners.length; i++) this.listeners[i](this); }
    catch (error) { this.notifying = false; this.game.fail(error); return; }
    this.notifying = false;
    this.game.onChange();
  };
  Stage.prototype.get = function (id) { return this.sprites[id] || this.zones[id] || this.widgets[id] || this.tracks[id] || null; };
  Stage.prototype.all = function (kind) { var out = []; for (var id in this.sprites) if (!kind || this.sprites[id].kind === kind) out.push(this.sprites[id]); return out; };
  Stage.prototype.lock = function (value) { this.locked = value !== false; if (this.locked && this.picked) this._pick(null); return this; };
  Stage.prototype.after = function (ms, fn) { var st = this; var t = setTimeout(function () { try { fn(); } catch (error) { st.game.fail(error); } }, reduced ? Math.min(ms, 60) : ms); this.timers.push(function () { clearTimeout(t); }); return t; };
  Stage.prototype.every = function (ms, fn) { var st = this; var t = setInterval(function () { try { fn(); } catch (error) { st.game.fail(error); } }, Math.max(100, ms)); this.timers.push(function () { clearInterval(t); }); return t; };
  Stage.prototype.destroy = function () { this.timers.forEach(function (stop) { stop(); }); this.timers = []; this.listeners = []; if (this.el.parentNode) this.el.parentNode.removeChild(this.el); };
  Stage.prototype.handle = function (id, el, kind, ref) { el.setAttribute('data-sk-id', id); this.handles[id] = { id: id, el: el, kind: kind || 'tap', ref: ref || null }; return el; };
  // Any custom element (SVG, canvas, HTML) can join the stage. Give it an id and onTap to make it playable and testable.
  Stage.prototype.add = function (el, opts) {
    opts = opts || {}; var st = this;
    if (typeof el === 'string') { var box = h('div'); box.innerHTML = el; el = box; }
    el.style.position = 'absolute';
    if (opts.x != null) { el.style.left = 'calc(' + opts.x + ' * 1cqw)'; el.style.top = 'calc(' + (opts.y || 0) + ' * 1cqw)'; }
    if (opts.w != null) el.style.width = 'calc(' + opts.w + ' * 1cqw)';
    if (opts.h != null) el.style.height = 'calc(' + opts.h + ' * 1cqw)';
    el.style.zIndex = opts.z != null ? opts.z : 1;
    if (opts.id && typeof opts.onTap === 'function') {
      el.setAttribute('role', 'button'); el.tabIndex = 0; el.style.cursor = 'pointer';
      if (opts.label) el.setAttribute('aria-label', plain(opts.label));
      var fire = function () { if (st.locked) return; try { opts.onTap(st.game.sk); } catch (error) { st.game.fail(error); return; } st.changed(); };
      el.addEventListener('click', fire);
      el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fire(); } });
      this.handle(opts.id, el, 'tap');
    } else if (opts.id) el.setAttribute('data-sk-id', opts.id);
    this.el.appendChild(el); return el;
  };
  // A plain coloured block for scenery, bars and fill levels. set({x, y, w, h, color}) animates.
  Stage.prototype.block = function (o) {
    o = o || {}; var el = h('div'), st = this, state = { x: o.x || 0, y: o.y || 0, w: o.w != null ? o.w : 10, h: o.h != null ? o.h : 10 };
    el.style.cssText = 'pointer-events:none;transition:left .35s ease,top .35s ease,width .35s ease,height .35s ease,background .25s,opacity .25s;';
    el.style.zIndex = o.z != null ? o.z : 1;
    el.style.borderRadius = (o.round != null ? o.round : 1.5) + 'cqw';
    if (o.border) el.style.border = '.5cqw solid ' + color(o.border);
    if (o.opacity != null) el.style.opacity = o.opacity;
    function paint() { el.style.left = 'calc(' + state.x + ' * 1cqw)'; el.style.top = 'calc(' + state.y + ' * 1cqw)'; el.style.width = 'calc(' + Math.max(0, state.w) + ' * 1cqw)'; el.style.height = 'calc(' + Math.max(0, state.h) + ' * 1cqw)'; }
    var api = { id: o.id || st._auto('block'), el: el, get x() { return state.x; }, get y() { return state.y; }, get w() { return state.w; }, get h() { return state.h; },
      set: function (next) { ['x', 'y', 'w', 'h'].forEach(function (k) { if (next[k] != null) state[k] = Number(next[k]); }); if (next.color) el.style.background = color(next.color); if (next.opacity != null) el.style.opacity = next.opacity; paint(); return api; },
      hide: function () { el.style.opacity = 0; return api; }, show: function () { el.style.opacity = o.opacity != null ? o.opacity : 1; return api; } };
    el.style.background = color(o.color || 'lime'); paint(); el.setAttribute('data-sk-id', api.id); this.widgets[api.id] = api; this.el.appendChild(el); return api;
  };
  Stage.prototype.burst = function (x, y, items) {
    if (reduced) return;
    items = items && items.length ? items : ['✨', '⭐', '✨'];
    for (var i = 0; i < 9; i++) {
      var bit = h('div', 'sk-fx', items[i % items.length]);
      this.el.appendChild(bit);
      var angle = (Math.PI * 2 * i) / 9 + 0.3, dist = 9 + (i % 3) * 4;
      var from = 'translate(calc(' + x + ' * 1cqw - 50%), calc(' + y + ' * 1cqw - 50%)) scale(.4)';
      var to = 'translate(calc(' + (x + Math.cos(angle) * dist) + ' * 1cqw - 50%), calc(' + (y + Math.sin(angle) * dist) + ' * 1cqw - 50%)) scale(1.1)';
      var anim = bit.animate([{ transform: from, opacity: 1 }, { transform: to, opacity: 0 }], { duration: 700, easing: 'ease-out' });
      anim.onfinish = (function (node) { return function () { if (node.parentNode) node.parentNode.removeChild(node); }; })(bit);
    }
  };

  // ------------------------------------------------------------------ sprites
  function Sprite(stage, o) {
    this.stage = stage; this.id = o.id || stage._auto('sprite');
    this.kind = o.kind || null; this.data = o.data || {}; this.size = o.size || 10;
    this.value = o.value != null ? o.value : null;
    this.zoneRef = null; this.track = null; this.locked = false; this.mode = o.drag || false;
    var el = this.el = h('div', 'sk-sprite');
    this._paint(o);
    this.homeX = this.x = Number(o.x) || 0; this.homeY = this.y = Number(o.y) || 0;
    el.style.zIndex = o.z != null ? o.z : 10; this.homeZone = null;
    el.setAttribute('aria-label', plain(o.label || o.text || o.caption || o.kind || o.emoji || this.id));
    this._place(true);
    stage.el.appendChild(el);
    stage.sprites[this.id] = this;
    var sp = this;
    if (o.drag) { el.classList.add('sk-drag'); el.tabIndex = 0; el.setAttribute('role', 'button'); stage._enableDrag(this); stage.handle(this.id, el, 'drag', this); }
    if (typeof o.tap === 'function') {
      el.classList.add('sk-tap'); el.tabIndex = 0; el.setAttribute('role', 'button');
      var fire = function () { if (stage.locked || sp.locked) return; try { o.tap(sp, stage.game.sk); } catch (error) { stage.game.fail(error); return; } stage.changed(); };
      el.addEventListener('click', fire);
      el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fire(); } });
      if (!o.drag) stage.handle(this.id, el, 'tap', this);
    }
    if (!o.drag && typeof o.tap !== 'function') { el.setAttribute('data-sk-id', this.id); el.style.pointerEvents = 'none'; el.setAttribute('role', 'img'); }
    this.angle = 0; if (o.turn) this.turn(o.turn);
    if (o.float) el.classList.add('sk-float');
    if (o.badge != null) this.badge(o.badge);
    if (o.hidden) el.classList.add('sk-hidden');
  }
  Sprite.prototype._paint = function (o) {
    var el = this.el;
    ['sk-emoji', 'sk-text', 'sk-shape', 'sk-custom', 'circle', 'plain'].forEach(function (c) { el.classList.remove(c); });
    if (o.emoji != null) { el.classList.add('sk-emoji'); el.textContent = o.emoji; this.emoji = o.emoji; }
    else if (o.text != null) { el.classList.add('sk-text'); if (o.plain) el.classList.add('plain'); var rt = rich(o.text); el.innerHTML = rt.indexOf('sk-frac') >= 0 || rt.indexOf('<sup>') >= 0 ? '<span>' + rt + '</span>' : rt; this.text = String(o.text); if (o.color) el.style.setProperty('--tc', color(o.color)); if (o.size == null && !this._sized) this.size = 4.4; }
    else if (o.shape) { el.classList.add('sk-shape'); if (o.shape === 'circle') el.classList.add('circle'); el.style.setProperty('--w', o.w || this.size); el.style.setProperty('--h', o.h || o.w || this.size); el.style.setProperty('--c', color(o.color || 'orange')); el.innerHTML = o.caption != null ? rich(o.caption) : ''; if (o.size == null && !this._sized) this.size = 3.6; }
    else if (o.svg != null || o.html != null) { el.classList.add('sk-custom'); el.style.setProperty('--w', o.w || this.size); el.style.setProperty('--h', o.h || o.w || this.size); el.innerHTML = o.svg != null ? o.svg : o.html; }
    this._sized = true;
    el.style.setProperty('--s', this.size);
  };
  Sprite.prototype._place = function (jump) {
    var el = this.el;
    if (jump) { el.classList.add('sk-nomove'); }
    el.style.setProperty('--x', this.x.toFixed(3)); el.style.setProperty('--y', this.y.toFixed(3));
    if (jump) { void el.offsetWidth; if (!el.classList.contains('sk-held')) el.classList.remove('sk-nomove'); }
  };
  Sprite.prototype._w = function () { return this.el.offsetWidth / this.stage.unit(); };
  Sprite.prototype._h = function () { return this.el.offsetHeight / this.stage.unit(); };
  Object.defineProperty(Sprite.prototype, 'zone', { get: function () { return this.zoneRef ? this.zoneRef.id : null; } });
  Sprite.prototype.moveTo = function (x, y, opts) { this.x = clamp(Number(x), -20, 120); this.y = clamp(Number(y), -20, this.stage.H + 20); this._place(opts && opts.jump); return this; };
  Sprite.prototype.setHome = function (x, y) { this.homeX = x; this.homeY = y; return this; };
  Sprite.prototype.place = function (zoneId, index) {
    var zone = typeof zoneId === 'string' ? this.stage.zones[zoneId] : zoneId;
    if (!zone) return this;
    if (this.zoneRef && this.zoneRef !== zone) this.zoneRef._remove(this);
    zone._add(this, index); return this;
  };
  Sprite.prototype.home = function () {
    var homeZone = this.homeZone && this.stage.zones[this.homeZone];
    if (homeZone) { if (this.zoneRef !== homeZone) { if (this.zoneRef) this.zoneRef._remove(this); homeZone._add(this); } else homeZone._layout(); return this; }
    if (this.zoneRef) this.zoneRef._remove(this); this.moveTo(this.homeX, this.homeY); return this;
  };
  Sprite.prototype.set = function (o) {
    if (o.data) for (var key in o.data) this.data[key] = o.data[key];
    if (o.value !== undefined) this.value = o.value;
    if (o.kind !== undefined) this.kind = o.kind;
    if (o.size != null) { this.size = o.size; this.el.style.setProperty('--s', o.size); }
    if (o.emoji != null || o.text != null || o.shape || o.svg != null || o.html != null) this._paint(o);
    if (o.label) this.el.setAttribute('aria-label', plain(o.label));
    if (this.zoneRef) this.zoneRef._layout();
    return this;
  };
  Sprite.prototype.badge = function (text) {
    var b = this.el.querySelector('.sk-badge');
    if (text == null || text === '') { if (b) b.parentNode.removeChild(b); return this; }
    if (!b) { b = h('span', 'sk-badge'); this.el.appendChild(b); }
    b.textContent = text; return this;
  };
  Sprite.prototype.pop = function () { restart(this.el, 'sk-pop'); return this; };
  Sprite.prototype.shake = function () { restart(this.el, 'sk-shake'); return this; };
  Sprite.prototype.spin = function () { restart(this.el, 'sk-spin'); return this; };
  Sprite.prototype.turn = function (degrees) { this.angle = Number(degrees) || 0; this.el.style.setProperty('--r', this.angle + 'deg'); return this; };
  Sprite.prototype.float = function (on) { this.el.classList.toggle('sk-float', on !== false); return this; };
  Sprite.prototype.hide = function () { this.el.classList.add('sk-hidden'); return this; };
  Sprite.prototype.show = function () { this.el.classList.remove('sk-hidden'); return this; };
  Sprite.prototype.lock = function (value) { this.locked = value !== false; return this; };
  Sprite.prototype.front = function () { var st = this.stage; st.topZ = (st.topZ || 10) + 1; if (st.topZ > 48) st.topZ = 11; this.el.style.zIndex = st.topZ; return this; };
  Sprite.prototype.remove = function () {
    if (this.zoneRef) this.zoneRef._remove(this);
    if (this.stage.picked === this) this.stage._pick(null);
    if (this.el.parentNode) this.el.parentNode.removeChild(this.el);
    delete this.stage.sprites[this.id]; delete this.stage.handles[this.id];
  };

  Stage.prototype.sprite = function (o) { o = o || {}; if (o.id && this.sprites[o.id]) this.sprites[o.id].remove(); var sp = new Sprite(this, o); if (o.zone && this.zones[o.zone]) { sp.homeZone = o.zone; sp.place(o.zone); } return sp; };

  // -------------------------------------------------------------------- zones
  function Zone(stage, o) {
    this.stage = stage; this.id = o.id || stage._auto('zone');
    this.x = Number(o.x) || 0; this.y = Number(o.y) || 0; this.w = Number(o.w) || 20; this.h = Number(o.h) || 16;
    this.layout = o.layout || 'flow'; this.cols = o.cols || 0; this.rows = o.rows || 0;
    this.capacity = o.capacity != null ? o.capacity : Infinity; this.accepts = o.accepts || null;
    this.pad = o.pad != null ? o.pad : 1.6; this.gap = o.gap != null ? o.gap : 1; this.onDrop = o.onDrop || null; this.onReject = o.onReject || null; this.swap = !!o.swap;
    this.sprites = []; this.data = o.data || {}; this.kind = o.kind || null;
    var el = this.el = h('div', 'sk-zone sk-zone-' + (o.look || 'tray'));
    ['x', 'y', 'w', 'h'].forEach(function (key) { el.style.setProperty('--' + key, this[key]); }, this);
    if (o.color) el.style.setProperty('--zc', color(o.color));
    el.setAttribute('role', 'group'); el.setAttribute('aria-label', plain(o.label || this.id)); el.tabIndex = 0;
    el.style.zIndex = o.z != null ? o.z : 2; this.align = o.align || 'center';
    if (o.label && o.showLabel !== false) { var tag = h('span', 'sk-zone-label' + (o.labelAt === 'top' ? ' top' : o.labelAt === 'in' ? ' in' : '')); tag.innerHTML = rich(o.label); el.appendChild(tag); this.labelEl = tag; }
    var zone = this;
    var drop = function () { if (stage.picked && !stage.locked) stage._dropInto(stage.picked, zone, null, true); };
    el.addEventListener('click', drop);
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); drop(); } });
    stage.el.insertBefore(el, stage.el.firstChild);
    stage.zones[this.id] = this;
    stage.handles[this.id] = { id: this.id, el: el, kind: 'zone', ref: this };
    el.setAttribute('data-sk-id', this.id);
  }
  Object.defineProperty(Zone.prototype, 'count', { get: function () { return this.sprites.length; } });
  Object.defineProperty(Zone.prototype, 'ids', { get: function () { return this.sprites.map(function (s) { return s.id; }); } });
  Zone.prototype.has = function (sprite) { var id = typeof sprite === 'string' ? sprite : sprite.id; return this.sprites.some(function (s) { return s.id === id; }); };
  Zone.prototype.kinds = function () { return this.sprites.map(function (s) { return s.kind; }); };
  Zone.prototype.values = function () { return this.sprites.map(function (s) { return s.value; }); };
  Zone.prototype.texts = function () { return this.sprites.map(function (s) { return s.text != null ? s.text : s.emoji; }); };
  Zone.prototype.sum = function (key) { return this.sprites.reduce(function (total, s) { var v = typeof key === 'function' ? key(s) : key ? s.data[key] : s.value; return total + (Number(v) || 0); }, 0); };
  Zone.prototype.countOf = function (kind) { return this.sprites.filter(function (s) { return s.kind === kind; }).length; };
  Zone.prototype.setLabel = function (text) { if (this.labelEl) this.labelEl.innerHTML = rich(text); this.el.setAttribute('aria-label', plain(text)); return this; };
  Zone.prototype.clear = function () { var z = this; this.sprites.slice().forEach(function (s) { if (s.homeZone === z.id) s.homeZone = null; s.home(); }); return this; };
  Zone.prototype._canTake = function (sprite) {
    if (this.has(sprite)) return true;
    if (this.sprites.length >= this.capacity && !(this.swap && this.sprites.some(function (s) { return !!s.mode; }))) return false;
    if (typeof this.accepts === 'function') { try { return !!this.accepts(sprite, this); } catch (_) { return false; } }
    if (Array.isArray(this.accepts)) return this.accepts.indexOf(sprite.kind) >= 0;
    if (typeof this.accepts === 'string') return sprite.kind === this.accepts;
    return true;
  };
  Zone.prototype._add = function (sprite, index) {
    var at = this.sprites.indexOf(sprite); if (at >= 0) this.sprites.splice(at, 1);
    if (index == null || index > this.sprites.length) index = this.sprites.length;
    this.sprites.splice(index, 0, sprite); sprite.zoneRef = this; sprite.front(); this._layout();
  };
  Zone.prototype._remove = function (sprite) { var at = this.sprites.indexOf(sprite); if (at >= 0) this.sprites.splice(at, 1); if (sprite.zoneRef === this) sprite.zoneRef = null; this._layout(); };
  Zone.prototype._layout = function () {
    var n = this.sprites.length, z = this; if (!n || this.layout === 'free') return;
    var innerW = this.w - this.pad * 2, innerH = this.h - this.pad * 2;
    if (this.layout === 'grid') {
      var cols = this.cols || Math.ceil(Math.sqrt(Math.max(n, isFinite(this.capacity) ? this.capacity : n)));
      var rows = this.rows || Math.ceil(Math.max(n, isFinite(this.capacity) ? this.capacity : n) / cols);
      this.sprites.forEach(function (s, i) { s.moveTo(z.x + z.pad + innerW * ((i % cols) + 0.5) / cols, z.y + z.pad + innerH * (Math.floor(i / cols) + 0.5) / rows); });
      return;
    }
    if (this.layout === 'stack') {
      // a pile: items overlap as much as needed to stay inside the zone
      var itemH = this.sprites[0]._h(), step = n > 1 ? Math.max(0.6, Math.min((innerH - itemH) / (n - 1), itemH + this.gap)) : 0;
      this.sprites.forEach(function (s, i) { s.moveTo(z.x + z.w / 2, z.y + z.h / 2 + (i - (n - 1) / 2) * step); });
      return;
    }
    // flow / row: measured widths, wrapping, centred
    var lines = [[]], width = 0;
    this.sprites.forEach(function (s) {
      var w = s._w();
      if (lines[lines.length - 1].length && width + w > innerW && z.layout !== 'row') { lines.push([]); width = 0; }
      lines[lines.length - 1].push({ s: s, w: w, h: s._h() }); width += w + z.gap;
    });
    var heights = lines.map(function (line) { return Math.max.apply(null, line.map(function (item) { return item.h; })); });
    var total = heights.reduce(function (a, b) { return a + b; }, 0) + this.gap * (lines.length - 1);
    var squeeze = total > innerH ? innerH / total : 1, y = this.y + this.h / 2 - (total * squeeze) / 2;
    lines.forEach(function (line, li) {
      var lw = line.reduce(function (a, item) { return a + item.w; }, 0) + z.gap * (line.length - 1);
      var tight = lw > innerW ? innerW / lw : 1, x = z.align === 'start' ? z.x + z.pad : z.align === 'end' ? z.x + z.w - z.pad - lw * tight : z.x + z.w / 2 - (lw * tight) / 2;
      line.forEach(function (item) { item.s.moveTo(x + (item.w * tight) / 2, y + (heights[li] * squeeze) / 2); x += (item.w + z.gap) * tight; });
      y += (heights[li] + z.gap) * squeeze;
    });
  };
  Zone.prototype._indexAt = function (pt, sprite) {
    if (!pt || (this.layout !== 'row' && this.layout !== 'flow')) return null;
    var index = 0; this.sprites.forEach(function (s) { if (s !== sprite && (s.y < pt.y - s._h() / 2 || (Math.abs(s.y - pt.y) <= s._h() / 2 + 2 && s.x < pt.x))) index += 1; });
    return index;
  };
  Stage.prototype.zone = function (o) { return new Zone(this, o || {}); };

  // ----------------------------------------------------------- drag and place
  Stage.prototype._zoneAt = function (pt, sprite) {
    var best = null, bestArea = Infinity, margin = 2.5;
    for (var id in this.zones) {
      var z = this.zones[id];
      if (pt.x >= z.x - margin && pt.x <= z.x + z.w + margin && pt.y >= z.y - margin && pt.y <= z.y + z.h + margin) {
        var area = z.w * z.h; if (area < bestArea) { best = z; bestArea = area; }
      }
    }
    return best;
  };
  Stage.prototype._hover = function (zone) { if (this.hover === zone) return; if (this.hover) this.hover.el.classList.remove('sk-over'); this.hover = zone; if (zone) zone.el.classList.add('sk-over'); };
  Stage.prototype._pick = function (sprite) {
    if (this.picked) this.picked.el.classList.remove('sk-picked');
    this.picked = sprite || null;
    if (sprite) { sprite.el.classList.add('sk-picked'); sprite.front(); }
    for (var id in this.zones) this.zones[id].el.classList.toggle('sk-target', !!sprite && this.zones[id]._canTake(sprite));
  };
  Stage.prototype._release = function (sprite) { // picked sprite, tap on empty stage: send it home
    this._pick(null);
    if (sprite.mode !== 'free' && !sprite.track) { var before = sprite.zoneRef; sprite.home(); if (sprite.zoneRef !== before) this.changed(); }
  };
  Stage.prototype._dropInto = function (sprite, zone, pt, fromTap) {
    var previous = sprite.zoneRef;
    this._pick(null); this._hover(null);
    if (!zone._canTake(sprite)) { sprite.shake(); if (previous) previous._layout(); else if (!fromTap) sprite.home(); if (typeof zone.onReject === 'function') { try { zone.onReject(sprite, zone, this.game.sk); } catch (error) { this.game.fail(error); } } return false; }
    if (previous && previous !== zone) previous._remove(sprite);
    if (zone.swap && !zone.has(sprite) && zone.sprites.length >= zone.capacity) { var out = zone.sprites.filter(function (s) { return !!s.mode; }).pop(); if (out) { if (out.homeZone === zone.id) out.homeZone = null; out.home(); } }
    zone._add(sprite, zone._indexAt(pt, sprite));
    if (zone.layout === 'free' && pt) sprite.moveTo(clamp(pt.x, zone.x + 2, zone.x + zone.w - 2), clamp(pt.y, zone.y + 2, zone.y + zone.h - 2));
    sprite.pop();
    if (typeof zone.onDrop === 'function') { try { zone.onDrop(sprite, zone, this.game.sk); } catch (error) { this.game.fail(error); return false; } }
    this.changed(); return true;
  };
  Stage.prototype._drop = function (sprite, pt, start) {
    this._hover(null);
    if (sprite.track) { sprite.value = sprite.track.nearest(pt.x); sprite.moveTo(sprite.track.at(sprite.value), sprite.track.y + sprite.trackDy); sprite.pop(); this.changed(); return; }
    var zone = this._zoneAt(pt, sprite);
    if (zone) { this._dropInto(sprite, zone, pt, false); return; }
    if (sprite.mode === 'free') { if (sprite.zoneRef) sprite.zoneRef._remove(sprite); sprite.moveTo(clamp(pt.x, 3, 97), clamp(pt.y, 3, this.H - 3)); this.changed(); return; }
    var before = sprite.zoneRef; sprite.home(); if (sprite.zoneRef !== before) this.changed();
  };
  Stage.prototype._enableDrag = function (sprite) {
    var st = this, el = sprite.el, start = null;
    el.addEventListener('pointerdown', function (e) {
      if (st.locked || sprite.locked || e.button > 0) return;
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events */ }
      start = { px: e.clientX, py: e.clientY, x: sprite.x, y: sprite.y, moved: false, id: e.pointerId };
    });
    el.addEventListener('pointermove', function (e) {
      if (!start || e.pointerId !== start.id) return;
      var dx = e.clientX - start.px, dy = e.clientY - start.py, u = st.unit();
      if (!start.moved && Math.hypot(dx, dy) < 7) return;
      if (!start.moved) { start.moved = true; st._pick(null); sprite.front(); el.classList.add('sk-held', 'sk-nomove'); }
      if (sprite.track) { sprite.x = clamp(start.x + dx / u, sprite.track.x, sprite.track.x + sprite.track.w); }
      else { sprite.x = clamp(start.x + dx / u, 2, 98); sprite.y = clamp(start.y + dy / u, 2, st.H - 2); }
      sprite._place(false);
      if (!sprite.track) { var z = st._zoneAt(st.toUnits(e.clientX, e.clientY), sprite); st._hover(z && z._canTake(sprite) ? z : null); }
    });
    var end = function (e) {
      if (!start || e.pointerId !== start.id) return;
      var s = start; start = null;
      try { el.releasePointerCapture(e.pointerId); } catch (_) { /* already released */ }
      if (!s.moved) { if (e.type === 'pointerup' && !sprite.track) { if (st.picked === sprite) st._pick(null); else st._pick(sprite); } return; }
      el.classList.remove('sk-held', 'sk-nomove');
      if (e.type === 'pointercancel') { sprite.moveTo(s.x, s.y); st._hover(null); return; }
      st._drop(sprite, st.toUnits(e.clientX, e.clientY), s);
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('keydown', function (e) {
      if (st.locked || sprite.locked) return;
      if (sprite.track && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); sprite.value = sprite.track.step(sprite.value, e.key === 'ArrowRight' ? 1 : -1); sprite.moveTo(sprite.track.at(sprite.value), sprite.y); st.changed(); return; }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (st.picked === sprite) st._pick(null); else st._pick(sprite); }
      else if (e.key === 'Escape') st._pick(null);
      else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); var before = sprite.zoneRef; sprite.home(); if (sprite.zoneRef !== before) st.changed(); }
    });
  };

  // ------------------------------------------------------- labels and widgets
  Stage.prototype.label = function (o) {
    o = o || {}; var el = h('div', 'sk-label' + (o.card ? ' card' : '') + (o.w ? ' wrap' : ''));
    el.style.setProperty('--x', o.x || 0); el.style.setProperty('--y', o.y || 0); el.style.setProperty('--s', o.size || 4);
    if (o.w) el.style.setProperty('--w', o.w);
    if (o.color) el.style.setProperty('--lc', color(o.color));
    el.style.zIndex = o.z != null ? o.z : 3;
    el.innerHTML = rich(o.text); this.el.appendChild(el);
    var api = { id: o.id || this._auto('label'), el: el, text: String(o.text == null ? '' : o.text),
      set: function (text) { api.text = String(text); el.innerHTML = rich(text); return api; },
      moveTo: function (x, y) { el.style.setProperty('--x', x); el.style.setProperty('--y', y); return api; },
      hide: function () { el.style.visibility = 'hidden'; return api; }, show: function () { el.style.visibility = ''; return api; } };
    el.setAttribute('data-sk-id', api.id); this.widgets[api.id] = api; return api;
  };
  Stage.prototype.button = function (o) {
    o = o || {}; var st = this, el = h('button', 'sk-btn'); el.type = 'button';
    el.style.setProperty('--x', o.x || 0); el.style.setProperty('--y', o.y || 0); el.style.setProperty('--s', o.size || 4);
    if (o.color) el.style.setProperty('--c', color(o.color)); if (o.textColor) el.style.setProperty('--fc', color(o.textColor));
    el.innerHTML = rich(o.text || ''); if (o.label) el.setAttribute('aria-label', plain(o.label));
    var api = { id: o.id || this._auto('button'), el: el, taps: 0, set: function (text) { el.innerHTML = rich(text); return api; }, enable: function (on) { el.disabled = on === false; return api; } };
    el.addEventListener('click', function () { if (st.locked) return; api.taps += 1; try { if (typeof o.onTap === 'function') o.onTap(st.game.sk, api); } catch (error) { st.game.fail(error); return; } st.changed(); });
    this.handle(api.id, el, 'tap', api); this.widgets[api.id] = api; this.el.appendChild(el); return api;
  };
  Stage.prototype.stepper = function (o) {
    o = o || {}; var st = this, box = h('div', 'sk-widget sk-stepper');
    box.style.setProperty('--x', o.x || 0); box.style.setProperty('--y', o.y || 0);
    var min = o.min != null ? o.min : 0, max = o.max != null ? o.max : 20, step = o.step || 1;
    var minus = h('button', '', '−'), plus = h('button', '', '+'), out = h('output'); minus.type = plus.type = 'button';
    minus.setAttribute('aria-label', 'Less'); plus.setAttribute('aria-label', 'More'); minus.setAttribute('data-sk-part', 'minus'); plus.setAttribute('data-sk-part', 'plus');
    var api = { id: o.id || this._auto('stepper'), el: box, value: o.value != null ? o.value : min, min: min, max: max, step: step,
      set: function (v, silent) { v = clamp(Math.round(v / step) * step, min, max); if (v === api.value) return api; api.value = v; show(); if (!silent) st.changed(); return api; } };
    function show() { out.textContent = typeof o.format === 'function' ? o.format(api.value) : String(api.value) + (o.unit ? ' ' + o.unit : ''); }
    minus.addEventListener('click', function () { if (!st.locked) api.set(api.value - step); }); plus.addEventListener('click', function () { if (!st.locked) api.set(api.value + step); });
    if (o.label) box.appendChild(h('small', '', plain(o.label)));
    box.appendChild(minus); box.appendChild(out); box.appendChild(plus); show();
    this.handle(api.id, box, 'stepper', api); this.widgets[api.id] = api; this.el.appendChild(box); return api;
  };
  Stage.prototype.choice = function (o) {
    o = o || {}; var st = this, box = h('div', 'sk-widget sk-choice' + (o.layout === 'col' ? ' col' : ''));
    box.style.setProperty('--x', o.x || 50); box.style.setProperty('--y', o.y || 0); box.style.setProperty('--w', o.w || 80);
    box.setAttribute('role', 'group'); if (o.label) box.setAttribute('aria-label', plain(o.label));
    var api = { id: o.id || this._auto('choice'), el: box, value: o.multi ? [] : null, options: (o.options || []).map(function (opt) { return typeof opt === 'object' ? opt : { id: String(opt), text: String(opt) }; }),
      set: function (id, silent) {
        if (o.multi) { var at = api.value.indexOf(id); if (at >= 0) api.value.splice(at, 1); else api.value.push(id); } else api.value = id;
        Array.prototype.forEach.call(box.children, function (chip) { var on = o.multi ? api.value.indexOf(chip.getAttribute('data-sk-option')) >= 0 : chip.getAttribute('data-sk-option') === api.value; chip.setAttribute('aria-pressed', on ? 'true' : 'false'); });
        if (!silent) { try { if (typeof o.onPick === 'function') o.onPick(id, st.game.sk, api); } catch (error) { st.game.fail(error); return api; } st.changed(); }
        return api;
      } };
    api.options.forEach(function (opt) {
      var chip = h('button', 'sk-chip'); chip.type = 'button'; chip.innerHTML = rich((opt.emoji ? opt.emoji + ' ' : '') + (opt.text != null ? opt.text : ''));
      chip.setAttribute('data-sk-option', String(opt.id)); chip.setAttribute('aria-pressed', 'false');
      chip.addEventListener('click', function () { if (!st.locked) api.set(String(opt.id)); });
      box.appendChild(chip);
    });
    this.handle(api.id, box, 'choice', api); this.widgets[api.id] = api; this.el.appendChild(box); return api;
  };
  Stage.prototype.keypad = function (o) {
    o = o || {}; var st = this, box = h('div', 'sk-widget sk-keypad');
    box.style.setProperty('--x', o.x || 50); box.style.setProperty('--y', o.y || 0);
    var out = h('output'); box.appendChild(out);
    var extra = o.keys === 'fraction' ? '/' : o.keys === 'decimal' ? '.' : null, sign = !!o.sign, maxLength = o.maxLength || ((extra ? 7 : 5) + (sign ? 1 : 0));
    var api = { id: o.id || this._auto('keypad'), el: box, value: '',
      get number() { return parseNumber(api.value); },
      set: function (text, silent) { api.value = String(text).slice(0, maxLength); out.textContent = api.value ? (o.prefix || '') + api.value.replace('-', '\u2212') + (o.suffix || '') : ''; if (!silent) st.changed(); return api; } };
    out.setAttribute('data-empty', (o.prefix || '') + '?' + (o.suffix || ''));
    // `sign: true` adds a plus/minus key, so answers below zero can be keyed in
    var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', extra || (sign ? '-' : ''), '0', '⌫']; if (sign && extra) keys.push('-');
    keys.forEach(function (key) {
      var b = h('button', 'sk-key' + (key === '⌫' || key === extra || key === '-' ? ' alt' : ''), key === '-' ? '±' : key); b.type = 'button';
      if (!key) { b.style.visibility = 'hidden'; b.disabled = true; }
      b.setAttribute('data-sk-key', key === '⌫' ? 'back' : key); if (key === '⌫') b.setAttribute('aria-label', 'Erase'); if (key === '-') b.setAttribute('aria-label', 'Plus or minus');
      b.addEventListener('click', function () { if (st.locked) return; if (key === '⌫') api.set(api.value.slice(0, -1)); else if (key === '-') api.set(api.value.charAt(0) === '-' ? api.value.slice(1) : '-' + api.value); else if (api.value.length < maxLength) api.set(api.value + key); });
      box.appendChild(b);
    });
    if (o.label) box.setAttribute('aria-label', plain(o.label));
    this.handle(api.id, box, 'keypad', api); this.widgets[api.id] = api; this.el.appendChild(box); return api;
  };
  function parseNumber(text) {
    text = String(text == null ? '' : text).trim(); if (!text) return NaN;
    var parts = text.split('/'); if (parts.length === 2) { var d = Number(parts[1]); return d ? Number(parts[0]) / d : NaN; }
    return parts.length === 1 ? Number(text) : NaN;
  }
  Stage.prototype.grid = function (o) {
    o = o || {}; var st = this, cols = o.cols || 5, rows = o.rows || 4, box = h('div', 'sk-widget sk-grid');
    box.style.setProperty('--x', o.x || 50); box.style.setProperty('--y', o.y || 35); box.style.setProperty('--cell', o.cell || 7);
    box.style.gridTemplateColumns = 'repeat(' + cols + ', auto)'; if (o.color) box.style.setProperty('--c', color(o.color));
    var cells = [], on = {}, api = { id: o.id || this._auto('grid'), el: box, cols: cols, rows: rows,
      get count() { return Object.keys(on).length; },
      isOn: function (c, r) { return !!on[c + ',' + r]; },
      cells: function () { return Object.keys(on).map(function (key) { return key.split(',').map(Number); }); },
      set: function (list, silent) { on = {}; (list || []).forEach(function (cell) { on[cell[0] + ',' + cell[1]] = true; }); paintAll(); if (!silent) st.changed(); return api; },
      clear: function (silent) { return api.set([], silent); },
      // {cols, rows, c, r} when the painted cells form one solid rectangle, else null
      rect: function () {
        var list = api.cells(); if (!list.length) return null;
        var cs = list.map(function (p) { return p[0]; }), rs = list.map(function (p) { return p[1]; });
        var c0 = Math.min.apply(null, cs), c1 = Math.max.apply(null, cs), r0 = Math.min.apply(null, rs), r1 = Math.max.apply(null, rs);
        return (c1 - c0 + 1) * (r1 - r0 + 1) === list.length ? { cols: c1 - c0 + 1, rows: r1 - r0 + 1, c: c0, r: r0 } : null;
      },
      rowCount: function (r) { var n = 0; for (var c = 0; c < cols; c++) if (on[c + ',' + r]) n += 1; return n; },
      colCount: function (c) { var n = 0; for (var r = 0; r < rows; r++) if (on[c + ',' + r]) n += 1; return n; } };
    var fixed = {}; (o.locked || []).forEach(function (cell) { fixed[cell[0] + ',' + cell[1]] = true; });
    function paint(cell) { var key = cell.getAttribute('data-sk-cell'), lit = !!on[key]; cell.classList.toggle('on', lit); cell.textContent = lit && o.emoji ? o.emoji : ''; cell.setAttribute('aria-pressed', lit ? 'true' : 'false'); }
    function paintAll() { cells.forEach(paint); }
    function apply(cell, value) { var key = cell.getAttribute('data-sk-cell'); if (fixed[key] || !!on[key] === value) return false; if (value) on[key] = true; else delete on[key]; paint(cell); return true; }
    var painting = null;
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var cell = h('button', 'sk-cell'); cell.type = 'button'; cell.setAttribute('data-sk-cell', c + ',' + r); cell.setAttribute('aria-label', 'Row ' + (r + 1) + ', column ' + (c + 1));
      if (fixed[c + ',' + r]) cell.classList.add('locked');
      cells.push(cell); box.appendChild(cell);
    }
    (o.filled || []).forEach(function (cell) { on[cell[0] + ',' + cell[1]] = true; });
    paintAll();
    box.addEventListener('pointerdown', function (e) {
      var cell = e.target.closest ? e.target.closest('.sk-cell') : null; if (!cell || st.locked || o.paint === false) return;
      e.preventDefault(); painting = { value: !on[cell.getAttribute('data-sk-cell')], changed: false };
      if (apply(cell, painting.value)) painting.changed = true;
    });
    box.addEventListener('pointermove', function (e) {
      if (!painting) return; var target = document.elementFromPoint(e.clientX, e.clientY), cell = target && target.closest ? target.closest('.sk-cell') : null;
      if (cell && box.contains(cell) && apply(cell, painting.value)) painting.changed = true;
    });
    var stop = function () { if (!painting) return; var changed = painting.changed; painting = null; if (changed) st.changed(); };
    window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop);
    this.timers.push(function () { window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); });
    box.addEventListener('keydown', function (e) { var cell = e.target.closest ? e.target.closest('.sk-cell') : null; if (!cell || st.locked || o.paint === false) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (apply(cell, !on[cell.getAttribute('data-sk-cell')])) st.changed(); } });
    this.handle(api.id, box, 'grid', api); this.widgets[api.id] = api; this.el.appendChild(box); return api;
  };
  // A number line. Markers snap to its steps.
  Stage.prototype.track = function (o) {
    o = o || {}; var el = h('div', 'sk-track'); var min = o.min != null ? o.min : 0, max = o.max != null ? o.max : 10, step = o.step || 1;
    var api = { id: o.id || this._auto('track'), el: el, x: o.x != null ? o.x : 10, y: o.y != null ? o.y : 40, w: o.w || 80, min: min, max: max, stepSize: step,
      at: function (value) { return api.x + ((value - min) / (max - min)) * api.w; },
      nearest: function (x) { var raw = min + ((x - api.x) / api.w) * (max - min); var snapped = Math.round((raw - min) / step) * step + min; return Number(clamp(snapped, min, max).toFixed(6)); },
      step: function (value, direction) { return Number(clamp(value + direction * step, min, max).toFixed(6)); } };
    el.style.setProperty('--x', api.x); el.style.setProperty('--y', api.y); el.style.setProperty('--w', api.w);
    var labelEvery = o.labelEvery || 1, count = Math.round((max - min) / step);
    for (var i = 0; i <= count; i++) {
      var value = Number((min + i * step).toFixed(6)), tick = h('span', 'sk-tick' + (i % labelEvery ? ' minor' : ''));
      tick.style.left = ((i / count) * 100) + '%';
      var text = typeof o.format === 'function' ? o.format(value, i) : o.labels === 'none' ? '' : (o.labels === 'ends' && i !== 0 && i !== count) ? '' : (i % labelEvery ? '' : String(value));
      if (text !== '' && text != null) { var span = h('span'); span.innerHTML = rich(text); tick.appendChild(span); }
      el.appendChild(tick);
    }
    this.el.appendChild(el); this.tracks[api.id] = api; el.setAttribute('data-sk-id', api.id); return api;
  };
  Stage.prototype.marker = function (o) {
    o = o || {}; var track = typeof o.track === 'string' ? this.tracks[o.track] : o.track;
    var value = o.value != null ? o.value : track.min, dy = o.dy != null ? o.dy : -6;
    var sp = this.sprite({ id: o.id, emoji: o.emoji || '📍', text: o.text, size: o.size || 9, x: track.at(value), y: track.y + dy, drag: o.drag === false ? false : true, label: o.label || 'Marker', kind: o.kind, z: 20 });
    sp.track = track; sp.trackDy = dy; sp.value = value;
    if (this.handles[sp.id]) this.handles[sp.id].kind = 'marker';
    sp.setValue = function (v) { sp.value = track.nearest(track.at(v)); sp.moveTo(track.at(sp.value), track.y + dy); return sp; };
    return sp;
  };

  // --------------------------------------------------------------- the game
  function Game(def) {
    this.def = def || {}; this.rounds = Array.isArray(this.def.rounds) ? this.def.rounds : [];
    this.index = -1; this.stage = null; this.records = []; this.log = []; this.screen = 'intro'; this.failed = null;
    this.startedAt = Date.now(); this.random = rng(INIT.seed != null ? INIT.seed : hash(String(this.def.title || 'game')));
    var game = this;
    this.sk = {
      rand: function () { return game.random(); },
      int: function (a, b) { return a + Math.floor(game.random() * (b - a + 1)); },
      pick: function (list) { return list[Math.floor(game.random() * list.length)]; },
      shuffle: function (list) { var a = list.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(game.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; },
      after: function (ms, fn) { return game.stage ? game.stage.after(ms, fn) : null; },
      every: function (ms, fn) { return game.stage ? game.stage.every(ms, fn) : null; },
      say: function (text, tone) { game.feedback(text, tone || 'tip'); },
      confetti: function () { game.confetti(); },
      lesson: function (demo, opts) { return game.lesson(demo, opts); },
      frac: function (n, d) { return '{' + n + '/' + d + '}'; },
      gcd: gcd, parse: parseNumber, color: color,
      get round() { return { index: game.index, phase: game.round ? game.round.phase : null, attempts: game.record ? game.record.attempts : 0 }; },
      get stage() { return game.stage; }
    };
    this.build();
    post('ready', { manifest: this.manifest() });
    this.showIntro();
  }
  Game.prototype.manifest = function () {
    var def = this.def;
    return { kit: KIT, title: String(def.title || ''), premise: String(def.premise || ''), outro: String(def.outro || ''),
      rounds: this.rounds.map(function (r) {
        return { id: String(r.id || ''), phase: r.phase, say: String(r.say || ''), action: String(r.action || 'Check'), win: String(r.win || ''), autoCheck: !!r.autoCheck,
          hints: (r.hints || []).map(String), hasSetup: typeof r.setup === 'function', hasCheck: typeof r.check === 'function', hasSolution: typeof r.solution === 'function' || Array.isArray(r.solution),
          mistakes: (r.mistakes || []).map(function (m) { return { tag: String(m.tag || ''), say: String(m.say || ''), hasWhen: typeof m.when === 'function', hasSteps: typeof m.steps === 'function' || Array.isArray(m.steps) }; }) };
      }) };
  };
  Game.prototype.build = function () {
    var game = this; root.textContent = '';
    this.live = h('div', 'sk-sr'); this.live.setAttribute('aria-live', 'polite'); root.appendChild(this.live);
    this.intro = h('div', 'sk-card'); root.appendChild(this.intro);
    this.play = h('div'); this.play.hidden = true; root.appendChild(this.play);
    var top = h('div', 'sk-top'); this.phase = h('span', 'sk-phase'); this.dots = h('div', 'sk-dots'); top.appendChild(this.phase); top.appendChild(this.dots); this.play.appendChild(top);
    this.rounds.forEach(function () { game.dots.appendChild(h('span', 'sk-dot')); });
    var say = h('div', 'sk-say'); var guide = h('div', 'sk-guide'); guide.setAttribute('aria-hidden', 'true'); this.mission = h('div', 'sk-mission'); say.appendChild(guide); say.appendChild(this.mission); this.play.appendChild(say);
    this.wrap = h('div', 'sk-stage-wrap'); this.play.appendChild(this.wrap);
    var bar = h('div', 'sk-bar');
    this.checkButton = h('button', 'sk-check', 'Check'); this.checkButton.type = 'button'; this.checkButton.setAttribute('data-sk-id', 'sk-check');
    this.hintButton = h('button', 'sk-hint', '💡 Hint'); this.hintButton.type = 'button'; this.hintButton.hidden = true; this.hintButton.setAttribute('data-sk-id', 'sk-hint');
    this.back = h('div', 'sk-back'); this.back.setAttribute('data-sk-id', 'sk-feedback');
    bar.appendChild(this.checkButton); bar.appendChild(this.hintButton); bar.appendChild(this.back); this.play.appendChild(bar);
    this.checkButton.addEventListener('click', function () { game.pressMain(); });
    this.hintButton.addEventListener('click', function () { game.hint(); });
    this.final = h('div', 'sk-card'); this.final.hidden = true; root.appendChild(this.final);
    if (window.ResizeObserver) { var ro = new ResizeObserver(function () { post('resize', { height: Math.ceil(root.getBoundingClientRect().height) + 8 }); }); ro.observe(root); }
  };
  Game.prototype.event = function (kind, data) { var entry = { kind: kind, at: Date.now() - this.startedAt }; for (var key in data || {}) entry[key] = data[key]; this.log.push(entry); if (this.log.length > 400) this.log.shift(); post('event', { event: entry }); };
  Game.prototype.feedback = function (text, tone) { this.back.className = 'sk-back' + (tone ? ' ' + tone : ''); this.back.innerHTML = rich(text || ''); this.live.textContent = plain(text || ''); };
  Game.prototype.showIntro = function () {
    var game = this, def = this.def; this.screen = 'intro'; this.intro.textContent = '';
    var art = h('div', 'sk-art', def.emoji || '🎮'); var title = h('h1'); title.innerHTML = rich(def.title || 'Game'); var p = h('p'); p.innerHTML = rich(def.premise || '');
    var go = h('button', 'sk-check next', 'Play'); go.type = 'button'; go.setAttribute('data-sk-id', 'sk-start');
    go.addEventListener('click', function () { game.start(); });
    this.intro.appendChild(art); this.intro.appendChild(title); if (def.premise) this.intro.appendChild(p); this.intro.appendChild(go);
  };
  Game.prototype.start = function () { if (this.failed || this.screen !== 'intro') return; this.intro.hidden = true; this.play.hidden = false; this.event('start', {}); this.goto(0); };
  Game.prototype.goto = function (index) {
    if (this.failed) return;
    var round = this.rounds[index]; if (!round) return this.finish();
    this.intro.hidden = true; this.final.hidden = true; this.play.hidden = false; this.screen = 'round';
    if (this.stage) this.stage.destroy();
    this.teaching = null; this.showMe = null; this.hintButton.textContent = '💡 Hint';
    this.index = index; this.round = round;
    this.record = { id: String(round.id || index), phase: round.phase, attempts: 0, hints: 0, solved: false, firstTry: null, mistakes: [] };
    this.records[index] = this.record;
    var solo = round.phase === 'solo';
    this.phase.textContent = solo ? 'Your turn' : "Let's explore"; this.phase.className = 'sk-phase' + (solo ? ' solo' : '');
    Array.prototype.forEach.call(this.dots.children, function (dot, i) { dot.className = 'sk-dot' + (i < index ? ' done' : i === index ? ' now' : ''); });
    this.mission.innerHTML = rich(round.say || '');
    this.feedback('', '');
    this.checkButton.textContent = round.action || 'Check'; this.checkButton.className = 'sk-check'; this.checkButton.hidden = !!round.autoCheck; this.checkButton.disabled = true;
    this.hintButton.hidden = true; this.hintIndex = 0;
    var stage = this.stage = new Stage(this);
    stage.size(round.height || this.def.height || 70); stage.scene(round.scene || this.def.scene || '');
    this.wrap.textContent = ''; this.wrap.appendChild(stage.el);
    try { if (typeof round.setup === 'function') round.setup(stage, this.sk); } catch (error) { return this.fail(error); }
    stage.dirty = false;
    fit();
    var game = this;
    if (!solo && (round.hints || []).length) { var idle = setTimeout(function () { if (game.record && !game.record.solved && game.round === round) game.hintButton.hidden = false; }, 25000); stage.timers.push(function () { clearTimeout(idle); }); }
    this.event('round', { index: index, id: this.record.id, phase: round.phase });
  };
  Game.prototype.onChange = function () {
    if (this.screen !== 'round' || this.record.solved || this.teaching) return;
    // a round may say when there is something worth checking; until then the button waits
    var isReady = true; if (typeof this.round.ready === 'function') { try { isReady = !!this.round.ready(this.stage, this.sk); } catch (error) { return this.fail(error); } }
    this.checkButton.disabled = !isReady;
    if (this.round.autoCheck && this.round.phase !== 'solo') { var ok = false; try { var res = this.round.check(this.stage, this.sk); ok = res === true || !!(res && res.ok === true); } catch (error) { return this.fail(error); } if (ok) this.win(); }
  };
  Game.prototype.pressMain = function () {
    if (this.failed || this.screen !== 'round') return;
    if (this.teaching) { if (this.teaching.done) this.teaching.end(); return; }
    if (this.record.solved || this.record.gaveUp) return this.goto(this.index + 1);
    this.check();
  };
  Game.prototype.check = function () {
    var round = this.round, record = this.record, stage = this.stage, res, ok;
    try { res = round.check(stage, this.sk); } catch (error) { return this.fail(error); }
    ok = res === true || !!(res && res.ok === true);
    record.attempts += 1;
    if (record.firstTry === null) record.firstTry = ok;
    if (ok) { this.event('check', { index: this.index, ok: true, attempt: record.attempts }); return this.win(); }
    var tag = res && typeof res === 'object' && res.mistake ? String(res.mistake) : null, say = null;
    (round.mistakes || []).some(function (m) { try { if (typeof m.when === 'function' && m.when(stage, this.sk)) { tag = tag || String(m.tag || ''); say = m.say || null; return true; } } catch (_) { /* a detector must never break play */ } return false; }, this);
    if (tag && record.mistakes.indexOf(tag) < 0) record.mistakes.push(tag);
    this.event('check', { index: this.index, ok: false, attempt: record.attempts, mistake: tag });
    restart(this.checkButton, 'sk-shake');
    if (round.phase === 'solo') {
      this.feedback(record.attempts >= 3 ? 'Good trying. You can keep going or finish here.' : 'Not yet. Take another look and try again.', 'try');
      if (record.attempts >= 3) { record.gaveUp = true; this.checkButton.textContent = 'Finish'; this.checkButton.className = 'sk-check next'; }
    } else {
      this.feedback(say || 'Not yet. Look again and try something different.', 'try');
      if ((round.hints || []).length) this.hintButton.hidden = false;
    }
    // the world's turn to react to a check that did not win
    if (typeof round.onMiss === 'function') { try { round.onMiss(stage, this.sk, { attempts: record.attempts, mistake: tag }); } catch (error) { this.fail(error); } }
  };
  Game.prototype.win = function () {
    var record = this.record, round = this.round, last = this.index === this.rounds.length - 1;
    record.solved = true; record.gaveUp = false; this.stage.lock();
    this.feedback(round.win || 'You got it!', 'good');
    this.hintButton.hidden = true;
    this.checkButton.hidden = false; this.checkButton.disabled = false; this.checkButton.textContent = last ? 'Finish' : 'Next'; this.checkButton.className = 'sk-check next';
    this.stage.burst(50, this.stage.H / 2, ['⭐', '✨', '🎉']);
    this.event('solved', { index: this.index, attempts: record.attempts, hints: record.hints });
    if (typeof round.onWin === 'function') { try { round.onWin(this.stage, this.sk); } catch (error) { this.fail(error); } }
  };
  Game.prototype.hint = function () {
    if (this.teaching) { this.teaching.end(); return; }
    if (this.showMe) { this.showMe(); return; }
    var hints = this.round.hints || []; if (!hints.length || this.round.phase === 'solo') return;
    var text = hints[Math.min(this.hintIndex, hints.length - 1)]; this.hintIndex += 1; this.record.hints += 1;
    this.feedback(text, 'tip'); this.event('hint', { index: this.index, n: this.record.hints });
  };
  // A small lesson in the middle of a round: the round steps aside, a second round (`demo`) is set up on a fresh stage for the game to play
  // by itself, and then the child's own round comes back, ready to try again. Attempts and results stay exactly as they were.
  // Returns { stage, finish(label), end() }, or null when it is not a good moment. The shells use it (look.js, "Let's do one together").
  Game.prototype.lesson = function (demo, opts) {
    var game = this, home = this.round, record = this.record, stage, T; opts = opts || {};
    if (this.failed || this.screen !== 'round' || this.teaching || record.solved || record.gaveUp) return null;
    var fresh = function (round) { if (game.stage) game.stage.destroy(); game.round = round; stage = game.stage = new Stage(game); stage.size(round.height || game.def.height || 70); stage.scene(round.scene || game.def.scene || ''); game.wrap.textContent = ''; game.wrap.appendChild(stage.el); round.setup(stage, game.sk); stage.dirty = false; fit(); return stage; };
    T = this.teaching = { done: false, stage: null,
      finish: function (label) { T.done = true; game.checkButton.textContent = label || 'Now you try!'; game.checkButton.className = 'sk-check next'; game.checkButton.disabled = false; game.hintButton.hidden = true; },
      end: function () { if (game.teaching !== T) return; game.teaching = null; game.record = record; try { fresh(home); } catch (error) { game.fail(error); return; } game.checkButton.textContent = home.action || 'Check'; game.checkButton.className = 'sk-check'; game.checkButton.disabled = true; game.hintButton.textContent = opts.hintLabel || '💡 Hint'; game.hintButton.hidden = !opts.keepHint; game.feedback(opts.back || 'Your turn!', 'tip'); game.event('lesson_end', { index: game.index }); if (opts.onEnd) opts.onEnd(); } };
    this.record = { id: 'lesson', phase: 'guided', attempts: 1, hints: 0, solved: false, firstTry: null, mistakes: [] };
    record.lessons = (record.lessons || 0) + 1; this.event('lesson', { index: this.index, n: record.lessons });
    try { T.stage = fresh(demo); } catch (error) { this.teaching = null; this.record = record; this.fail(error); return null; }
    this.checkButton.textContent = demo.action || 'Check'; this.checkButton.className = 'sk-check'; this.checkButton.disabled = true; this.hintButton.textContent = 'Skip'; this.hintButton.hidden = false; this.feedback('', '');
    return T;
  };
  Game.prototype.result = function () {
    var solo = null; this.records.forEach(function (r) { if (r && r.phase === 'solo') solo = r; });
    var tags = function (list) { return list.slice(0, 6).map(function (tag) { return String(tag).slice(0, 60); }); };
    return { rounds: this.records.filter(Boolean).slice(0, 8).map(function (r) { return { id: String(r.id).slice(0, 40), phase: r.phase === 'solo' ? 'solo' : 'guided', attempts: Math.min(r.attempts, 500), hints: Math.min(r.hints, 500), solved: !!r.solved, firstTry: r.firstTry, mistakes: tags(r.mistakes) }; }),
      solo: solo ? { solved: !!solo.solved, firstTry: solo.firstTry === true, attempts: Math.min(solo.attempts, 500), mistakes: tags(solo.mistakes) } : null,
      ms: Date.now() - this.startedAt };
  };
  Game.prototype.finish = function () {
    var game = this, def = this.def; this.screen = 'final';
    if (this.stage) { this.stage.destroy(); this.stage = null; }
    this.play.hidden = true; this.final.hidden = false; this.final.textContent = '';
    var art = h('div', 'sk-art', def.finaleEmoji || '🎉'); var title = h('h1', '', 'You did it!'); var p = h('p'); p.innerHTML = rich(def.outro || 'You finished ' + (def.title || 'the game') + '.');
    var done = h('button', 'sk-check', 'All done'); done.type = 'button'; done.setAttribute('data-sk-id', 'sk-done');
    done.addEventListener('click', function () { post('done', {}); });
    this.final.appendChild(art); this.final.appendChild(title); this.final.appendChild(p); this.final.appendChild(done);
    this.confetti();
    post('finish', { result: this.result() });
    this.event('finish', {});
  };
  Game.prototype.confetti = function () {
    if (reduced) return; var colors = ['#b7ce63', '#f79256', '#aa6da3', '#6ec3f4', '#ffd45c', '#ff7f6b'];
    for (var i = 0; i < 36; i++) {
      var bit = h('div'); bit.style.cssText = 'position:fixed;top:-12px;width:10px;height:14px;border-radius:3px;pointer-events:none;z-index:999;left:' + ((i * 37) % 100) + '%;background:' + colors[i % colors.length];
      document.body.appendChild(bit);
      var anim = bit.animate([{ transform: 'translateY(0) rotate(0deg)', opacity: 1 }, { transform: 'translateY(' + (360 + (i % 5) * 60) + 'px) rotate(' + (300 + i * 20) + 'deg)', opacity: 0 }], { duration: 1500 + (i % 6) * 160, delay: (i % 9) * 40, easing: 'cubic-bezier(.2,.6,.4,1)' });
      anim.onfinish = (function (node) { return function () { if (node.parentNode) node.parentNode.removeChild(node); }; })(bit);
    }
  };
  Game.prototype.fail = function (error) {
    if (this.failed) return; this.failed = String(error && error.message ? error.message : error).slice(0, 300);
    if (this.stage) this.stage.lock();
    root.textContent = '';
    var card = h('div', 'sk-card'); card.appendChild(h('div', 'sk-art', '🧩')); card.appendChild(h('h1', '', 'This game needs a little fix.')); card.appendChild(h('p', '', 'Let’s head back and try something else.'));
    root.appendChild(card);
    post('error', { message: this.failed });
  };

  // ------------------------------------------------ hooks for the robot player
  function centerOf(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function lowLevel(game, step) {
    var st = game.stage, out = [];
    if (!step || typeof step !== 'object') throw new Error('step must be an object');
    if (step.wait != null) return [{ type: 'wait', ms: Math.min(Number(step.wait) || 0, 1500) }];
    if (!st) throw new Error('no active round');
    if (step.drag != null) {
      var sp = st.sprites[step.drag]; if (!sp || !st.handles[step.drag]) throw new Error('no draggable "' + step.drag + '"');
      sp.front();
      var from = centerOf(sp.el), to;
      if (step.to != null) { var z = st.zones[step.to]; if (!z) throw new Error('no zone "' + step.to + '"'); var at = step.at || ((z.layout === 'row' || z.layout === 'flow') ? [0.94, 0.5] : [0.5, 0.5]); to = st.toClient(z.x + z.w * at[0], z.y + z.h * at[1]); }
      else if (step.toXY) to = st.toClient(step.toXY[0], step.toXY[1]);
      else if (step.home) { var hz = sp.homeZone && st.zones[sp.homeZone]; to = hz ? st.toClient(hz.x + hz.w / 2, hz.y + hz.h / 2) : st.toClient(sp.homeX, sp.homeY); }
      else throw new Error('drag needs "to", "toXY" or "home"');
      return [{ type: 'drag', from: from, to: to }];
    }
    if (step.slide != null) { var m = st.sprites[step.slide]; if (!m || !m.track) throw new Error('no marker "' + step.slide + '"'); var c = centerOf(m.el); return [{ type: 'drag', from: c, to: { x: st.toClient(m.track.at(Number(step.value)), 0).x, y: c.y } }]; }
    if (step.tap != null) { var hd = st.handles[step.tap] || null, el = hd ? hd.el : root.querySelector('[data-sk-id="' + String(step.tap).replace(/"/g, '') + '"]'); if (!el) throw new Error('nothing to tap called "' + step.tap + '"'); var times = Math.max(1, Math.min(20, step.times || 1)); for (var i = 0; i < times; i++) out.push({ type: 'click', at: centerOf(el), id: String(step.tap) }); return out; }
    if (step.choose != null) { var ch = st.widgets[step.choose]; if (!ch) throw new Error('no choice "' + step.choose + '"'); var chip = ch.el.querySelector('[data-sk-option="' + String(step.option).replace(/"/g, '') + '"]'); if (!chip) throw new Error('choice "' + step.choose + '" has no option "' + step.option + '"'); return [{ type: 'click', at: centerOf(chip) }]; }
    if (step.set != null) { var sv = st.widgets[step.set]; if (!sv || sv.step == null) throw new Error('no stepper "' + step.set + '"'); var diff = Math.round((Number(step.value) - sv.value) / sv.step), part = sv.el.querySelector('[data-sk-part="' + (diff > 0 ? 'plus' : 'minus') + '"]'); for (var k = 0; k < Math.min(60, Math.abs(diff)); k++) out.push({ type: 'click', at: centerOf(part) }); return out; }
    if (step.type != null) { var kp = st.widgets[step.type]; if (!kp) throw new Error('no keypad "' + step.type + '"'); var back = kp.el.querySelector('[data-sk-key="back"]'); for (var b = 0; b < kp.value.length; b++) out.push({ type: 'click', at: centerOf(back) }); String(step.text).split('').forEach(function (key) { var keyEl = kp.el.querySelector('[data-sk-key="' + key.replace(/"/g, '') + '"]'); if (!keyEl || keyEl.disabled) throw new Error('keypad "' + step.type + '" has no key "' + key + '"'); out.push({ type: 'click', at: centerOf(keyEl) }); }); return out; }
    if (step.paint != null || step.erase != null) { var gid = step.paint != null ? step.paint : step.erase, g = st.widgets[gid]; if (!g || !g.isOn) throw new Error('no grid "' + gid + '"'); (step.cells || []).forEach(function (cell) { var want = step.paint != null; if (g.isOn(cell[0], cell[1]) === want) return; var cellEl = g.el.querySelector('[data-sk-cell="' + cell[0] + ',' + cell[1] + '"]'); if (!cellEl) throw new Error('grid "' + gid + '" has no cell ' + cell); out.push({ type: 'click', at: centerOf(cellEl) }); }); return out; }
    throw new Error('unknown step ' + JSON.stringify(step).slice(0, 80));
  }
  function randomStep(game, r) {
    var st = game.stage; if (!st) return null; var list = [];
    for (var id in st.handles) { var hd = st.handles[id]; if (hd.kind !== 'zone' && hd.el.isConnected && !(hd.ref && hd.ref.locked)) list.push(hd); }
    if (!list.length) return null;
    var hd2 = list[Math.floor(r() * list.length)], zones = Object.keys(st.zones);
    if (hd2.kind === 'drag') return (zones.length && r() > 0.15) ? { drag: hd2.id, to: zones[Math.floor(r() * zones.length)] } : { drag: hd2.id, home: true };
    if (hd2.kind === 'marker') { var t = hd2.ref.track, n = Math.round((t.max - t.min) / t.stepSize); return { slide: hd2.id, value: t.min + Math.floor(r() * (n + 1)) * t.stepSize }; }
    if (hd2.kind === 'stepper') { var s = hd2.ref, steps = Math.round((s.max - s.min) / s.step); return { set: hd2.id, value: s.min + Math.floor(r() * (steps + 1)) * s.step }; }
    if (hd2.kind === 'keypad') return { type: hd2.id, text: String(Math.floor(r() * 100)) };
    if (hd2.kind === 'choice') { var opts = hd2.ref.options; return opts.length ? { choose: hd2.id, option: String(opts[Math.floor(r() * opts.length)].id) } : null; }
    if (hd2.kind === 'grid') { var g = hd2.ref, cells = [], count = 1 + Math.floor(r() * 6); for (var i = 0; i < count; i++) cells.push([Math.floor(r() * g.cols), Math.floor(r() * g.rows)]); return r() > 0.25 ? { paint: hd2.id, cells: cells } : { erase: hd2.id, cells: cells }; }
    return { tap: hd2.id };
  }
  var current = null;
  // The host page may say how much height it has. The kit then narrows itself so a whole round fits
  // on screen at once, which matters on short laptop screens where dragging and scrolling do not mix.
  var fitHeight = 0;
  function fit() {
    if (!fitHeight || !current || !current.stage) { if (fitHeight || !root.hasAttribute('data-own-width')) root.style.maxWidth = ''; return; }   // without a host that sets the height, a shell may have picked its own width
    for (var pass = 0; pass < 2; pass++) {
      var chrome = root.getBoundingClientRect().height - current.stage.el.getBoundingClientRect().height;
      root.style.maxWidth = Math.max(300, Math.min(760, Math.floor((fitHeight - chrome - 8) * 100 / current.stage.H))) + 'px';
    }
  }
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (event.source !== HOST || HOST === window || !data || data.sidekick !== KIT || data.type !== 'fit') return;
    var height = Number(data.height);
    if (isFinite(height)) { fitHeight = Math.max(0, Math.min(4000, height)); fit(); }
  });
  window.__SK = {
    kit: KIT,
    manifest: function () { window.__SK.driven = true; return current ? current.manifest() : null; },   // only a robot asks: no opening example for it
    state: function () { var g = current; if (!g) return null; return { screen: g.screen, index: g.index, failed: g.failed, solved: !!(g.record && g.record.solved), attempts: g.record ? g.record.attempts : 0, dirty: !!(g.stage && g.stage.dirty), checkHidden: g.checkButton.hidden, checkDisabled: g.checkButton.disabled, feedback: g.back.textContent, hintHidden: g.hintButton.hidden, log: g.log.slice(-60), result: g.result() }; },
    goto: function (index) { current.records = []; current.goto(index); },
    steps: function (kind, j) { var g = current, r = g.round, src = kind === 'solution' ? r.solution : ((r.mistakes || [])[j] || {}).steps; var out = typeof src === 'function' ? src(g.stage, g.sk) : src; if (!Array.isArray(out)) throw new Error(kind + ' steps must be an array'); return JSON.parse(JSON.stringify(out)); },
    peek: function () { var g = current; if (!g.round || !g.stage) return false; var res = g.round.check(g.stage, g.sk); return res === true || !!(res && res.ok === true); },
    mistakeMatches: function (j) { var g = current, m = (g.round.mistakes || [])[j]; return !!(m && typeof m.when === 'function' && m.when(g.stage, g.sk)); },
    plan: function (step) { return lowLevel(current, step); },
    game: function () { return current; },
    act: function (step) { return lowLevel(current, step); },
    randomStep: function (seed) { return randomStep(current, rng(seed)); },
    layout: function () {
      var g = current, st = g.stage, issues = [], view = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth > view + 1) issues.push('page is wider than the screen');
      if (st) { var sr = st.el.getBoundingClientRect(), unit = sr.width / 100; for (var id in st.handles) { var hd = st.handles[id]; if (hd.kind === 'zone' || !hd.el.isConnected) continue; var r = hd.el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue; var seen = Math.max(0, Math.min(r.right, sr.right) - Math.max(r.left, sr.left)) * Math.max(0, Math.min(r.bottom, sr.bottom) - Math.max(r.top, sr.top)) / (r.width * r.height); if (seen < 0.05) issues.push('"' + id + '" is off the stage'); else if (seen < 0.85) issues.push('"' + id + '" is cut off by the edge of the stage'); else if (Math.min(r.width, r.height) < Math.min(9 * unit - 0.5, 44)) issues.push('"' + id + '" is too small to tap (' + (Math.min(r.width, r.height) / unit).toFixed(1) + ' units; make it at least 9.5)'); } }
      if (st) {
        var boxes = []; for (var wid in st.handles) { var w = st.handles[wid]; if (!w.el.isConnected || ['stepper', 'keypad', 'choice', 'grid'].indexOf(w.kind) < 0 && !w.el.classList.contains('sk-btn')) continue; boxes.push({ id: wid, r: w.el.getBoundingClientRect() }); }
        for (var a = 0; a < boxes.length; a++) for (var b = a + 1; b < boxes.length; b++) {
          var ra = boxes[a].r, rb = boxes[b].r, ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
          if (ox > 6 && oy > 6) issues.push('"' + boxes[a].id + '" overlaps "' + boxes[b].id + '"');
        }
      }
      return issues;
    }
  };

  var topRandom = rng(INIT.seed != null ? INIT.seed : 12345);
  window.Sidekick = {
    version: KIT,
    // Seeded helpers for picking fresh numbers before the rounds are written down.
    rand: function () { return topRandom(); },
    int: function (a, b) { return a + Math.floor(topRandom() * (b - a + 1)); },
    pick: function (list) { return list[Math.floor(topRandom() * list.length)]; },
    shuffle: function (list) { var a = list.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(topRandom() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; },
    game: function (def) {
      if (current) throw new Error('Sidekick.game() may only be called once');
      current = new Game(def); return current.sk;
    }
  };
  window.addEventListener('error', function (event) { if (current) current.fail(event.error || event.message); else post('error', { message: String(event.message || 'script error').slice(0, 300) }); });
  window.addEventListener('unhandledrejection', function (event) { if (current) current.fail(event.reason || 'promise rejected'); });
  setInterval(function () { post('heartbeat', {}); }, 1000);
})();

/* Sidekick play patterns (kit-1).
   Ten ways to play, each one a complete, tested round: sort, row, fill, pick, build, dial, line, paint, plot, type.
   A game picks a pattern, a world and its own content, and this file turns that into the rounds the kit runs:
   the stage, the live reactions, the rule for winning, a worked solution and the known slips.
   Everything here is written against the public kit API only. See KIT.md, "Play patterns". */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : globalThis;
  var S = root.Sidekick; if (!S) return;

  // ------------------------------------------------------------------ helpers
  const isArr = Array.isArray;
  const seg = (typeof Intl !== 'undefined' && Intl.Segmenter) ? new Intl.Segmenter() : null;
  const glyphs = (t) => seg ? Array.from(seg.segment(String(t)), (x) => x.segment) : Array.from(String(t));
  const PICTO = /\p{Extended_Pictographic}/u;
  const isIcon = (t) => { const g = glyphs(t); return g.length === 1 && PICTO.test(g[0]); };
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rich = (t) => esc(t).replace(/\{\s*([^{}\/]+?)\s*\/\s*([^{}\/]+?)\s*\}/g, '<span class="sk-frac"><span>$1</span><span>$2</span></span>').replace(/\^\{([^{}]{1,12})\}/g, '<sup>$1</sup>').replace(/\^\(([^()<>]{1,14})\)/g, '<sup>$1</sup>').replace(/\^(−?-?(?:[0-9]{1,3}|[A-Za-z]))/g, '<sup>$1</sup>');
  const toks = (v) => v == null ? [] : isArr(v) ? v.map(String) : (String(v).indexOf('|') >= 0 ? String(v).split('|') : String(v).split(/\s+/)).map((s) => s.trim()).filter(Boolean);
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const range = (n) => Array.from({ length: n }, (_, i) => i);
  const nice = (x) => Number(Number(x).toFixed(6));
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const fail = (kind, text) => { throw new Error('play ' + kind + ': ' + text); };
  // estimated width of a string in em
  function em(t) { let w = 0; for (const g of glyphs(String(t).replace(/[{}^]/g, ''))) w += PICTO.test(g) ? 1.25 : /[MWmw@%]/.test(g) ? 0.86 : /[A-Z0-9]/.test(g) ? 0.64 : /[iljtf.,'!:;| ]/.test(g) ? 0.32 : 0.56; return w; }
  const estLines = (text, w, size) => Math.max(1, Math.ceil(em(text) * size * 1.1 / Math.max(10, w - 6)));
  // a stable shuffle for guided rounds (the same every play) and a fresh one for the last round
  function mix(list, key) {
    let a = 2166136261; for (const ch of String(key)) { a ^= ch.codePointAt(0); a = Math.imul(a, 16777619); } a >>>= 0;
    const r = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const out = list.slice(); for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = out[i]; out[i] = out[j]; out[j] = t; } return out;
  }
  const order = (list, o, solo) => o.keep ? list : solo ? S.shuffle(list) : mix(list, (o.say || '') + list.length);

  // small pictures for tiles: a token that starts with ~ is drawn, e.g. ~pie:1/4 ~bar:2/3 ~ngon:5 ~tri:r ~quad:trap ~ang:60 ~clock:7:30 ~arr:3x4 ~dots:7
  const isFig = (t) => String(t).charAt(0) === '~';
  const FC = { line: '#054a29', fill: '#ffd45c', shade: '#f79256', pale: '#ffffff' };
  const poly = (pts, fill, more) => '<polygon points="' + pts.map((q) => Number(q[0].toFixed(1)) + ',' + Number(q[1].toFixed(1))).join(' ') + '" fill="' + (fill || FC.fill) + '" stroke="' + FC.line + '" stroke-width="4" stroke-linejoin="round" ' + (more || '') + '/>';
  const TAU = 2 * Math.PI;
  const TRI = { e: [[50, 12], [92, 86], [8, 86]], r: [[14, 14], [14, 86], [88, 86]], s: [[10, 84], [94, 84], [66, 22]], i: [[50, 8], [78, 90], [22, 90]], o: [[6, 84], [70, 84], [96, 40]], t: [[50, 30], [62, 70], [38, 70]] };
  const QUAD = { sq: [[16, 16], [84, 16], [84, 84], [16, 84]], rect: [[8, 28], [92, 28], [92, 72], [8, 72]], tall: [[30, 6], [70, 6], [70, 94], [30, 94]], rhomb: [[50, 22], [96, 50], [50, 78], [4, 50]], trap: [[30, 26], [70, 26], [94, 76], [6, 76]], para: [[28, 26], [94, 26], [72, 76], [6, 76]], kite: [[50, 6], [80, 36], [50, 94], [20, 36]], odd: [[12, 20], [80, 12], [92, 70], [30, 88]] };
  function mini(token) {
    const parts = String(token).slice(1).split(':'), name = parts[0], a = parts.slice(1); let out = '';
    const frac = (a[0] || '0/1').split('/').map(Number), n = frac[0], d = frac[1] || 1;
    if (name === 'pie') { if (d === 1) out += '<circle cx="50" cy="50" r="42" fill="' + (n ? FC.shade : FC.pale) + '" stroke="' + FC.line + '" stroke-width="4"/>'; else for (let i = 0; i < d; i++) { const a0 = -Math.PI / 2 + i * TAU / d, a1 = a0 + TAU / d; out += '<path d="M 50 50 L ' + (50 + 42 * Math.cos(a0)).toFixed(1) + ' ' + (50 + 42 * Math.sin(a0)).toFixed(1) + ' A 42 42 0 ' + (d === 1 ? 1 : 0) + ' 1 ' + (50 + 42 * Math.cos(a1)).toFixed(1) + ' ' + (50 + 42 * Math.sin(a1)).toFixed(1) + ' Z" fill="' + (i < n ? FC.shade : FC.pale) + '" stroke="' + FC.line + '" stroke-width="4" stroke-linejoin="round"/>'; } }
    else if (name === 'pieU') { out += '<circle cx="50" cy="50" r="42" fill="' + FC.pale + '" stroke="' + FC.line + '" stroke-width="4"/>'; const cuts = { 2: [[30, 13, 30, 87]], 3: [[26, 15, 26, 85], [44, 8, 44, 92]], 4: [[30, 13, 30, 87], [8, 62, 92, 62]] }[+a[0]] || [[30, 13, 30, 87]]; cuts.forEach((c) => { out += '<line x1="' + c[0] + '" y1="' + c[1] + '" x2="' + c[2] + '" y2="' + c[3] + '" stroke="' + FC.line + '" stroke-width="4"/>'; }); }
    else if (name === 'bar' || name === 'barU') { const even = name === 'bar', k = even ? d : +a[0], cuts = even ? Array.from({ length: k + 1 }, (_, i) => i / k) : ({ 2: [0, 0.3, 1], 3: [0, 0.2, 0.5, 1], 4: [0, 0.15, 0.4, 0.6, 1] }[k] || [0, 0.3, 1]); for (let i = 0; i < k; i++) out += '<rect x="' + (6 + 88 * cuts[i]).toFixed(1) + '" y="26" width="' + (88 * (cuts[i + 1] - cuts[i])).toFixed(1) + '" height="48" fill="' + ((even ? i < n : i < (+a[1] || 0)) ? FC.shade : FC.pale) + '" stroke="' + FC.line + '" stroke-width="4"/>'; }
    else if (name === 'sq4') { for (let i = 0; i < 4; i++) out += '<rect x="' + (10 + (i % 2) * 40) + '" y="' + (10 + Math.floor(i / 2) * 40) + '" width="40" height="40" fill="' + (i < n ? FC.shade : FC.pale) + '" stroke="' + FC.line + '" stroke-width="4"/>'; }
    else if (name === 'ngon') { const k = +a[0] || 5; out += poly(Array.from({ length: k }, (_, i) => { const t = -Math.PI / 2 + (k % 2 ? 0 : Math.PI / k) + i * TAU / k; return [50 + 42 * Math.cos(t), 52 + 42 * Math.sin(t)]; })); }
    else if (name === 'open') { const k = +a[0] || 3, pts = Array.from({ length: k + 1 }, (_, i) => { const t = -Math.PI / 2 + i * TAU / k; return [50 + 40 * Math.cos(t), 54 + 40 * Math.sin(t)]; }); pts[k] = [(pts[k - 1][0] + pts[0][0] * 1.2) / 2.2, (pts[k - 1][1] + pts[0][1] * 1.2) / 2.2 + 8]; out += '<polyline points="' + pts.map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ') + '" fill="none" stroke="' + FC.line + '" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>'; }
    else if (name === 'curvy') out += '<path d="M 16 84 L 16 20 Q 96 20 84 84 Z" fill="' + FC.fill + '" stroke="' + FC.line + '" stroke-width="4" stroke-linejoin="round"/>';
    else if (name === 'tri') out += poly(TRI[a[0]] || TRI.e);
    else if (name === 'quad') out += poly(QUAD[a[0]] || QUAD.sq);
    else if (name === 'circle') out += '<circle cx="50" cy="50" r="' + (a[0] === 's' ? 16 : 42) + '" fill="' + FC.fill + '" stroke="' + FC.line + '" stroke-width="4"/>';
    else if (name === 'oval') out += '<ellipse cx="50" cy="50" rx="44" ry="26" fill="' + FC.fill + '" stroke="' + FC.line + '" stroke-width="4"/>';
    else if (name === 'ang') { const t = (+a[0] || 60) * Math.PI / 180, RL = a[1] === 's' ? 40 : 70; out += '<path d="M 44 78 A 26 26 0 ' + (+a[0] > 180 ? 1 : 0) + ' 0 ' + (18 + 26 * Math.cos(t)).toFixed(1) + ' ' + (78 - 26 * Math.sin(t)).toFixed(1) + '" fill="none" stroke="' + FC.shade + '" stroke-width="5"/><line x1="18" y1="78" x2="' + (18 + RL + 4) + '" y2="78" stroke="' + FC.line + '" stroke-width="5" stroke-linecap="round"/><line x1="18" y1="78" x2="' + (18 + RL * Math.cos(t)).toFixed(1) + '" y2="' + (78 - RL * Math.sin(t)).toFixed(1) + '" stroke="' + FC.line + '" stroke-width="5" stroke-linecap="round"/>'; }
    else if (name === 'clock') { const hr = +a[0] || 12, mn = +a[1] || 0, ha = ((hr % 12) + mn / 60) * Math.PI / 6, ma = mn * Math.PI / 30; out += '<circle cx="50" cy="50" r="44" fill="#fff" stroke="' + FC.line + '" stroke-width="4"/>'; for (let i = 1; i <= 12; i++) out += '<text x="' + (50 + 34 * Math.sin(i * Math.PI / 6)).toFixed(1) + '" y="' + (50 - 34 * Math.cos(i * Math.PI / 6)).toFixed(1) + '" font-size="11" font-family="Fredoka, sans-serif" font-weight="600" fill="' + FC.line + '" text-anchor="middle" dominant-baseline="central">' + i + '</text>'; out += '<line x1="50" y1="50" x2="' + (50 + 20 * Math.sin(ha)).toFixed(1) + '" y2="' + (50 - 20 * Math.cos(ha)).toFixed(1) + '" stroke="' + FC.line + '" stroke-width="6" stroke-linecap="round"/><line x1="50" y1="50" x2="' + (50 + 31 * Math.sin(ma)).toFixed(1) + '" y2="' + (50 - 31 * Math.cos(ma)).toFixed(1) + '" stroke="' + FC.shade + '" stroke-width="4" stroke-linecap="round"/><circle cx="50" cy="50" r="4" fill="' + FC.line + '"/>'; }
    else if (name === 'arr') { const rc = (a[0] || '2x3').split('x').map(Number), cell = Math.min(88 / rc[1], 88 / rc[0]); for (let r = 0; r < rc[0]; r++) for (let c = 0; c < rc[1]; c++) out += '<circle cx="' + (50 + (c - (rc[1] - 1) / 2) * cell).toFixed(1) + '" cy="' + (50 + (r - (rc[0] - 1) / 2) * cell).toFixed(1) + '" r="' + (cell * 0.36).toFixed(1) + '" fill="' + FC.shade + '" stroke="' + FC.line + '" stroke-width="2.5"/>'; }
    else if (name === 'dots') { const k = +a[0] || 0; for (let i = 0; i < 10; i++) { const x = 8 + (i % 5) * 17, y = 32 + Math.floor(i / 5) * 18; out += '<rect x="' + x + '" y="' + y + '" width="17" height="18" fill="#fff" stroke="' + FC.line + '" stroke-width="2.5"/>' + (i < k ? '<circle cx="' + (x + 8.5) + '" cy="' + (y + 9) + '" r="5.6" fill="' + FC.shade + '"/>' : ''); } }
    else if (name === 'lines') { const L = (x1, y1, x2, y2) => '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + FC.line + '" stroke-width="5" stroke-linecap="round"/>'; out += a[0] === 'par' ? L(10, 34, 90, 34) + L(10, 66, 90, 66) : a[0] === 'par2' ? L(12, 60, 70, 14) + L(30, 86, 88, 40) : a[0] === 'par3' ? L(10, 34, 90, 34) + L(34, 66, 66, 66) : a[0] === 'perp2' ? L(14, 30, 86, 70) + L(64, 14, 36, 86) + '<path d="M 60 55.6 L 55 64.6 L 46 59.6" fill="none" stroke="' + FC.shade + '" stroke-width="3"/>' : a[0] === 'x2' ? L(10, 40, 90, 52) + L(14, 84, 86, 30) : a[0] === 'perp' ? L(10, 50, 90, 50) + L(50, 10, 50, 90) + '<rect x="50" y="38" width="12" height="12" fill="none" stroke="' + FC.shade + '" stroke-width="3"/>' : L(10, 30, 90, 70) + L(12, 78, 88, 22); }
    else if (name === 'rod') { const tens = +a[0] || 0, ones = +a[1] || 0; for (let i = 0; i < tens; i++) out += '<rect x="' + (6 + i * 10) + '" y="10" width="8" height="80" fill="#b7ce63" stroke="' + FC.line + '" stroke-width="2"/>'; for (let i = 0; i < ones; i++) out += '<rect x="' + (10 + tens * 10 + Math.floor(i / 5) * 11) + '" y="' + (82 - (i % 5) * 11) + '" width="8" height="8" fill="' + FC.shade + '" stroke="' + FC.line + '" stroke-width="2"/>'; }
    else if (name === 'ineq') { const closed = a[0] === 'c', right = a[1] !== 'l', x = 50, y = 54, tip = right ? 92 : 8; out += '<line x1="6" y1="' + y + '" x2="94" y2="' + y + '" stroke="' + FC.line + '" stroke-width="3"/><line x1="' + x + '" y1="' + y + '" x2="' + tip + '" y2="' + y + '" stroke="' + FC.shade + '" stroke-width="8" stroke-linecap="round"/><path d="M ' + tip + ' ' + y + ' l ' + (right ? -14 : 14) + ' -10 M ' + tip + ' ' + y + ' l ' + (right ? -14 : 14) + ' 10" stroke="' + FC.shade + '" stroke-width="7" fill="none" stroke-linecap="round"/><circle cx="' + x + '" cy="' + y + '" r="10" fill="' + (closed ? FC.shade : '#fff') + '" stroke="' + FC.shade + '" stroke-width="6"/>' + (a[2] != null ? '<text x="' + x + '" y="88" font-size="22" font-family="Fredoka, sans-serif" font-weight="600" fill="' + FC.line + '" text-anchor="middle">' + esc(String(a[2]).replace('-', '\u2212')) + '</text>' : ''); }
    else if (name === 'half') { const above = a[0] !== 'b', dashed = a[1] === 'd', neg = a[2] === 'n', y0 = neg ? 20 : 80, y1 = neg ? 80 : 20, edge = above ? 6 : 94; out += '<line x1="50" y1="6" x2="50" y2="94" stroke="#cfd8d2" stroke-width="2"/><line x1="6" y1="50" x2="94" y2="50" stroke="#cfd8d2" stroke-width="2"/><polygon points="8,' + y0 + ' 92,' + y1 + ' 92,' + edge + ' 8,' + edge + '" fill="' + FC.shade + '" fill-opacity=".45"/><line x1="8" y1="' + y0 + '" x2="92" y2="' + y1 + '" stroke="' + FC.line + '" stroke-width="5" stroke-linecap="round" ' + (dashed ? 'stroke-dasharray="9 8"' : '') + '/>'; }
    else if (name === 'plot') { const kind = a[0], q = a.slice(1).map(Number), n = (i, d) => (isFinite(q[i]) ? q[i] : d), F = { line: (x) => n(0, 1) * x + n(1, 0), quad: (x) => n(0, 1) * (x - n(1, 0)) * (x - n(1, 0)) + n(2, 0), abs: (x) => n(0, 1) * Math.abs(x - n(1, 0)) + n(2, 0), exp: (x) => n(0, 1) * Math.pow(n(1, 2), x) + n(2, 0), sqrt: (x) => (x - n(1, 0) < 0 ? NaN : n(0, 1) * Math.sqrt(x - n(1, 0)) + n(2, 0)), cubic: (x) => n(0, 1) * Math.pow(x - n(1, 0), 3) + n(2, 0), cbrt: (x) => n(0, 1) * Math.cbrt(x - n(1, 0)) + n(2, 0), sin: (x) => n(0, 1) * Math.sin(n(1, 1) * x) + n(2, 0), cos: (x) => n(0, 1) * Math.cos(n(1, 1) * x) + n(2, 0), tan: (x) => (Math.abs(Math.cos(n(1, 1) * x)) < 0.12 ? NaN : n(0, 1) * Math.tan(n(1, 1) * x)), recip: (x) => (Math.abs(x - n(1, 0)) < 0.18 ? NaN : n(0, 1) / (x - n(1, 0)) + n(2, 0)), log: (x) => (x - n(1, 0) <= 0.02 ? NaN : Math.log(x - n(1, 0)) / Math.log(n(0, 2)) + n(2, 0)), step: (x) => Math.floor(x) }[kind] || ((x) => x); let d = '', pen = false;
      out += '<line x1="50" y1="5" x2="50" y2="95" stroke="#b9c7bf" stroke-width="2"/><line x1="5" y1="50" x2="95" y2="50" stroke="#b9c7bf" stroke-width="2"/>';
      for (let x = -5; x <= 5.001; x += 0.1) { const y = F(x); if (!isFinite(y) || Math.abs(y) > 5.2) { pen = false; continue; } d += (pen ? ' L ' : ' M ') + (50 + x * 9).toFixed(1) + ' ' + (50 - y * 9).toFixed(1); pen = true; }
      out += '<path d="' + d + '" fill="none" stroke="' + FC.shade + '" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>'; }
    else if (name === 'cells') { const cells = String(a[0] || '').split(';').map((q) => q.split(',').map(Number)).filter((q) => q.length === 2 && q.every(isFinite)), mx = Math.max.apply(null, cells.map((q) => q[0])) + 1, my = Math.max.apply(null, cells.map((q) => q[1])) + 1, u = Math.min(84 / mx, 84 / my), ox = (100 - mx * u) / 2, oy = (100 - my * u) / 2; cells.forEach((q) => { out += '<rect x="' + (ox + q[0] * u).toFixed(1) + '" y="' + (oy + q[1] * u).toFixed(1) + '" width="' + u.toFixed(1) + '" height="' + u.toFixed(1) + '" fill="' + FC.fill + '" stroke="' + FC.line + '" stroke-width="3"/>'; }); }
    else if (name === 'geo') { const kind = a[0] || 'seg', dot = (x, y) => '<circle cx="' + x + '" cy="' + y + '" r="6" fill="' + FC.line + '"/>', arrow = (x, y, dx, dy) => '<path d="M ' + x + ' ' + y + ' l ' + (-dx * 12 - dy * 7) + ' ' + (-dy * 12 + dx * 7) + ' M ' + x + ' ' + y + ' l ' + (-dx * 12 + dy * 7) + ' ' + (-dy * 12 - dx * 7) + '" stroke="' + FC.line + '" stroke-width="5" fill="none" stroke-linecap="round"/>', u = [0.94, -0.34], x1 = 14, y1 = 66, x2 = 86, y2 = 40;
      if (kind === 'point') out += dot(50, 50); else { out += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + FC.line + '" stroke-width="5" stroke-linecap="round"/>'; if (kind === 'seg') out += dot(x1, y1) + dot(x2, y2); else if (kind === 'ray') out += dot(x1, y1) + arrow(x2, y2, u[0], u[1]); else out += arrow(x2, y2, u[0], u[1]) + arrow(x1, y1, -u[0], -u[1]); } }
    else if (name === 'poly') out += poly(String(a[0] || '').split(';').map((q) => q.split(',').map(Number)));
    else if (name === 'sym') { const shape = a[0] || 'heart', line = a[1] || 'v';
      out += shape === 'heart' ? '<path d="M 50 86 C 10 56 8 26 30 20 C 42 17 50 26 50 34 C 50 26 58 17 70 20 C 92 26 90 56 50 86 Z" fill="' + FC.fill + '" stroke="' + FC.line + '" stroke-width="4" stroke-linejoin="round"/>' : shape === 'circle' ? '<circle cx="50" cy="50" r="36" fill="' + FC.fill + '" stroke="' + FC.line + '" stroke-width="4"/>' : shape === 'tri' ? poly([[50, 14], [80, 84], [20, 84]]) : shape === 'sq' ? poly([[20, 20], [80, 20], [80, 80], [20, 80]]) : shape === 'arrow' ? poly([[50, 12], [84, 46], [62, 46], [62, 86], [38, 86], [38, 46], [16, 46]]) : shape === 'flag' ? poly([[24, 16], [84, 34], [24, 52], [24, 86], [18, 86], [18, 16]]) : poly([[14, 30], [86, 30], [86, 70], [14, 70]]);
      const ends = { v: [50, 4, 50, 96], h: [4, 50, 96, 50], d: [8, 8, 92, 92], e: [92, 8, 8, 92], o: [34, 4, 34, 96], u: [4, 38, 96, 38] }[line] || [50, 4, 50, 96];
      out += '<line x1="' + ends[0] + '" y1="' + ends[1] + '" x2="' + ends[2] + '" y2="' + ends[3] + '" stroke="' + FC.shade + '" stroke-width="5" stroke-dasharray="9 7" stroke-linecap="round"/>'; }
    else if (name === 'sqcut') { const cut = a[0] || 'v', sh = +a[1] || 0, P = { v: [[[14, 14], [50, 14], [50, 86], [14, 86]], [[50, 14], [86, 14], [86, 86], [50, 86]]], h: [[[14, 14], [86, 14], [86, 50], [14, 50]], [[14, 50], [86, 50], [86, 86], [14, 86]]], d: [[[14, 14], [86, 14], [14, 86]], [[86, 14], [86, 86], [14, 86]]], u: [[[14, 14], [36, 14], [36, 86], [14, 86]], [[36, 14], [86, 14], [86, 86], [36, 86]]], t: [[[14, 14], [38, 14], [38, 86], [14, 86]], [[38, 14], [62, 14], [62, 86], [38, 86]], [[62, 14], [86, 14], [86, 86], [62, 86]]], w: [[[14, 14], [86, 14], [86, 38], [14, 38]], [[14, 38], [86, 38], [86, 62], [14, 62]], [[14, 62], [86, 62], [86, 86], [14, 86]]], q: [[[14, 14], [50, 14], [50, 50], [14, 50]], [[50, 14], [86, 14], [86, 50], [50, 50]], [[14, 50], [50, 50], [50, 86], [14, 86]], [[50, 50], [86, 50], [86, 86], [50, 86]]], x: [[[14, 14], [86, 14], [50, 50]], [[86, 14], [86, 86], [50, 50]], [[86, 86], [14, 86], [50, 50]], [[14, 86], [14, 14], [50, 50]]] }[cut];
      (P || []).forEach((q, i) => { out += poly(q, i < sh ? FC.shade : FC.pale); }); }
    else if (name === 'mat') { const rows = (a.join(':') || '0').split(';').map((r) => r.split(',')), nr = rows.length, nc = Math.max.apply(null, rows.map((r) => r.length)), long = Math.max.apply(null, rows.map((r) => Math.max.apply(null, r.map((q) => q.length)))), cw = Math.min(36, 74 / nc), ch = Math.min(36, 78 / nr), fs = Math.min(30, ch * 0.8, cw * 1.5 / Math.max(1, long * 0.62)), w = cw * nc, h = ch * nr, x0 = 50 - w / 2, y0 = 50 - h / 2;
      out += '<path d="M ' + (x0 - 1).toFixed(1) + ' ' + (y0 - 3).toFixed(1) + ' h -7 v ' + (h + 6).toFixed(1) + ' h 7 M ' + (x0 + w + 1).toFixed(1) + ' ' + (y0 - 3).toFixed(1) + ' h 7 v ' + (h + 6).toFixed(1) + ' h -7" fill="none" stroke="' + FC.line + '" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';
      rows.forEach((r, i) => r.forEach((q, j) => { out += '<text x="' + (x0 + cw * (j + 0.5)).toFixed(1) + '" y="' + (y0 + ch * (i + 0.5)).toFixed(1) + '" font-size="' + fs.toFixed(1) + '" font-family="Fredoka, sans-serif" font-weight="600" text-anchor="middle" dominant-baseline="central" fill="' + FC.line + '">' + String(q).replace('-', '−').replace(/[<>&]/g, '') + '</text>'; })); }
    else fail('picture', 'unknown picture "' + token + '"');
    return '<div class="skp-fig"><svg viewBox="0 0 100 100">' + out + '</svg></div>';
  }

  // tiles: an emoji, a short word, a small picture or a wrapped card, chosen by what the text is
  function tileSize(t, opt) {
    opt = opt || {};
    if (isFig(t)) { mini(t); const fw = opt.figW || 15; return { type: 'fig', w: fw, h: fw }; }
    if (isIcon(t)) { const s = opt.icon || 10.5; return { type: 'icon', s: s, w: s * 1.18, h: s * 1.18 }; }
    const fs = opt.fs || 4.4, w = Math.max(9.5, em(t) * fs + 5.8);
    const fr = String(t).indexOf('{') >= 0;
    if (w <= (opt.maxW || 40)) return { type: 'text', s: fs, w: w, h: Math.max(9.5, fs * (fr ? 1.75 : 1.05) + 3) };
    const cw = opt.cardW || 44, lines = Math.max(1, Math.ceil(em(t) * 3.7 * 1.12 / (cw - 5.2)));
    return { type: 'card', w: cw, h: Math.max(9.5, lines * 4.45 + 4.4 + (fr ? Math.min(lines, String(t).split('{').length - 1) * 2.4 : 0)) };
  }
  function tile(stage, o) {
    const z = tileSize(o.t, o);
    const base = { id: o.id, x: o.x, y: o.y, drag: o.drag, tap: o.tap, kind: o.kind, value: o.value, data: Object.assign({ t: o.t }, o.data), label: String(o.t).replace(/[{}]/g, ''), z: o.z };
    let sp;
    if (z.type === 'fig') sp = stage.sprite(Object.assign(base, { html: mini(o.t), w: z.w, h: z.h }));
    else if (z.type === 'icon') sp = stage.sprite(Object.assign(base, { emoji: o.t, size: z.s }));
    else if (z.type === 'text') sp = stage.sprite(Object.assign(base, { text: o.t, size: z.s, color: o.color }));
    else { sp = stage.sprite(Object.assign(base, { html: '<div class="skp-card"><span>' + rich(o.t) + '</span></div>', w: z.w, h: z.h })); sp.el.style.height = 'auto'; }
    if (o.zone) { sp.homeZone = o.zone; sp.place(o.zone); }
    return sp;
  }
  function flowH(sizes, innerW, gap) { let x = 0, rowH = 0, total = 0; sizes.forEach((s) => { if (x > 0 && x + s.w > innerW) { total += rowH + gap; x = 0; rowH = 0; } x += s.w + gap; rowH = Math.max(rowH, s.h); }); return total + rowH; }

  // ------------------------------------------------------- pictures and views
  const C = { forest: '#054a29', lime: '#b7ce63', orange: '#f79256', sun: '#ffd45c', sky: '#6ec3f4', coral: '#ff7f6b', cream: '#fff9f0', berry: '#aa6da3', mint: '#7fd8b5', soft: '#d9e2d2', white: '#ffffff' };
  const svg = (W, H, inner) => '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet">' + inner + '</svg>';
  const T = (x, y, s, text, more) => '<text x="' + nice(x) + '" y="' + nice(y) + '" font-size="' + s + '" font-family="Fredoka, sans-serif" font-weight="600" fill="' + C.forest + '" text-anchor="middle" dominant-baseline="central" ' + (more || '') + '>' + esc(text) + '</text>';
  const R = (x, y, w, h, fill, more) => '<rect x="' + nice(x) + '" y="' + nice(y) + '" width="' + nice(Math.max(0, w)) + '" height="' + nice(Math.max(0, h)) + '" fill="' + fill + '" ' + (more || 'stroke="' + C.forest + '" stroke-width="4"') + '/>';
  const Ln = (x1, y1, x2, y2, w, col, more) => '<line x1="' + nice(x1) + '" y1="' + nice(y1) + '" x2="' + nice(x2) + '" y2="' + nice(y2) + '" stroke="' + (col || C.forest) + '" stroke-width="' + (w || 4) + '" stroke-linecap="round" ' + (more || '') + '/>';
  const fillT = (t, v) => String(t).replace(/\{(\d):2\}/g, (m, k) => String(v[+k]).padStart(2, '0')).replace(/\{(\d|sum|prod|diff|num)\}/g, (m, k) => String(k === 'sum' ? nice(v.reduce((a, b) => a + b, 0)) : k === 'prod' ? nice(v.reduce((a, b) => a * b, 1)) : k === 'diff' ? nice(v[0] - v[1]) : k === 'num' ? v.join('') : v[+k]));
  const fracText = (x, y, n, d, s) => T(x, y - s * 0.62, s, n) + Ln(x - s * 0.6, y, x + s * 0.6, y, 4) + T(x, y + s * 0.62, s, d);
  const linear = (a, b, x) => { x = x || 'x'; const ax = a === 0 ? '' : (a === 1 ? '' : a === -1 ? '−' : String(a).replace('-', '−')) + x; return !ax ? String(b).replace('-', '−') : b === 0 ? ax : ax + (b < 0 ? ' − ' + (-b) : ' + ' + b); };

  const VIEWS = {};
  // words with the dial values dropped in: "{0} tens and {1} ones make {num}"
  VIEWS.text = { h: 17, draw: (v, c) => '<div class="skp-read">' + rich(fillT(c.text || '{0}', v)) + '</div>' };
  // rows and columns of one picture; with one value, a count laid out in rows of `per`
  VIEWS.array = { h: 40, draw(v, c, W, H) {
    const two = v.length > 1, per = c.per || 10, n = two ? v[0] * v[1] : v[0], cols = two ? v[1] : Math.min(Math.max(v[0], 1), per), rows = two ? v[0] : Math.ceil(v[0] / per);
    if (n <= 0) return svg(W, H, '');
    const cell = Math.min(W / cols, H / rows, 150), x0 = (W - cols * cell) / 2, y0 = (H - rows * cell) / 2; let out = '';
    for (let i = 0; i < n; i++) { const x = x0 + (i % cols) * cell, y = y0 + Math.floor(i / cols) * cell; out += c.square ? R(x + 2, y + 2, cell - 4, cell - 4, C[c.color] || C.sky) : T(x + cell / 2, y + cell / 2, nice(cell * 0.76), c.icon || '🟡'); }
    return svg(W, H, out);
  } };
  // one picture per dial, as many of each as the dial says: 3 red and 2 blue
  VIEWS.mix = { h: 30, draw(v, c, W, H) {
    const icons = toks(c.icons); let out = '';
    if (c.cols) { for (let i = 0; i < (c.slots || 0); i++) out += R((W - c.cols * 96) / 2 + (i % c.cols) * 96 + 4, (H - Math.ceil(c.slots / c.cols) * 96) / 2 + Math.floor(i / c.cols) * 96 + 4, 88, 88, C.white, 'rx="14" stroke="' + C.forest + '" stroke-width="3"'); }
    if (c.rows) { const most = Math.max.apply(null, v.concat([c.most || 1])), cell = Math.min(W / most, H / v.length, 96); v.forEach((n, r) => { for (let i = 0; i < n; i++) out += T(cell / 2 + i * cell + (W - most * cell) / 2, (H - v.length * cell) / 2 + (r + 0.5) * cell, nice(cell * 0.76), icons[r % icons.length]); }); return svg(W, H, out); }
    const all = []; (c.pre || []).concat(v).forEach((n, i) => { for (let k = 0; k < n; k++) all.push(icons[i % icons.length]); });
    if (!all.length) return svg(W, H, '');
    const cols = c.cols || Math.max(1, Math.min(all.length, Math.ceil(Math.sqrt(all.length * W / H)))), rows = Math.ceil(all.length / cols), cell = Math.min(W / cols, H / rows, 96);
    const rws = c.slots ? Math.ceil(c.slots / cols) : rows, cl = c.slots ? 96 : cell; all.forEach((icon, i) => { out += T((W - cols * cl) / 2 + (i % cols + 0.5) * cl, (H - rws * cl) / 2 + (Math.floor(i / cols) + 0.5) * cl, nice(cl * 0.7), icon); });
    return svg(W, H, out);
  } };
  // fraction bars: the dials set the top number and the bottom number; `ref` is a bar to compare with
  VIEWS.frac = { h: 30, draw(v, c, W, H) {
    const bars = []; if (c.ref) bars.push({ n: c.ref[0], d: c.ref[1], col: C.sky });
    bars.push({ n: v[0], d: v.length > 1 ? v[1] : c.den, col: C.orange });
    const wholes = c.wholes || Math.max.apply(null, bars.map((b) => Math.max(1, Math.ceil(b.n / Math.max(1, b.d))))), bw = (W - 170) / wholes, bh = Math.min(96, (H - 16) / bars.length - 14); let out = '';
    bars.forEach((b, k) => {
      const y = (H - bars.length * (bh + 14) + 14) / 2 + k * (bh + 14);
      for (let w = 0; w < wholes; w++) { const x = 10 + w * bw; out += R(x, y, bw - 12, bh, C.white); if (b.d >= 1 && b.d <= 30) { const pw = (bw - 12) / b.d; for (let i = 0; i < b.d; i++) out += R(x + i * pw, y, pw, bh, w * b.d + i < b.n ? b.col : C.white, 'stroke="' + C.forest + '" stroke-width="3"'); } }
      if (b.d >= 1) out += fracText(W - 78, y + bh / 2, b.n, b.d, Math.min(40, bh * 0.42));
    });
    return svg(W, H, out);
  } };
  // a tank that fills to the dial value
  VIEWS.tank = { h: 44, draw(v, c, W, H) {
    const cap = c.cap || 10, val = Math.max(0, Math.min(cap, v[0] * (c.per || 1))), tick = c.tick || (cap <= 12 ? 1 : cap / 10), x = W / 2 - 110, top = 16, hgt = H - 44; let out = '';
    out += R(x, top, 220, hgt, C.white) + R(x, top + hgt * (1 - val / cap), 220, hgt * val / cap, C[c.color] || C.sky, 'stroke="none"') + R(x, top, 220, hgt, 'none');
    for (let t = 0; t <= cap + 1e-9; t += tick) { const y = top + hgt * (1 - t / cap); out += Ln(x - 16, y, x + 10, y, 4); if (!c.bare) out += T(x - 50, y, 30, nice(t)); }
    if (c.unit) out += T(x + 290, top + hgt / 2, 32, c.unit);
    if (c.icon) out += T(x + 110, top + hgt + 2, 60, c.icon);
    return svg(W, H, out);
  } };
  // a clock face: dials are the hour and the minutes
  VIEWS.clock = { h: 46, draw(v, c, W, H) {
    const hr = v.length > 1 ? v[0] : (c.hour || 12), mn = v.length > 1 ? v[1] : v[0], cx = W / 2, cy = H / 2, r = Math.min(W, H) / 2 - 12; let out = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + C.white + '" stroke="' + C.forest + '" stroke-width="8"/>';
    for (let i = 0; i < 60; i++) { const a = i * Math.PI / 30, big = i % 5 === 0; out += Ln(cx + Math.sin(a) * r * (big ? 0.9 : 0.95), cy - Math.cos(a) * r * (big ? 0.9 : 0.95), cx + Math.sin(a) * r * 0.985, cy - Math.cos(a) * r * 0.985, big ? 5 : 2); }
    for (let n = 1; n <= 12; n++) { const a = n * Math.PI / 6; out += T(cx + Math.sin(a) * r * 0.74, cy - Math.cos(a) * r * 0.74, nice(r * 0.2), n); }
    const ha = ((hr % 12) + mn / 60) * Math.PI / 6, ma = mn * Math.PI / 30;
    out += Ln(cx, cy, cx + Math.sin(ha) * r * 0.5, cy - Math.cos(ha) * r * 0.5, 13, C.forest) + Ln(cx, cy, cx + Math.sin(ma) * r * 0.82, cy - Math.cos(ma) * r * 0.82, 8, C.orange) + '<circle cx="' + cx + '" cy="' + cy + '" r="11" fill="' + C.forest + '"/>';
    return svg(W, H, out);
  } };
  // base-ten blocks: flats, rods and cubes for the hundreds, tens and ones dials
  VIEWS.tens = { h: 36, draw(v, c, W, H, live) {
    const vals = v.length === 3 ? v : v.length === 2 ? [0].concat(v) : [0, 0, v[0]]; let out = '', x = 10; const u = 15, top = 14;
    for (let i = 0; i < vals[0]; i++) { out += R(x, top, u * 10, u * 10, C.sun); for (let k = 1; k < 10; k++) out += Ln(x + k * u, top, x + k * u, top + u * 10, 1.5, C.forest) + Ln(x, top + k * u, x + u * 10, top + k * u, 1.5, C.forest); x += u * 10 + 14; }
    for (let i = 0; i < vals[1]; i++) { out += R(x, top, u, u * 10, C.lime); for (let k = 1; k < 10; k++) out += Ln(x, top + k * u, x + u, top + k * u, 1.5, C.forest); x += u + 9; }
    if (vals[1]) x += 10;
    for (let i = 0; i < vals[2]; i++) out += R(x + Math.floor(i / 5) * (u + 8), top + (i % 5) * (u + 8), u, u, C.orange);
    x += Math.ceil(vals[2] / 5) * (u + 8) + 6;
    const total = vals[0] * 100 + vals[1] * 10 + vals[2], tall = top + u * 10 + 14, wide = Math.max(tall * W / H, x + (live || c.total ? 190 : 0));
    if (live || c.total) out += T(wide - 100, top + u * 5, 64, total);
    return '<svg viewBox="0 0 ' + nice(wide) + ' ' + tall + '" preserveAspectRatio="xMinYMid meet">' + out + '</svg>';
  } };
  // an angle that opens to the dial value in degrees. `straight: true` adds the other half of the line (supplementary), `corner: true` a square corner (complementary),
  // `cross: true` two full crossing lines (vertical angles); `mark: ['65°', '?', '?']` labels the angle, its partner, and with cross the neighbour.
  VIEWS.angle = { h: 40, draw(v, c, W, H) {
    const full = c.full || c.cross || v[0] > 180, cx = W / 2, cy = full ? H / 2 : H - 34, L = Math.min(W / 2 - 60, full ? H / 2 - 20 : H - 60), a = v[0] * Math.PI / 180, ar = Math.min(70, L * 0.45);
    const ex = cx + Math.cos(a) * L, ey = cy - Math.sin(a) * L; let out = '';
    if (c.protractor) { out += '<path d="M ' + (cx - L) + ' ' + cy + ' A ' + L + ' ' + L + ' 0 0 1 ' + (cx + L) + ' ' + cy + ' Z" fill="rgba(110,195,244,.22)" stroke="' + C.forest + '" stroke-width="4"/>'; for (let t = 0; t <= 180; t += 10) { const r = t * Math.PI / 180, big = t % 30 === 0; out += Ln(cx + Math.cos(r) * L, cy - Math.sin(r) * L, cx + Math.cos(r) * (L - (big ? 22 : 12)), cy - Math.sin(r) * (L - (big ? 22 : 12)), big ? 4 : 2); if (big) { const end = t === 0 || t === 180, up = end ? 26 : 0; out += T(cx + Math.cos(r) * (L - 48), cy - Math.sin(r) * (L - 48) - up, 38, t) + (c.twoScales && !end ? T(cx + Math.cos(r) * (L - 92), cy - Math.sin(r) * (L - 92), 30, 180 - t, 'style="fill:' + C.berry + '"') : ''); } } }
    if (c.ref != null) { const b = c.ref * Math.PI / 180; out += Ln(cx, cy, cx + Math.cos(b) * L, cy - Math.sin(b) * L, 5, C.sky, 'stroke-dasharray="14 12"'); }
    if (v[0] > 0) out += '<path d="M ' + (cx + ar) + ' ' + cy + ' A ' + ar + ' ' + ar + ' 0 ' + (v[0] > 180 ? 1 : 0) + ' 0 ' + nice(cx + Math.cos(a) * ar) + ' ' + nice(cy - Math.sin(a) * ar) + '" fill="none" stroke="' + C.orange + '" stroke-width="8"/>';
    if (v[0] === 90) out += R(cx, cy - 34, 34, 34, 'none', 'stroke="' + C.orange + '" stroke-width="6"');
    out += Ln(cx, cy, cx + L, cy, 8) + Ln(cx, cy, ex, ey, 8) + '<circle cx="' + cx + '" cy="' + cy + '" r="10" fill="' + C.forest + '"/>';
    if (c.straight || c.cross) out += Ln(cx, cy, cx - L, cy, 8);
    if (c.cross) out += Ln(cx, cy, cx - Math.cos(a) * L, cy + Math.sin(a) * L, 8);
    if (c.corner) out += Ln(cx, cy, cx, cy - L, 8) + R(cx, cy - 30, 30, 30, 'none', 'stroke="' + C.forest + '" stroke-width="4"');
    if (c.mark) { const put = (deg, text) => { if (text == null || text === '') return; const r = deg * Math.PI / 180, d = ar + 30 + em(String(text)) * 8; out += T(cx + Math.cos(r) * d, cy - Math.sin(r) * d, 30, text); }; put(v[0] / 2, c.mark[0]); put(c.cross ? v[0] / 2 + 180 : c.corner ? (v[0] + 90) / 2 : (v[0] + 180) / 2, c.mark[1]); if (c.cross) put((v[0] + 180) / 2, c.mark[2]); }
    if (c.icon) out += T(ex, ey, 44, c.icon);
    return svg(W, H, out);
  } };
  // boxes of unit cubes: `d: [long, wide, high]` (a number, or 'x' 'y' 'z' for a dial), or `parts: [[l,w,h], ...]` side by side.
  // `solid: true` draws plain faces (for big boxes), `l: ['5 cm', '3 cm', '2 cm']` labels length, width, height, `calc: true` counts the cubes while exploring.
  VIEWS.cubes = { h: 44, draw(v, c, W, H, live) {
    const pickD = (q, i) => q === 'x' ? v[0] : q === 'y' ? v[1] : q === 'z' ? v[2] : q;
    const parts = (c.parts || [c.d ? c.d.map(pickD) : [v[0], v[1], v[2]]]).map((d) => d.map((q) => Math.max(0, Math.round(Number(q) || 0))));
    const KX = 0.5, KY = 0.36, gap = 0.7, wide = parts.reduce((a, d) => a + d[0] + KX * d[1], 0) + gap * (parts.length - 1), high = Math.max.apply(null, parts.map((d) => d[2] + KY * d[1]));
    const foot = c.l ? 44 : 14, u = Math.min(84, (W - (c.l ? 150 : 60)) / Math.max(1, wide), (H - foot - (c.calc ? 52 : 14)) / Math.max(1, high)), base = H - foot;
    const quad = (pts, fill) => '<path d="M ' + pts.map((q) => nice(q[0]) + ' ' + nice(q[1])).join(' L ') + ' Z" fill="' + fill + '" stroke="' + C.forest + '" stroke-width="' + (c.solid ? 5 : 3) + '" stroke-linejoin="round"/>';
    let out = '', x0 = (W - wide * u) / 2, total = 0;
    parts.forEach((d) => {
      const l = d[0], w = d[1], h = d[2], dx = KX * u, dy = KY * u, top = base - h * u, xr = x0 + l * u; total += l * w * h;
      if (l && w && h) {
        if (c.solid) { out += quad([[x0, base], [xr, base], [xr, top], [x0, top]], C.orange) + quad([[x0, top], [xr, top], [xr + w * dx, top - w * dy], [x0 + w * dx, top - w * dy]], C.sun) + quad([[xr, base], [xr + w * dx, base - w * dy], [xr + w * dx, top - w * dy], [xr, top]], '#e2783c'); }
        else {
          for (let i = 0; i < l; i++) for (let j = 0; j < h; j++) out += quad([[x0 + i * u, base - j * u], [x0 + (i + 1) * u, base - j * u], [x0 + (i + 1) * u, base - (j + 1) * u], [x0 + i * u, base - (j + 1) * u]], C.orange);
          for (let i = 0; i < l; i++) for (let k = 0; k < w; k++) out += quad([[x0 + i * u + k * dx, top - k * dy], [x0 + (i + 1) * u + k * dx, top - k * dy], [x0 + (i + 1) * u + (k + 1) * dx, top - (k + 1) * dy], [x0 + i * u + (k + 1) * dx, top - (k + 1) * dy]], C.sun);
          for (let k = 0; k < w; k++) for (let j = 0; j < h; j++) out += quad([[xr + k * dx, base - j * u - k * dy], [xr + (k + 1) * dx, base - j * u - (k + 1) * dy], [xr + (k + 1) * dx, base - (j + 1) * u - (k + 1) * dy], [xr + k * dx, base - (j + 1) * u - k * dy]], '#e2783c');
        }
        if (c.l && parts.length === 1) { if (c.l[0]) out += T(x0 + l * u / 2, base + 24, 30, c.l[0]); if (c.l[1]) out += T(xr + w * dx / 2 + 44, base - w * dy / 2 + 14, 30, c.l[1]); if (c.l[2]) out += T(x0 - 48, base - h * u / 2, 30, c.l[2]); }
      }
      x0 += (l + KX * w + gap) * u;
    });
    if (c.calc && live) out += T(W / 2, 26, 34, total + (total === 1 ? ' cube' : ' cubes'));
    return svg(W, H, out);
  } };
  // box plot: `data: [..]` drawn as dots, `line: [min, max, step]`, the box from `five` (still picture) or from three dials (Q1, median, Q3)
  VIEWS.boxplot = { h: 40, draw(v, c, W, H) {
    const data = (c.data || []).slice().sort((a, b) => a - b), ln = c.line || [0, 10, 1], x0 = 60, w = W - 120, X = (q) => x0 + (q - ln[0]) / (ln[1] - ln[0]) * w, yl = H - 46, yb = H * 0.46;
    let out = Ln(x0 - 20, yl, x0 + w + 20, yl, 6); const n = Math.round((ln[1] - ln[0]) / (ln[2] || 1)), every = c.every || Math.max(1, Math.ceil(n / 12));
    for (let i = 0; i <= n; i++) { const q = nice(ln[0] + i * (ln[2] || 1)); out += Ln(X(q), yl - 10, X(q), yl + 10, 3) + (i % every === 0 ? T(X(q), yl + 30, 24, q) : ''); }
    const seen = {}; data.forEach((q) => { seen[q] = (seen[q] || 0) + 1; out += '<circle cx="' + nice(X(q)) + '" cy="' + nice(yl - 14 - seen[q] * 22) + '" r="9" fill="' + C.sky + '" stroke="' + C.forest + '" stroke-width="3"/>'; });
    const five = c.five || (data.length && v.length >= 3 ? [data[0], v[0], v[1], v[2], data[data.length - 1]] : null);
    if (five && five[1] <= five[3]) { const top = Math.max(26, yb - 70), bh = 54; out += Ln(X(five[0]), top + bh / 2, X(five[1]), top + bh / 2, 5) + Ln(X(five[3]), top + bh / 2, X(five[4]), top + bh / 2, 5) + Ln(X(five[0]), top + 10, X(five[0]), top + bh - 10, 5) + Ln(X(five[4]), top + 10, X(five[4]), top + bh - 10, 5) + R(X(five[1]), top, X(five[3]) - X(five[1]), bh, C.sun) + Ln(X(five[2]), top, X(five[2]), top + bh, 7, C.orange); }
    return svg(W, H, out);
  } };
  // a bar chart: `given` bars are fixed, one more bar per dial
  VIEWS.bars = { h: 46, draw(v, c, W, H, live) {
    const bars = (c.given || []).map((g) => ({ name: String(g[0]), val: g[1], col: C.sky })).concat(v.map((val, i) => ({ name: String((c.names || [])[i] || ''), val: val, col: C.orange })));
    const cap = c.cap || Math.max.apply(null, bars.map((b) => b.val).concat([1])), tick = c.tick || (cap <= 12 ? 1 : cap <= 24 ? 2 : cap <= 60 ? 5 : cap / 10), left = 80, base = H - 66, top = 44, bw = (W - left - 20) / bars.length; let out = '';
    for (let t = 0; t <= cap + 1e-9; t += tick) { const y = base - (base - top) * t / cap; out += Ln(left, y, W - 10, y, 2, C.soft) + (c.bare ? '' : T(left - 34, y, 28, nice(t))); }
    bars.forEach((b, i) => { const hgt = (base - top) * Math.min(b.val, cap) / cap, x = left + i * bw + bw * 0.16; if (c.stack) { for (let k = 0; k < b.val; k++) out += T(x + bw * 0.34, base - (base - top) * (k + 0.5) / cap, Math.min(46, (base - top) / cap * 0.9), '✕', 'fill="' + b.col + '"'); out += T(x + bw * 0.34, base + 34, Math.min(44, bw * 0.42), b.name); return; } out += R(x, base - hgt, bw * 0.68, hgt, b.col) + T(x + bw * 0.34, base + 34, Math.min(44, bw * 0.42), b.name); if (live || c.values) out += T(x + bw * 0.34, base - hgt - 20, 28, b.val); });
    return svg(W, H, out + Ln(left, base, W - 10, base, 5) + Ln(left, base, left, top - 6, 5));
  } };
  // a balance: left pan holds a·x + b, right pan holds c·x + d, and x is the dial
  VIEWS.balance = { h: 42, draw(v, c, W, H, live) {
    const e = c.eq, x = v[0], L = e[0] * x + e[1], Rt = e[2] * x + e[3], tilt = Math.max(-11, Math.min(11, (L - Rt) * (c.gain || 2.5))), cx = W / 2, cy = 70, arm = Math.min(300, W / 2 - 90), a = tilt * Math.PI / 180;
    const lx = cx - Math.cos(a) * arm, ly = cy + Math.sin(a) * arm, rx = cx + Math.cos(a) * arm, ry = cy - Math.sin(a) * arm, pan = (px, py, text, val) => Ln(px, py, px - 70, py + 110, 3) + Ln(px, py, px + 70, py + 110, 3) + '<path d="M ' + (px - 96) + ' ' + (py + 110) + ' Q ' + px + ' ' + (py + 170) + ' ' + (px + 96) + ' ' + (py + 110) + ' Z" fill="' + C.sun + '" stroke="' + C.forest + '" stroke-width="5"/>' + T(px, py + 80, 34, text) + (live ? T(px, py + 196, 30, '= ' + nice(val)) : '');
    return svg(W, H, Ln(cx, cy, cx, H - 40, 12) + Ln(cx - 90, H - 36, cx + 90, H - 36, 14) + Ln(lx, ly, rx, ry, 10) + '<circle cx="' + cx + '" cy="' + cy + '" r="14" fill="' + C.orange + '" stroke="' + C.forest + '" stroke-width="5"/>' + pan(lx, ly, c.left || linear(e[0], e[1], c.x), L) + pan(rx, ry, c.right || linear(e[2], e[3], c.x), Rt));
  } };
  // a coordinate plane. fn: line (m, b), quad (a, h, k), abs (a, h, k), exp (a, b), points (x1, y1, x2, y2 ...), none.
  // `regions: [[m, b, 'above'|'below', dashed], ...]` shaded half-planes (inequalities).
  // `shapes: [{pts: [[x, y], ...], name: 'A'}]` filled polygons, `path: [[x, y], ...]` a joined path (story graphs), `axis: ['time', 'distance']` axis names.
  const FN = { line: (p, x) => p[0] * x + p[1], quad: (p, x) => p[0] * (x - p[1]) * (x - p[1]) + p[2], abs: (p, x) => p[0] * Math.abs(x - p[1]) + p[2], exp: (p, x) => p[0] * Math.pow(p[1], x), sqrt: (p, x) => x - p[1] < 0 ? NaN : p[0] * Math.sqrt(x - p[1]) + p[2], cubic: (p, x) => p[0] * Math.pow(x - p[1], 3) + p[2], sin: (p, x) => p[0] * Math.sin(p[1] * x * Math.PI / 2) + (p[2] || 0), cos: (p, x) => p[0] * Math.cos(p[1] * x * Math.PI / 2) + (p[2] || 0) };
  function plane(c, W, H) {
    const win = c.win || [-6, 6, -6, 6], side = Math.min(W, H) - 56, ox = (W - side) / 2, oy = (H - side) / 2 - 4, sx = side / (win[1] - win[0]), sy = side / (win[3] - win[2]);
    const X = (x) => ox + (x - win[0]) * sx, Y = (y) => oy + (win[3] - y) * sy, every = c.every || ((win[1] - win[0]) <= 10 ? 1 : (win[1] - win[0]) <= 24 ? 2 : (win[1] - win[0]) <= 60 ? 5 : 10); let out = R(ox, oy, side, side, C.white, 'stroke="' + C.soft + '" stroke-width="3"');
    for (let x = Math.ceil(win[0] / every) * every; x <= win[1]; x += every) out += Ln(X(x), oy, X(x), oy + side, 2, C.soft) + (x !== 0 || win[2] >= 0 ? T(X(x), Math.min(oy + side + 20, Math.max(oy, Y(0)) + 20), 22, String(x).replace('-', '−')) : '');
    for (let y = Math.ceil(win[2] / every) * every; y <= win[3]; y += every) out += Ln(ox, Y(y), ox + side, Y(y), 2, C.soft) + (y !== 0 ? T(Math.max(ox - 22, Math.min(ox + side, X(0)) - 22), Y(y), 22, String(y).replace('-', '−')) : '');
    if (win[2] <= 0 && win[3] >= 0) out += Ln(ox, Y(0), ox + side, Y(0), 5);
    if (win[0] <= 0 && win[1] >= 0) out += Ln(X(0), oy, X(0), oy + side, 5);
    return { out: out, X: X, Y: Y, win: win, ox: ox, oy: oy, side: side };
  }
  function curve(pl, fn, p, col, dash) {
    const f = FN[fn]; if (!f) return ''; let d = '', pen = false; const n = 160, w = pl.win;
    for (let i = 0; i <= n; i++) { const x = w[0] + (w[1] - w[0]) * i / n, y = f(p, x); if (!isFinite(y) || y < w[2] - 0.02 || y > w[3] + 0.02) { pen = false; continue; } d += (pen ? ' L ' : ' M ') + nice(pl.X(x)) + ' ' + nice(pl.Y(y)); pen = true; }
    return d ? '<path d="' + d + '" fill="none" stroke="' + (col || C.orange) + '" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" ' + (dash ? 'stroke-dasharray="14 12"' : '') + '/>' : '';
  }
  VIEWS.graph = { h: 62, w: 66, draw(v, c, W, H, live) {
    const pl = plane(c, W, H), p = (c.pre || []).concat(v), fn = c.fn || 'line'; let out = pl.out;
    (c.shapes || []).forEach((sh, i) => { const pts = sh.pts || sh, col = C[sh.color] || (i ? C.orange : C.sky), cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length; out += '<polygon points="' + pts.map((q) => nice(pl.X(q[0])) + ',' + nice(pl.Y(q[1]))).join(' ') + '" fill="' + col + '" fill-opacity=".55" stroke="' + C.forest + '" stroke-width="4" stroke-linejoin="round"/>' + (sh.name ? T(pl.X(cx), pl.Y(cy), 30, sh.name) : ''); });
    (c.regions || []).forEach((rg, i) => { const m = rg[0], b = rg[1], above = rg[2] !== 'below', far = above ? pl.win[3] + 50 : pl.win[2] - 50, x0 = pl.win[0], x1 = pl.win[1], id = 'skc' + Math.round(pl.ox) + '_' + Math.round(pl.side) + '_' + i; out += '<clipPath id="' + id + '"><rect x="' + nice(pl.ox) + '" y="' + nice(pl.oy) + '" width="' + nice(pl.side) + '" height="' + nice(pl.side) + '"/></clipPath><g clip-path="url(#' + id + ')"><polygon points="' + [[x0, m * x0 + b], [x1, m * x1 + b], [x1, far], [x0, far]].map((q) => nice(pl.X(q[0])) + ',' + nice(pl.Y(q[1]))).join(' ') + '" fill="' + (i ? C.sky : C.orange) + '" fill-opacity=".38"/>' + Ln(pl.X(x0), pl.Y(m * x0 + b), pl.X(x1), pl.Y(m * x1 + b), 6, C.forest, rg[3] ? 'stroke-dasharray="14 12"' : '') + '</g>'; });
    if (c.path) out += '<polyline points="' + c.path.map((q) => nice(pl.X(q[0])) + ',' + nice(pl.Y(q[1]))).join(' ') + '" fill="none" stroke="' + C.orange + '" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"/>' + c.path.map((q) => '<circle cx="' + nice(pl.X(q[0])) + '" cy="' + nice(pl.Y(q[1])) + '" r="9" fill="' + C.forest + '"/>').join('');
    if (c.axis) { const tag = (x, y, t) => R(x - em(t) * 7.4 - 8, y - 15, em(t) * 14.8 + 16, 30, 'rgba(255,255,255,.88)', 'stroke="none" rx="8"') + T(x, y, 23, t); out += tag(pl.ox + pl.side - em(String(c.axis[0])) * 7.4 - 14, pl.oy + pl.side - 22, String(c.axis[0])) + tag(pl.ox + em(String(c.axis[1])) * 7.4 + 34, pl.oy + 20, String(c.axis[1])); }
    (c.also || []).forEach((g) => { out += curve(pl, g[0], g.slice(1), C.sky); });
    if (c.ghost) out += curve(pl, fn, c.ghost, C.sky, true);
    if (fn === 'points') { for (let i = 0; i + 1 < p.length; i += 2) out += '<circle cx="' + nice(pl.X(p[i])) + '" cy="' + nice(pl.Y(p[i + 1])) + '" r="13" fill="' + C.orange + '" stroke="' + C.forest + '" stroke-width="5"/>'; if (c.join && p.length >= 4) out = out.replace('<circle', Ln(pl.X(p[0]), pl.Y(p[1]), pl.X(p[2]), pl.Y(p[3]), 6, C.orange) + '<circle'); }
    else if (fn !== 'none') out += curve(pl, fn, p);
    (c.pts || []).forEach((q) => { const hit = fn !== 'points' && FN[fn] && Math.abs(FN[fn](p, q[0]) - q[1]) < 0.02; out += T(pl.X(q[0]), pl.Y(q[1]), 40, live && hit ? '🌟' : '⭐'); if (q[2]) out += T(pl.X(q[0]) + 34, pl.Y(q[1]) - 30, 26, q[2]); });
    (c.dots || []).forEach((q) => { out += '<circle cx="' + nice(pl.X(q[0])) + '" cy="' + nice(pl.Y(q[1])) + '" r="10" fill="' + C.forest + '"/>' + (q[2] ? T(pl.X(q[0]) + 30, pl.Y(q[1]) - 28, 26, q[2]) : ''); });
    return svg(W, H, out);
  } };
  // a row of matrices and signs: items ['[1,2;3,4]', '+', '[5,0;1,1]']. A cell x, y or z shows the first, second or third dial (or typed) value; ph: 'pq' uses other letters.
  VIEWS.mats = { h: 26, draw(v, c, W, H, live) {
    const items = (c.items || []).map((it) => { const t = String(it); if (t.charAt(0) !== '[') return { t: t, w: Math.max(44, em(t) * 34 + 24) }; const rows = t.replace(/[\[\]]/g, '').split(';').map((r) => r.split(',').map((q) => { const z = q.trim(), k = z.length === 1 ? (c.ph || 'xyz').indexOf(z) : -1; return k >= 0 ? '\u0001' + (v[k] != null && (live || c.show) ? String(v[k]) : '?') : z; })); const nc = Math.max.apply(null, rows.map((r) => r.length)), cw = Math.max(62, Math.max.apply(null, rows.map((r) => Math.max.apply(null, r.map((q) => em(q.replace('\u0001', '')) * 30 + 30))))); return { rows: rows, nc: nc, cw: cw, w: nc * cw + 48 }; });
    const total = items.reduce((a, it) => a + it.w, 0) + (items.length - 1) * 14, k = Math.min(1, (W - 30) / total); let x = (W - total * k) / 2, out = '';
    items.forEach((it) => { const w = it.w * k; if (it.rows) { const nr = it.rows.length, ch = Math.min(72, (H - 40) / nr), h = ch * nr, y0 = (H - h) / 2, cw = it.cw * k, x0 = x + 24 * k; out += '<path d="M ' + nice(x0 - 4 * k) + ' ' + nice(y0 - 6) + ' h ' + nice(-13 * k) + ' v ' + nice(h + 12) + ' h ' + nice(13 * k) + ' M ' + nice(x0 + it.nc * cw + 4 * k) + ' ' + nice(y0 - 6) + ' h ' + nice(13 * k) + ' v ' + nice(h + 12) + ' h ' + nice(-13 * k) + '" fill="none" stroke="' + C.forest + '" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>'; it.rows.forEach((r, i) => r.forEach((q, j) => { const mine = q.charAt(0) === '\u0001', t = T(x0 + cw * (j + 0.5), y0 + ch * (i + 0.5), nice(Math.min(40, ch * 0.62) * Math.max(0.72, k)), q.replace('\u0001', '').replace('-', '−')); out += mine ? t.replace(C.forest, '#d2571b') : t; })); } else out += T(x + w / 2, H / 2, nice(40 * Math.max(0.72, k)), it.t); x += w + 14 * k; });
    return svg(W, H, out);
  } };
  // a small table of values: rows like [['x', 1, 2, 3], ['y', 4, 8, '?']]
  VIEWS.table = { h: 22, draw(v, c) {
    return '<table class="skp-table">' + (c.rows || []).map((row, r) => '<tr>' + row.map((cell, i) => '<' + (i === 0 || c.head ? 'th' : 'td') + '>' + rich(fillT(String(cell), v)) + '</' + (i === 0 || c.head ? 'th' : 'td') + '>').join('') + '</tr>').join('') + '</table>';
  } };
  // a rectangle drawn to scale with its sides labelled: d [w, h], l ['8 cm', '3 cm'], grid shows unit squares
  VIEWS.rect = { h: 34, draw(v, c, W, H) {
    const d = c.d || [Math.max(1, v[0]), Math.max(1, v[1] || v[0])], l = c.l || [], k = Math.min((W - 260) / d[0], (H - 100 - (c.calc ? 40 : 0)) / d[1], c.unit || 999), w = d[0] * k, h = d[1] * k, x = (W - w) / 2, y = (H - h) / 2 + 8; let out = R(x, y, w, h, C[c.color] || C.lime);
    if (c.split) out += R(x + c.split * k, y, w - c.split * k, h, C.sky);
    if (c.grid) { for (let i = 1; i < d[0]; i++) out += Ln(x + i * k, y, x + i * k, y + h, 2); for (let j = 1; j < d[1]; j++) out += Ln(x, y + j * k, x + w, y + j * k, 2); }
    if (c.split) out += Ln(x + c.split * k, y - 8, x + c.split * k, y + h + 8, 7, C.orange);
    if (l[0] != null) out += T(x + w / 2, y - 26, 32, l[0]);
    if (l[1] != null) out += T(x + w + 20 + em(String(l[1])) * 16, y + h / 2, 32, l[1]);
    if (l[2] != null) out += T(x + w / 2, y + h + 26, 32, l[2]);
    if (l[3] != null) out += T(x - 20 - em(String(l[3])) * 16, y + h / 2, 32, l[3]);
    if (c.calc) out += T(W / 2, H - 22, 30, (c.calc === 'area' ? '' : 'around ' + 2 * (d[0] + d[1])) + (c.calc === true ? '   ·   ' : '') + (c.calc === 'around' ? '' : 'inside ' + d[0] * d[1]));
    return svg(W, H, out);
  } };
  // a triangle (or any polygon) with labels: pts in a 0..100 box, sides and angles labelled in order, right marks a square corner
  VIEWS.poly = { h: 40, draw(v, c, W, H) {
    const raw = c.pts || [[10, 90], [90, 90], [10, 20]], k = Math.min((W - 240) / 100, (H - 90) / 100), x0 = (W - 100 * k) / 2, y0 = (H - 100 * k) / 2, P = raw.map((p) => [x0 + p[0] * k, y0 + p[1] * k]), n = P.length;
    const cx = P.reduce((a, p) => a + p[0], 0) / n, cy = P.reduce((a, p) => a + p[1], 0) / n; let out = '<polygon points="' + P.map((p) => nice(p[0]) + ',' + nice(p[1])).join(' ') + '" fill="' + (C[c.color] || C.sun) + '" stroke="' + C.forest + '" stroke-width="6" stroke-linejoin="round"/>';
    const inside = (x, y) => { let hit = false; for (let i = 0, j = n - 1; i < n; j = i++) { if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) hit = !hit; } return hit; };
    (c.sides || []).forEach((text, i) => { if (text == null || text === '') return; const a = P[i], b = P[(i + 1) % n], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let nx = (b[1] - a[1]) / len, ny = -(b[0] - a[0]) / len; if (inside(mx + nx * 6, my + ny * 6)) { nx = -nx; ny = -ny; } out += T(mx + nx * (24 + em(String(text)) * 10), my + ny * 30, 30, text); });
    (c.angles || []).forEach((text, i) => { if (text == null || text === '') return; const a = P[i], dx = cx - a[0], dy = cy - a[1], m = Math.hypot(dx, dy) || 1; out += T(a[0] + dx / m * 54, a[1] + dy / m * 46, 26, text); });
    (c.names || []).forEach((text, i) => { if (!text) return; const a = P[i], dx = a[0] - cx, dy = a[1] - cy, m = Math.hypot(dx, dy) || 1; out += T(a[0] + dx / m * 30, a[1] + dy / m * 30, 30, text); });
    (c.dash || []).forEach((d) => { const ax = x0 + d[0] * k, ay = y0 + d[1] * k, bx = x0 + d[2] * k, by = y0 + d[3] * k; out += Ln(ax, ay, bx, by, 5, C.forest, 'stroke-dasharray="12 10"'); if (d[4] != null) out += T((ax + bx) / 2 + (Math.abs(bx - ax) < 1 ? 16 + em(String(d[4])) * 9 : 0), (ay + by) / 2 - (Math.abs(by - ay) < 1 ? 22 : 0), 28, d[4]); });
    if (c.right != null) { const a = P[c.right], b = P[(c.right + 1) % n], d = P[(c.right + n - 1) % n], u = [(b[0] - a[0]), (b[1] - a[1])], w = [(d[0] - a[0]), (d[1] - a[1])], lu = Math.hypot(u[0], u[1]), lw = Math.hypot(w[0], w[1]), s = 26; out += '<path d="M ' + nice(a[0] + u[0] / lu * s) + ' ' + nice(a[1] + u[1] / lu * s) + ' L ' + nice(a[0] + u[0] / lu * s + w[0] / lw * s) + ' ' + nice(a[1] + u[1] / lu * s + w[1] / lw * s) + ' L ' + nice(a[0] + w[0] / lw * s) + ' ' + nice(a[1] + w[1] / lw * s) + '" fill="none" stroke="' + C.forest + '" stroke-width="4"/>'; }
    return svg(W, H, out);
  } };
  // a circle with a radius, a diameter or a slice marked
  // circle: `r`/`d` label a radius or diameter, `slice` a sector. Circle geometry: `central: 100` (+ `inscribed: true`), `tangent: true|'mark'`,
  // `semi: 60` (angle in a semicircle, vertex at 60°), `quad: [20, 100, 200, 300]` (inscribed quadrilateral); `mark: [...]` labels the angles.
  VIEWS.circle = { h: 40, draw(v, c, W, H) {
    const cx = W / 2, cy = H / 2, r = Math.min(W, H) / 2 - 40; let out = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + (C[c.color] || C.sun) + '" stroke="' + C.forest + '" stroke-width="6"/>';
    if (c.slice != null) { const a = c.slice * Math.PI / 180; out += '<path d="M ' + cx + ' ' + cy + ' L ' + (cx + r) + ' ' + cy + ' A ' + r + ' ' + r + ' 0 ' + (c.slice > 180 ? 1 : 0) + ' 0 ' + nice(cx + Math.cos(a) * r) + ' ' + nice(cy - Math.sin(a) * r) + ' Z" fill="' + C.orange + '" stroke="' + C.forest + '" stroke-width="5"/>'; if (c.sliceLabel) out += T(cx + Math.cos(a / 2) * r * 0.5, cy - Math.sin(a / 2) * r * 0.5, 28, c.sliceLabel); }
    const P = (deg) => [cx + Math.cos(deg * Math.PI / 180) * r, cy - Math.sin(deg * Math.PI / 180) * r], seg = (a, b, w, col) => Ln(a[0], a[1], b[0], b[1], w || 6, col), M = c.mark || [];
    const lab = (v, a, b, text, far) => { if (text == null || text === '') return ''; const mx = (a[0] + b[0]) / 2 - v[0], my = (a[1] + b[1]) / 2 - v[1], m = Math.hypot(mx, my) || 1, d = (far || 46) + em(String(text)) * 5; return T(v[0] + mx / m * d, v[1] + my / m * d, 28, text); };
    if (c.central != null) { const A = P(270 - c.central / 2), B = P(270 + c.central / 2), O = [cx, cy]; out += seg(O, A, 6, C.orange) + seg(O, B, 6, C.orange) + lab(O, A, B, M[0]); if (c.inscribed) { const V = P(90); out += seg(V, A) + seg(V, B) + lab(V, A, B, M[1], 70); } out += [A, B].map((q) => '<circle cx="' + nice(q[0]) + '" cy="' + nice(q[1]) + '" r="8" fill="' + C.forest + '"/>').join(''); }
    if (c.tangent) { const Tp = P(0), O = [cx, cy]; out += seg(O, Tp, 6, C.orange) + Ln(Tp[0], cy - r * 0.95, Tp[0], cy + r * 0.95, 6) + (c.tangent === 'mark' ? R(Tp[0] - 26, cy - 26, 26, 26, 'none', 'stroke="' + C.forest + '" stroke-width="4"') : '') + (M[0] != null ? T(Tp[0] - 44 - em(String(M[0])) * 6, cy - 26, 28, M[0]) : ''); }
    if (c.semi != null) { const A = P(180), B = P(0), V = P(c.semi); out += seg(A, B, 6, C.orange) + seg(V, A) + seg(V, B) + lab(V, A, B, M[0], 52) + (M[1] != null ? lab(A, V, B, M[1], 70) : '') + (M[2] != null ? lab(B, V, A, M[2], 70) : ''); }
    if (c.quad) { const Q = c.quad.map(P); out += '<polygon points="' + Q.map((q) => nice(q[0]) + ',' + nice(q[1])).join(' ') + '" fill="rgba(110,195,244,.3)" stroke="' + C.forest + '" stroke-width="5" stroke-linejoin="round"/>'; Q.forEach((q, i) => { out += lab(q, Q[(i + 3) % 4], Q[(i + 1) % 4], M[i], 50); }); }
    if (c.r != null) out += Ln(cx, cy, cx + r, cy, 6) + T(cx + r / 2, cy - 24, 30, c.r);
    if (c.d != null) out += Ln(cx - r, cy, cx + r, cy, 6) + T(cx, cy - 24, 30, c.d);
    return svg(W, H, out + '<circle cx="' + cx + '" cy="' + cy + '" r="8" fill="' + C.forest + '"/>');
  } };
  // two parallel lines cut by a transversal. `mark: {1: '110°', 5: '?'}` labels the angles: 1 2 above the upper line (left, right of the transversal), 3 4 below it; 5 6 7 8 the same at the lower line.
  VIEWS.transversal = { h: 44, draw(v, c, W, H) {
    const y1 = H * 0.3, y2 = H * 0.72, t = (c.deg || 68) * Math.PI / 180, cx = W / 2, x1 = cx + (H / 2 - y1) / Math.tan(t), x2 = cx + (H / 2 - y2) / Math.tan(t), L = Math.min(330, W / 2 - 70); let out = '';
    out += Ln(cx - L, y1, cx + L, y1, 7) + Ln(cx - L, y2, cx + L, y2, 7) + Ln(cx + (H / 2 - 18) / Math.tan(t), 18, cx - (H / 2 - 18) / Math.tan(t), H - 18, 7, C.orange);
    out += T(cx + L - 6, y1 - 20, 22, '▸▸') + T(cx + L - 6, y2 - 20, 22, '▸▸');
    const at = (n, text) => { if (text == null || text === '') return; const top = n <= 4, k = (n - 1) % 4, px = top ? x1 : x2, py = top ? y1 : y2, up = k < 2, right = k % 2 === 1, obt = (up && !right) || (!up && right), dx = (right ? 1 : -1) * (obt ? 64 : 52) + (up ? 1 : -1) * 16, dy = up ? -26 : 30; out += T(px + dx, py + dy, 30, text); };
    Object.keys(c.mark || {}).forEach((n) => at(+n, c.mark[n]));
    return svg(W, H, out);
  } };
  // a still number line with named points: line [min, max, step], pts [[value, 'A'] ...]
  VIEWS.numline = { h: 22, draw(v, c, W, H) {
    const ln = c.line || [0, 10, 1], n = Math.round((ln[1] - ln[0]) / (ln[2] || 1)), every = c.every || Math.max(1, Math.ceil(n / 12)), x0 = 60, w = W - 120, y = H / 2 + 6, X = (val) => x0 + (val - ln[0]) / (ln[1] - ln[0]) * w; let out = Ln(x0 - 30, y, x0 + w + 30, y, 7);
    for (let i = 0; i <= n; i++) { const val = nice(ln[0] + i * (ln[2] || 1)); out += Ln(X(val), y - (i % every ? 12 : 20), X(val), y + (i % every ? 12 : 20), 4); if (i % every === 0 && c.labels !== 'none' && (c.labels !== 'ends' || i === 0 || i === n)) out += T(X(val), y + 46, 28, String(val).replace('-', '−')); }
    (c.pts || []).forEach((p) => { out += '<circle cx="' + nice(X(p[0])) + '" cy="' + y + '" r="13" fill="' + C.orange + '" stroke="' + C.forest + '" stroke-width="5"/>' + (p[1] != null ? T(X(p[0]), y - 44, 30, p[1]) : ''); });
    (v || []).forEach((val) => { if (c.live) out += T(X(val), y - 46, 44, c.icon || '📍'); });
    return svg(W, H, out);
  } };
  // a row of pictures split into equal groups: dials are groups and how many in each
  VIEWS.groups = { h: 34, draw(v, c, W, H, live) {
    const g = Math.max(0, v[0]), each = v.length > 1 ? v[1] : (c.each || 1); if (!g) return svg(W, H, '');
    const gw = Math.min((W - (live ? 110 : 0)) / g, 260), cols = Math.ceil(Math.sqrt(Math.max(each, 1))), rows = Math.ceil(Math.max(each, 1) / cols), cell = Math.min((gw - 30) / cols, (H - 40) / rows, 80); let out = '';
    if (live) out += T(W - 58, H / 2, 44, g * each); for (let k = 0; k < g; k++) { const x = (W - (live ? 110 : 0) - g * gw) / 2 + k * gw; out += R(x + 8, 12, gw - 16, H - 24, C.white, 'rx="24" stroke="' + C.forest + '" stroke-width="4"'); for (let i = 0; i < each; i++) out += T(x + gw / 2 + ((i % cols) - (cols - 1) / 2) * cell, H / 2 + (Math.floor(i / cols) - (rows - 1) / 2) * cell, nice(cell * 0.74), c.icon || '🟡'); }
    return svg(W, H, out);
  } };

  // sticks and clay: a shape with as many sticks as the first dial, and clay balls on as many corners as the second
  VIEWS.ngon = { h: 40, draw(v, c, W, H) {
    const n = Math.max(1, v[0]), balls = v.length > 1 ? v[1] : n, cx = W / 2, cy = H / 2 + (n === 3 ? 26 : 0), r = Math.min(W, H) / 2 - 44, stick = '#b9793d'; let out = '', P = [];
    if (n === 1) P = [[cx - r, cy], [cx + r, cy]]; else if (n === 2) P = [[cx - r, cy - r * 0.5], [cx, cy + r * 0.5], [cx + r, cy - r * 0.5]];
    else P = range(n).map((i) => { const a = -Math.PI / 2 + (n % 2 ? 0 : Math.PI / n) + i * 2 * Math.PI / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
    if (n >= 3) out += '<polygon points="' + P.map((q) => nice(q[0]) + ',' + nice(q[1])).join(' ') + '" fill="' + C.sun + '" opacity=".45"/>';
    for (let i = 0; i < (n >= 3 ? n : P.length - 1); i++) { const a = P[i], b = P[(i + 1) % P.length]; out += Ln(a[0], a[1], b[0], b[1], 16, stick); }
    P.slice(0, n >= 3 ? n : P.length).forEach((q, i) => { if (i < balls) out += '<circle cx="' + nice(q[0]) + '" cy="' + nice(q[1]) + '" r="20" fill="' + C.orange + '" stroke="' + C.forest + '" stroke-width="5"/>'; });
    return svg(W, H, out);
  } };
  // an outline to fill with blocks: the dial says how many blocks are placed
  const SQ3 = 0.866, PIECES = {
    hex: range(6).map((k) => [[1, SQ3], [1 + Math.cos(k * Math.PI / 3), SQ3 + Math.sin(k * Math.PI / 3)], [1 + Math.cos((k + 1) * Math.PI / 3), SQ3 + Math.sin((k + 1) * Math.PI / 3)]]),
    rhombus: [[[0.5, 0], [0, SQ3], [1, SQ3]], [[0.5, 0], [1, SQ3], [1.5, 0]]],
    trapezoid: [[[0, SQ3], [1, SQ3], [0.5, 0]], [[0.5, 0], [1, SQ3], [1.5, 0]], [[1, SQ3], [2, SQ3], [1.5, 0]]],
    bigtri: [[[0, 2 * SQ3], [1, 2 * SQ3], [0.5, SQ3]], [[0.5, SQ3], [1, 2 * SQ3], [1.5, SQ3]], [[1, 2 * SQ3], [2, 2 * SQ3], [1.5, SQ3]], [[0.5, SQ3], [1.5, SQ3], [1, 0]]],
    square: [[[0, 0], [1, 0], [0, 1]], [[1, 0], [1, 1], [0, 1]]],
    rect: [[[0, 0], [1, 0], [1, 1], [0, 1]], [[1, 0], [2, 0], [2, 1], [1, 1]]],
    bigsquare: [[[0, 0], [1, 0], [1, 1], [0, 1]], [[1, 0], [2, 0], [2, 1], [1, 1]], [[0, 1], [1, 1], [1, 2], [0, 2]], [[1, 1], [2, 1], [2, 2], [1, 2]]],
  };
  VIEWS.fillshape = { h: 40, draw(v, c, W, H) {
    const gm = /^grid:(\d+)x(\d+)$/.exec(String(c.shape || '')), parts = gm ? [].concat.apply([], range(+gm[2]).map((r) => range(+gm[1]).map((q) => [[q, r], [q + 1, r], [q + 1, r + 1], [q, r + 1]]))) : (PIECES[c.shape] || PIECES.hex), all = [].concat.apply([], parts), xs = all.map((q) => q[0]), ys = all.map((q) => q[1]), x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys), bw = Math.max.apply(null, xs) - x0, bh = Math.max.apply(null, ys) - y0;
    const k = Math.min((W - 300) / bw, (H - 60) / bh), ox = (W - 150 - bw * k) / 2, oy = (H - bh * k) / 2, pt = (q) => nice(ox + (q[0] - x0) * k) + ',' + nice(oy + (q[1] - y0) * k), cols = [C.orange, C.sky, C.lime, C.berry, C.sun, C.coral], n = Math.max(0, v[0]); let out = '';
    parts.forEach((poly, i) => { out += '<polygon points="' + poly.map(pt).join(' ') + '" fill="' + (i < n ? cols[i % cols.length] : C.white) + '" stroke="' + C.forest + '" stroke-width="' + (i < n ? 5 : 3) + '" ' + (i < n ? '' : 'stroke-dasharray="10 10"') + ' stroke-linejoin="round"/>'; });
    if (n > parts.length) out += T(W - 110, H / 2, 34, '+' + (n - parts.length) + ' extra');
    return svg(W, H, out);
  } };
  // coins drawn by look: list 'p n d q', names under each, values on the coins if asked
  VIEWS.coins = { h: 28, draw(v, c, W, H) {
    const kinds = { p: [19, '#c9813f', '1¢'], n: [21.2, '#c3c9cf', '5¢'], d: [17.9, '#dfe3e7', '10¢'], q: [24.3, '#c3c9cf', '25¢'] }, list = toks(c.list), names = toks(c.names), k = Math.min((H - 70) / 24.3, (W - 60) / (list.length * 30)) , gap = (W - 60) / list.length; let out = '';
    list.forEach((code, i) => { const coin = kinds[code] || kinds.p, x = 30 + gap * (i + 0.5), y = (H - 44) / 2 + 4, r = coin[0] * k / 2; out += '<circle cx="' + nice(x) + '" cy="' + nice(y) + '" r="' + nice(r) + '" fill="' + coin[1] + '" stroke="' + C.forest + '" stroke-width="5"/><circle cx="' + nice(x) + '" cy="' + nice(y) + '" r="' + nice(r * 0.8) + '" fill="none" stroke="rgba(5,74,41,.35)" stroke-width="3"/>' + (c.values ? T(x, y, nice(r * 0.6), coin[2]) : '') + (names[i] ? T(x, H - 24, 30, names[i]) : ''); });
    return svg(W, H, out);
  } };

  // measuring with units laid end to end: an object `len` units long, and as many units as the dial (or `sizes` for a still picture)
  VIEWS.units = { h: 30, draw(v, c, W, H) {
    const len = c.len || 5, sizes = c.ruler ? [] : c.sizes || range(Math.max(0, v[0] || 0)).map(() => c.size || 1), span = Math.max(len, sizes.reduce((a, b) => a + b, 0) + (c.gaps || 0) * Math.max(0, sizes.length - 1), c.span || 0) + 0.6, u = (W - 60) / span, x0 = 30; let out = '', x = x0;
    out += R(x0, 34, len * u, 70, C[c.color] || C.sun, 'rx="18" stroke="' + C.forest + '" stroke-width="5"') + (c.icon ? T(x0 + len * u / 2, 70, 52, c.icon) : '');
    sizes.forEach((sz, i) => { out += R(x + 3, 150, sz * u - 6, 56, i % 2 ? C.sky : C.orange, 'rx="14" stroke="' + C.forest + '" stroke-width="4"'); x += sz * u + (c.gaps || 0) * u; });
    if (c.ruler) { const tick = c.tick || 0.5, top = 132; out += R(x0 - 22, top, (span - 0.2) * u + 44, 110, '#fff3c4', 'rx="10" stroke="' + C.forest + '" stroke-width="4"'); for (let t = 0; t <= span - 0.4 + 1e-9; t += tick) { const whole = near(Math.round(t), t), half = near(Math.round(t * 2), t * 2); out += Ln(x0 + t * u, top, x0 + t * u, top + (whole ? 46 : half ? 32 : 20), whole ? 4 : 3); if (whole) out += T(x0 + t * u, top + 76, 30, Math.round(t)); } if (v && v.length) out += T(x0 + v[0] * u, top - 20, 44, '🔻'); out += Ln(x0 + len * u, 30, x0 + len * u, top, 3, C.forest, 'stroke-dasharray="8 8"'); return svg(W, H, out); }
    out += Ln(x0, 120, x0, 226, 3, C.forest, 'stroke-dasharray="8 8"') + Ln(x0 + len * u, 120, x0 + len * u, 226, 3, C.forest, 'stroke-dasharray="8 8"');
    return svg(W, H, out);
  } };

  // a tape (bar) diagram: two rows of segments on one scale. A segment is a number, or 'x' for the first dial, 'y' for the second.
  VIEWS.tape = { h: 34, draw(v, c, W, H, live) {
    const val = (q) => q === 'x' ? v[0] : q === 'y' ? v[1] : q, rows = [c.top || [], c.rep ? range(Math.max(0, Math.min(14, Math.round(v[0] || 0)))).map(() => c.rep) : (c.bottom || [])], sums = rows.map((r) => r.reduce((a, q) => a + Math.max(0, val(q)), 0)), span = Math.max(c.cap || 0, sums[0], sums[1], 1), k = (W - 60) / span, names = c.names || []; let out = '';
    rows.forEach((r, ri) => { let x = 30; const y = 40 + ri * 130, cols = ri ? [C.orange, C.lime, C.berry] : [C.sky, C.sun, C.mint];
      r.forEach((q, i) => { const n = Math.max(0, val(q)), w = n * k, unknown = q === 'x' || q === 'y'; if (w <= 0) return; out += R(x, y, w, 76, unknown ? C.white : cols[i % cols.length], 'rx="10" stroke="' + C.forest + '" stroke-width="5" ' + (unknown ? 'stroke-dasharray="14 10"' : '')); const lab = String(unknown ? (live || c.show ? n : '?') : (c.hide && c.hide[ri] && c.hide[ri][i] ? '?' : n)), fz = Math.min(34, (w - 10) / (lab.length * 0.62)); if (fz >= 17) out += T(x + w / 2, y + 38, nice(fz), lab); x += w; });
      if (names[ri]) out += T(30 + em(String(names[ri])) * 13, y - 20, 26, names[ri]); });
    return svg(W, H, out);
  } };

  function drawView(stage, box, cfg, live, vals, names) {
    const view = VIEWS[cfg.type]; if (!view) fail('view', 'unknown view "' + cfg.type + '"');
    const el = stage.add('<div></div>', { x: box.x, y: box.y, w: box.w, h: box.h, z: 2 }); el.className = 'skp-view' + (cfg.type === 'text' || cfg.type === 'table' ? ' bare' : '');
    const c = names ? Object.assign({ names: names }, cfg) : cfg, W = Math.round(box.w * 10), H = Math.round(box.h * 10);
    const paint = (v) => { el.innerHTML = view.draw(v, c, W, H, live); };
    paint(vals || cfg.v || []); return paint;
  }
  const viewCfg = (v) => v == null ? null : typeof v === 'string' ? { type: v } : v;
  const viewH = (cfg) => cfg.h || (VIEWS[cfg.type] ? VIEWS[cfg.type].h : 30) + (cfg.type === 'table' ? Math.max(0, ((cfg.rows || []).length - 2) * 9) : 0);

  // the top of a round: the cast of the little world, then an optional picture, figure and note card
  function headSize(o, bare) {
    const parts = {}; let h = 0;
    const cast = bare || o.cast === '' || o.cast === false || o.kind === 'type' ? [] : toks(o.cast).filter(isIcon);
    if (o.pic != null) { const size = o.picSize || 7.5, lines = Math.max(1, Math.ceil(em(String(o.pic)) * size * 1.05 / 88)); parts.pic = { size: size, h: lines * size * 1.3 + 1 }; h += parts.pic.h + 1; }
    if (o.fig) { const cfg = viewCfg(o.fig); if (!VIEWS[cfg.type]) fail('fig', 'unknown figure "' + cfg.type + '"'); parts.fig = { cfg: cfg, h: viewH(cfg), w: cfg.w || (VIEWS[cfg.type].w || 80) }; h += parts.fig.h + 1.5; }
    if (o.read != null) { const text = String(o.read), rows = text.split(' / '), size = o.readSize || (em(text) > 120 ? 3.7 : em(text) > 70 ? 4.1 : em(text) > 26 ? 4.7 : 6), lines = rows.reduce((a, r) => a + estLines(r, 90, size), 0); parts.read = { size: size, rows: rows, h: lines * size * 1.3 + 3.6 + (o.readTitle ? size * 1.5 : 0) }; h += parts.read.h + 1.5; }
    if (o.q != null) { const text = String(o.q), hero = cast.length && !parts.read ? cast[0] : null, w = hero ? 80 : 92, size = o.qSize || (em(text) > 80 ? 3.7 : em(text) <= 9 ? 7 : 4.3), lines = estLines(text, w - 6, size); parts.q = { size: size, w: w, hero: hero, h: Math.max(hero ? 10.5 : 0, lines * size * 1.2 + 3.4) }; h += parts.q.h + 1.5; }
    else if (cast.length && !parts.pic && !parts.fig && !parts.read) { parts.cast = { list: cast.slice(0, 6), h: 11 }; h += 11.5; }
    return { h: h, parts: parts };
  }
  function drawHead(stage, o, head) {
    let y = 2; const p = head.parts;
    if (p.cast) { const n = p.cast.list.length; p.cast.list.forEach((icon, i) => stage.sprite({ id: i ? 'cast' + i : 'hero', emoji: icon, size: i ? 6.6 : 9, x: i ? 26 + (i - 1) * (66 / Math.max(1, n - 2)) + (n === 2 ? 33 : 0) : 9, y: y + (i ? 5.2 + (i % 2) * 1.6 : 5.6), float: !i, z: 3 })); y += 11.5; }
    if (p.pic) { stage.label({ id: 'pic', text: String(o.pic), x: 50, y: y + p.pic.h / 2, w: 94, size: p.pic.size }); y += p.pic.h + 1; }
    if (p.fig) { drawView(stage, { x: 50 - p.fig.w / 2, y: y, w: p.fig.w, h: p.fig.h }, p.fig.cfg, p.fig.cfg.live === true); y += p.fig.h + 1.5; }
    if (p.read) { const el = stage.add('<div class="skp-page" style="font-size:' + p.read.size + 'cqw">' + (o.readTitle ? '<b>' + rich(o.readTitle) + '</b>' : '') + p.read.rows.map((r) => '<span>' + rich(r) + '</span>').join('') + '</div>', { x: 3, y: y, w: 94, h: p.read.h, z: 2 }); el.style.pointerEvents = 'none'; y += p.read.h + 1.5; }
    if (p.q) { if (p.q.hero) stage.sprite({ id: 'hero', emoji: p.q.hero, size: 8.6, x: 8, y: y + p.q.h / 2, float: true, z: 3 }); stage.label({ id: 'q', text: String(o.q), x: p.q.hero ? 57 : 50, y: y + p.q.h / 2, w: p.q.w, size: p.q.size, card: true }); y += p.q.h + 1.5; }
    return y;
  }
  // the hero of the world reacts to what just happened
  const cheer = (stage, good) => { const hero = stage.get('hero'); if (hero) { if (good) hero.pop(); else hero.shake(); } };

  // ---------------------------------------------------------------- patterns
  const KINDS = {};

  // SORT: drag each thing into the bin where it belongs
  KINDS.sort = function (o, solo, y0) {
    const bins = toks(o.bins), groups = (o.items || []).map(toks);
    if (bins.length < 2 || bins.length > 4 || groups.length !== bins.length) fail('sort', 'give 2 to 4 bins and one list of items for each');
    let items = []; groups.forEach((g, b) => g.forEach((t) => items.push({ t: t, b: b })));
    if (items.length < 3) fail('sort', 'give at least 3 things to sort');
    items = order(items, o, solo); items.forEach((it, i) => { it.id = 't' + (i + 1); });
    const n = bins.length, binW = (94 - 2 * (n - 1)) / n, cardW = Math.min(o.cardW || 44, binW - 4.4), opt = { cardW: cardW, maxW: Math.min(40, binW - 4), fs: o.fs, figW: o.figW };
    const sizes = items.map((it) => tileSize(it.t, opt)), beltH = flowH(sizes, 90.8, 1.6) + 4.4;
    const big = sizes.slice().sort((a, b) => b.h * b.w - a.h * a.w).slice(0, Math.ceil(items.length * (n === 2 ? 0.7 : 0.6)));
    const binH = Math.max(22, flowH(big, binW - 3.4, 1) + 4.4), yb = y0 + beltH + 8.5, binId = (b) => 'bin' + (b + 1);
    const colors = o.colors ? toks(o.colors) : ['orange', 'sky', 'lime', 'berry'];
    const place = (over) => items.map((it) => ({ drag: it.id, to: binId(over && over[it.id] != null ? over[it.id] : it.b) }));
    return {
      height: yb + binH + 3,
      setup(stage) {
        stage.zone({ id: 'belt', x: 3, y: y0, w: 94, h: beltH, look: o.look || 'cloud', label: 'Things to sort', showLabel: false, layout: 'flow', gap: 1.6, onDrop: (sp) => sp.badge(null) });
        bins.forEach((name, b) => stage.zone({ id: binId(b), x: 3 + b * (binW + 2), y: yb, w: binW, h: binH, look: o.binLook || 'tray', color: colors[b % colors.length], label: name, labelAt: 'top', layout: 'flow', gap: 1,
          onDrop: (sp) => { if (solo) return; const right = sp.data.b === b; sp.badge(right ? '✓' : '?'); if (!right) sp.shake(); cheer(stage, right); } }));
        items.forEach((it) => tile(stage, Object.assign({ id: it.id, t: it.t, zone: 'belt', drag: true, kind: 'item', data: { b: it.b } }, opt)));
      },
      ok: (stage) => items.every((it) => stage.get(it.id).zone === binId(it.b)),
      steps: () => place(),
      trap(what) {
        if (!isArr(what)) fail('sort', 'a trap is [item, bin]');
        const b = typeof what[1] === 'number' ? what[1] : bins.indexOf(String(what[1])), it = items.find((x) => x.t === String(what[0]) && x.b !== b);
        if (!it || b < 0 || b >= n) fail('sort', 'trap item "' + what[0] + '" or its bin was not found');
        return { when: (stage) => stage.get(it.id).zone === binId(b), steps: () => place({ [it.id]: b }) };
      },
    };
  };

  // ROW: build a row in the right order from tiles (spell a word, order numbers, order the steps)
  KINDS.row = function (o, solo, y0) {
    const want = toks(o.seq), extra = toks(o.extra), seqs = [want].concat((o.also || []).map(toks));
    if (want.length < 2) fail('row', 'the row needs at least 2 tiles');
    let tiles = order(want.concat(extra).map((t) => ({ t: t })), o, solo);
    if (same(tiles.map((x) => x.t).slice(0, want.length), want)) tiles.push(tiles.shift());
    tiles.forEach((x, i) => { x.id = 't' + (i + 1); });
    const trapSeq = (v) => v === 'reverse' ? want.slice().reverse() : toks(v);
    const longest = Math.max.apply(null, seqs.concat(['trap', 'trap2', 'trap3'].filter((k) => o[k] != null).map((k) => trapSeq(o[k]))).map((s) => s.length));
    const short = tiles.every((x) => isIcon(x.t) || isFig(x.t) || em(x.t) <= 2.6), opt = { fs: o.fs || (short ? 6 : 4.4), cardW: o.cardW || 88, maxW: 46, figW: o.figW };
    const sizes = tiles.map((x) => tileSize(x.t, opt)), maxW = Math.max.apply(null, sizes.map((s) => s.w)), maxH = Math.max.apply(null, sizes.map((s) => s.h));
    const nSlots = o.slots || longest, slotW = maxW + 2.4, slots = o.mode ? o.mode === 'slots' : (short && nSlots * slotW + (nSlots - 1) <= 94), labels = toks(o.labels);
    const areaH = slots ? maxH + 3.4 + (labels.length ? 6 : 0) : Math.max(14, flowH(sizes, 90.8, 1.6) + 5), bankY = y0 + areaH + 5, bankH = flowH(sizes, 90.8, 1.6) + 4.6;
    const x0 = 50 - (nSlots * slotW + (nSlots - 1)) / 2;
    const now = (stage) => { if (!slots) return stage.get('strip').sprites.map((sp) => sp.data.t); const out = range(nSlots).map((i) => { const sp = stage.get('s' + (i + 1)).sprites[0]; return sp ? sp.data.t : null; }); while (out.length && out[out.length - 1] == null) out.pop(); return out; };
    const stepsFor = (seq) => { const used = {}; return seq.map((t, i) => { const x = tiles.find((y) => y.t === t && !used[y.id]); if (!x) fail('row', 'there is no tile "' + t + '"'); used[x.id] = 1; return slots ? { drag: x.id, to: 's' + (i + 1) } : { drag: x.id, to: 'strip', at: [0.985, 0.985] }; }); };
    seqs.forEach(stepsFor);
    return {
      height: bankY + bankH + 3,
      setup(stage) {
        if (slots) range(nSlots).forEach((i) => { stage.zone({ id: 's' + (i + 1), x: x0 + i * (slotW + 1), y: y0, w: slotW, h: maxH + 3.4, look: 'slot', label: 'Place ' + (i + 1), showLabel: false, layout: 'grid', cols: 1, rows: 1, capacity: 1, swap: true }); if (labels[i]) stage.label({ text: labels[i], x: x0 + i * (slotW + 1) + slotW / 2, y: y0 + maxH + 6.6, size: 3 }); });
        else stage.zone({ id: 'strip', x: 3, y: y0, w: 94, h: areaH, look: 'slot', label: 'Build it here', showLabel: false, layout: 'flow', gap: 1.6 });
        stage.zone({ id: 'bank', x: 3, y: bankY, w: 94, h: bankH, look: o.look || 'cloud', label: 'Tiles', showLabel: false, layout: 'flow', gap: 1.6 });
        tiles.forEach((x) => tile(stage, Object.assign({ id: x.id, t: x.t, zone: 'bank', drag: true, kind: 'tile' }, opt)));
        let good = 0; if (!solo) stage.on('change', () => { let g = 0; tiles.forEach((x) => stage.get(x.id).badge(null)); if (slots) range(nSlots).forEach((i) => { const sp = stage.get('s' + (i + 1)).sprites[0]; if (sp && sp.data.t === want[i]) { sp.badge('✓'); g += 1; } }); else stage.get('strip').sprites.forEach((sp, i) => { if (sp.data.t === want[i]) { sp.badge('✓'); g += 1; } }); if (g !== good) cheer(stage, g > good); good = g; });
      },
      ok: (stage) => { const cur = now(stage); return seqs.some((s) => same(cur, s)); },
      steps: () => stepsFor(want),
      trap(what) { const seq = trapSeq(what); if (seqs.some((s) => same(s, seq))) fail('row', 'a trap cannot be the answer'); stepsFor(seq); return { when: (stage) => same(now(stage), seq), steps: () => stepsFor(seq) }; },
    };
  };

  // FILL: drag a tile into each open place (finish the sentence, match the pair, complete the equation)
  KINDS.fill = function (o, solo, y0) {
    const rows = (o.rows || []).map((r) => ({ p: String(r[0]), a: [].concat(r[1]).map(String) }));
    if (!rows.length || rows.length > 5) fail('fill', 'give 1 to 5 rows');
    let tiles = order(rows.map((r) => ({ t: r.a[0] })).concat(toks(o.extra).map((t) => ({ t: t }))), o, solo);
    if (tiles.length < 3) fail('fill', 'give at least 3 tiles so there is a real choice');
    tiles.forEach((x, i) => { x.id = 't' + (i + 1); });
    const opt = { cardW: o.cardW || 44, maxW: 44, fs: o.fs, figW: o.figW }, sizes = tiles.map((x) => tileSize(x.t, opt)), tw = Math.max.apply(null, sizes.map((s) => s.w)), th = Math.max.apply(null, sizes.map((s) => s.h));
    const n = rows.length, colW = 94 / n, slotH = th + 3.4;
    const figP = rows.some((r) => isFig(r.p)), top = figP ? 23 : 16;
    const psize = o.pSize || 3.9, geo = []; let y = y0;
    // short prompts with longer answers sit side by side too: a narrow prompt and a wide slot
    const shortP = rows.every((r) => !isFig(r.p) && em(r.p) * psize <= 44);
    const mode = o.layout || (n >= 2 && rows.every((r) => isIcon(r.p) || isFig(r.p) || em(r.p) <= 3.4) && colW - 2 >= tw + 2.4 ? 'cols' : tw <= 27.5 ? 'side' : tw <= 54 && shortP ? 'wide' : 'stack');
    if (mode === 'cols') { rows.forEach((r, i) => geo.push({ px: 3 + i * colW + colW / 2, py: y0 + top / 2 - 0.5, sx: 3 + i * colW + 1, sy: y0 + top, sw: colW - 2 })); y = y0 + top + slotH; }
    else rows.forEach((r) => {
      const pw = mode === 'side' ? 60 : mode === 'wide' ? 34 : 92, ps = /[A-Za-z0-9]/.test(r.p) ? psize : 6.4, ph = isFig(r.p) ? 15 : estLines(r.p, pw - 2, ps) * ps * 1.2 + 3.4;
      if (mode === 'side' || mode === 'wide') { const rh = Math.max(ph, slotH); geo.push({ px: 3 + pw / 2, py: y + rh / 2, pw: pw, ps: ps, sx: mode === 'side' ? 65 : 39, sy: y + (rh - slotH) / 2, sw: mode === 'side' ? 32 : 58 }); y += rh + 2.2; }
      else { const sw = Math.min(94, tw + 5); geo.push({ px: 50, py: y + ph / 2, pw: pw, ps: ps, sx: 50 - sw / 2, sy: y + ph + 1, sw: sw }); y += ph + slotH + 3.4; }
    });
    const bankY = y + 3, bankH = flowH(sizes, 90.8, 1.6) + 4.6, at = (stage, i) => { const sp = stage.get('slot' + (i + 1)).sprites[0]; return sp ? sp.data.t : null; };
    const stepsFor = (over) => { const used = {}, out = [], take = (t) => { const x = tiles.find((q) => q.t === t && !used[q.id]); if (x) used[x.id] = 1; return x; };
      rows.forEach((r, i) => { if (over && over[i] != null) { const x = take(over[i]); if (!x) fail('fill', 'there is no tile "' + over[i] + '"'); out.push({ drag: x.id, to: 'slot' + (i + 1) }); } });
      rows.forEach((r, i) => { if (over && over[i] != null) return; const x = take(r.a[0]); if (x) out.push({ drag: x.id, to: 'slot' + (i + 1) }); });
      return out; };
    return {
      height: bankY + bankH + 3,
      setup(stage) {
        rows.forEach((r, i) => {
          const g = geo[i];
          if (mode === 'cols') { if (isFig(r.p)) stage.sprite({ id: 'p' + (i + 1), html: mini(r.p), w: 20, h: 20, x: g.px, y: g.py, label: 'picture ' + (i + 1) }); else if (isIcon(r.p)) stage.sprite({ id: 'p' + (i + 1), emoji: r.p, size: 11, x: g.px, y: g.py }); else stage.label({ id: 'p' + (i + 1), text: r.p, x: g.px, y: g.py, size: 6, card: true }); }
          else if (isFig(r.p)) stage.sprite({ id: 'p' + (i + 1), html: mini(r.p), w: 14, h: 14, x: g.px, y: g.py, label: 'picture ' + (i + 1) });
          else stage.label({ id: 'p' + (i + 1), text: r.p, x: g.px, y: g.py, w: g.pw, size: g.ps, card: true });
          stage.zone({ id: 'slot' + (i + 1), x: g.sx, y: g.sy, w: g.sw, h: slotH, look: 'slot', label: 'Place ' + (i + 1), showLabel: false, layout: 'grid', cols: 1, rows: 1, capacity: 1, swap: true });
        });
        stage.zone({ id: 'bank', x: 3, y: bankY, w: 94, h: bankH, look: o.look || 'cloud', label: 'Tiles', showLabel: false, layout: 'flow', gap: 1.6 });
        tiles.forEach((x) => tile(stage, Object.assign({ id: x.id, t: x.t, zone: 'bank', drag: true, kind: 'tile' }, opt)));
        let good = 0; stage.on('change', () => {
          let g = 0; tiles.forEach((x) => stage.get(x.id).badge(null));
          rows.forEach((r, i) => { const t = at(stage, i); if (mode !== 'cols' && r.p.indexOf('___') >= 0) stage.get('p' + (i + 1)).set(r.p.replace('___', t == null ? '___' : t)); if (!solo && t != null && r.a.indexOf(t) >= 0) { stage.get('slot' + (i + 1)).sprites[0].badge('✓'); g += 1; } });
          if (!solo && g !== good) cheer(stage, g > good); good = g;
        });
      },
      ok: (stage) => rows.every((r, i) => r.a.indexOf(at(stage, i)) >= 0),
      steps: () => stepsFor(),
      trap(what) {
        if (!isArr(what)) fail('fill', 'a trap is [row number from 0, tile]');
        const i = what[0], t = String(what[1]); if (!rows[i] || rows[i].a.indexOf(t) >= 0) fail('fill', 'trap row ' + i + ' cannot take "' + t + '"');
        stepsFor({ [i]: t });
        return { when: (stage) => at(stage, i) === t, steps: () => stepsFor({ [i]: t }) };
      },
    };
  };

  // PICK: tap every one that fits (and leave the rest)
  KINDS.pick = function (o, solo, y0) {
    const marked = o.mark != null ? (isArr(o.mark) ? o.mark.map(String) : toks(o.mark)).map((w) => w.charAt(0) === '*' ? { t: w.replace(/^\*|\*$/g, ''), y: true } : { t: w, y: false }) : null;
    const yes = marked ? marked.filter((x) => x.y).map((x) => x.t) : toks(o.yes), no = marked ? marked.filter((x) => !x.y).map((x) => x.t) : toks(o.no);
    if (!yes.length || yes.length + no.length < 4) fail('pick', 'give at least 4 things, with at least one that fits');
    if (solo && yes.length === 1 && yes.length + no.length < 6) fail('pick', 'one right answer among fewer than 6 choices is too easy to guess in the last round: add choices, or make two of them fit');
    let items = marked || order(yes.map((t) => ({ t: t, y: true })).concat(no.map((t) => ({ t: t, y: false }))), o, solo);
    items.forEach((x, i) => { x.id = 't' + (i + 1); });
    const opt = { cardW: o.cardW || (items.some((x) => em(x.t) > 30) ? 92 : 45), maxW: 44, fs: o.fs, icon: o.icon || 11, figW: o.figW }, sizes = items.map((x) => tileSize(x.t, opt));
    const fieldH = flowH(sizes, 92, 2.2) + 4, noteH = solo ? 0 : 8, byT = (t) => items.find((x) => x.t === t);
    const on = (stage, x) => !!stage.get(x.id).data.on;
    const taps = (want) => items.filter((x) => want(x)).map((x) => ({ tap: x.id }));
    return {
      height: y0 + fieldH + noteH + 3,
      setup(stage) {
        stage.zone({ id: 'field', x: 2, y: y0, w: 96, h: fieldH, look: 'ghost', label: 'Choices', showLabel: false, layout: 'flow', gap: 2.2, pad: 1 });
        const note = solo ? null : stage.label({ id: 'note', text: 'Found 0 of ' + yes.length, x: 50, y: y0 + fieldH + 4, size: 3.6, card: true });
        items.forEach((x) => tile(stage, Object.assign({ id: x.id, t: x.t, zone: 'field', kind: 'choice', data: { y: x.y },
          tap: (sp) => { sp.data.on = !sp.data.on; sp.el.classList.toggle('skp-on', sp.data.on); sp.badge(sp.data.on ? '✓' : null); if (!solo && sp.data.on) { if (!x.y) sp.shake(); cheer(stage, x.y); } if (note) note.set('Found ' + items.filter((q) => q.y && on(stage, q)).length + ' of ' + yes.length); } }, opt)));
      },
      ok: (stage) => items.every((x) => on(stage, x) === x.y),
      steps: () => taps((x) => x.y),
      trap(what) {
        const plus = [], minus = [], one = String(what), list = isArr(what) ? what.map(String) : (byT(one) || (one.charAt(0) === '-' && byT(one.slice(1)))) ? [one] : toks(what); list.forEach((w) => { const neg = w.charAt(0) === '-' && byT(w.slice(1)) && !byT(w), x = byT(neg ? w.slice(1) : w); if (!x) fail('pick', 'trap "' + w + '" is not one of the choices'); (neg ? minus : plus).push(x); });
        if (plus.some((x) => x.y) || minus.some((x) => !x.y)) fail('pick', 'a trap adds one that does not fit, or leaves out (-) one that does');
        const want = (x) => plus.indexOf(x) >= 0 || (x.y && minus.indexOf(x) < 0);
        if (!items.some(want)) fail('pick', 'the trap leaves nothing picked');
        return { when: (stage) => plus.every((x) => on(stage, x)) && (!minus.length || items.every((x) => on(stage, x) === want(x))), steps: () => taps(want) };
      },
    };
  };

  // BUILD: move pieces from the piles to make an amount
  function choose(types, stock, goal, count) {
    const idx = types.map((_, i) => i).sort((a, b) => Math.abs(types[b].v) - Math.abs(types[a].v)), pos = types.every((t) => t.v > 0), out = types.map(() => 0);
    const go = (k, left, used) => {
      if (k === idx.length) return Math.abs(left) < 1e-9 && (count == null || used === count);
      const i = idx[k], v = types[i].v; let top = stock[i]; if (pos) top = Math.min(top, Math.floor(left / v + 1e-9)); if (count != null) top = Math.min(top, count - used);
      for (let n = top; n >= 0; n--) { out[i] = n; if (go(k + 1, left - n * v, used + n)) return true; }
      out[i] = 0; return false;
    };
    return go(0, goal, 0) ? out.slice() : null;
  }
  KINDS.build = function (o, solo, y0) {
    const types = (o.pile || []).map((p) => isArr(p) ? { t: String(p[0]), v: p[1] == null ? 1 : p[1], n: p[2] || 1 } : { t: String(p), v: 1, n: 1 });
    const goals = [].concat(o.goal), names = toks(o.plates), total = types.reduce((a, t) => a + t.n, 0), P = goals.length;
    if (!types.length || types.length > 4 || total > 30 || P < 1 || P > 3 || goals.some((g) => typeof g !== 'number')) fail('build', 'give 1 to 4 piles (30 pieces at most) and 1 to 3 goals');
    const counts = o.count == null ? goals.map(() => null) : [].concat(o.count);
    const opt = { icon: total > 14 ? 8.6 : 10.5, fs: o.fs || 4.4, maxW: 30 }, sz = types.map((t) => tileSize(t.t, opt));
    const avail = 94 - 2 * (types.length - 1), share = types.map((t, i) => Math.max(sz[i].w + 6, Math.min(t.n, 7) * (sz[i].w + 1) + 4)), sumShare = share.reduce((a, b) => a + b, 0);
    const pileW = share.map((s) => sumShare > avail ? avail * s / sumShare : s), fixW = pileW.reduce((a, b) => a + b, 0) + 2 * (types.length - 1), scale = 1;
    const pileH = Math.max.apply(null, types.map((t, i) => flowH(range(t.n).map(() => sz[i]), pileW[i] * scale - 3.4, 1) + 4.4));
    const plateW = (94 - 2 * (P - 1)) / P, all = []; types.forEach((t, i) => range(t.n).forEach(() => all.push(sz[i])));
    const plateH = Math.max(20, flowH(all.slice().sort((a, b) => b.w - a.w).slice(0, Math.ceil(all.length * (P === 1 ? 0.75 : 0.6))), plateW - 3.4, 1) + 4.4), yp = y0 + pileH + 9;
    const fmt = (v) => { if (o.den) { const k = Math.round(v * o.den), neg = k < 0 ? '−' : '', w = Math.floor(Math.abs(k) / o.den), r = Math.abs(k) % o.den; return neg + ((w || !r ? w + (r ? ' ' : '') : '') + (r ? '{' + r + '/' + o.den + '}' : '')); } const t = String(nice(v)).replace('-', '−'); return o.unit ? (String(o.unit).indexOf('#') >= 0 ? String(o.unit).replace('#', t) : t + o.unit) : t; };
    const plan = (gs, cs) => { const stock = types.map((t) => t.n), next = types.map(() => 0), out = [];
      for (let j = 0; j < P; j++) { const pick = choose(types, stock, gs[j], cs[j]); if (!pick) return null; pick.forEach((k, i) => { for (let q = 0; q < k; q++) { out.push({ drag: 'p' + (i + 1) + '_' + (next[i] + 1), to: 'plate' + (j + 1) }); next[i] += 1; } stock[i] -= k; }); }
      return out; };
    const solution = plan(goals, counts); if (!solution || !solution.length) fail('build', 'the piles cannot make the goal ' + goals.join(', '));
    const sums = (stage) => range(P).map((j) => stage.get('plate' + (j + 1)).sum()), cnts = (stage) => range(P).map((j) => stage.get('plate' + (j + 1)).count);
    const hit = (stage, gs, cs) => { const s = sums(stage), c = cnts(stage); return gs.every((g, j) => near(s[j], g) && (cs[j] == null || c[j] === cs[j])); };
    return {
      height: yp + plateH + 3,
      setup(stage) {
        let x = 3 + (94 - fixW) / 2;
        types.forEach((t, i) => { const w = pileW[i] * scale; stage.zone({ id: 'pile' + (i + 1), x: x, y: y0, w: w, h: pileH, look: o.look || 'cloud', label: 'Pile ' + (i + 1), showLabel: false, layout: 'flow', gap: 1, accepts: 'k' + i }); x += w + 2 * scale;
          range(t.n).forEach((k) => { const sp = tile(stage, Object.assign({ id: 'p' + (i + 1) + '_' + (k + 1), t: t.t, zone: 'pile' + (i + 1), drag: true, kind: 'k' + i, value: t.v }, opt)); if (o.badges && isIcon(t.t)) sp.badge(fmt(t.v)); }); });
        range(P).forEach((j) => stage.zone({ id: 'plate' + (j + 1), x: 3 + j * (plateW + 2), y: yp, w: plateW, h: plateH, look: o.plateLook || 'tray', color: ['orange', 'sky', 'lime'][j], label: names[j] || (solo ? 'Goal' : fmt(0)), showLabel: !solo || !!names[j], labelAt: 'top', layout: 'flow', gap: 1 }));
        if (!solo) { const show = () => sums(stage).forEach((s, j) => stage.get('plate' + (j + 1)).setLabel((names[j] ? names[j] + ': ' : '') + (o.show === 'count' ? cnts(stage)[j] : fmt(s)))); stage.on('change', show); show(); }
      },
      ok: (stage) => hit(stage, goals, counts),
      steps: () => solution,
      trap(what) {
        const obj = what && typeof what === 'object' && !isArr(what), gs = obj ? [].concat(what.sum != null ? what.sum : goals) : [].concat(what), cs = obj && what.count != null ? [].concat(what.count) : goals.map(() => null);
        while (gs.length < P) gs.push(goals[gs.length]); while (cs.length < P) cs.push(null);
        const steps = plan(gs, cs); if (!steps || !steps.length) fail('build', 'the piles cannot make the trap ' + gs.join(', '));
        if (gs.every((g, j) => near(g, goals[j])) && cs.every((c, j) => c == null || counts[j] == null || c === counts[j]) && counts.every((c) => c == null)) fail('build', 'a trap cannot be the answer');
        return { when: (stage) => hit(stage, gs, cs), steps: () => steps };
      },
    };
  };

  // DIAL: set one to three dials and watch the picture change
  KINDS.dial = function (o, solo, y0) {
    const dials = (o.dials || []).map((d) => isArr(d) ? { label: d[0], min: d[1], max: d[2], step: d[3] || 1, start: d[4] != null ? d[4] : d[1], unit: d[5], den: d[6] } : Object.assign({ step: 1, start: d.min }, d));
    const mixed = (v, den) => { const k = Math.round(v * den), w = Math.trunc(k / den), r = Math.abs(k % den); return (k < 0 ? '−' : '') + (r ? (Math.abs(w) ? Math.abs(w) + ' ' : '') + r + '/' + den : String(Math.abs(w))); };
    const ans = [].concat(o.ans), alts = [ans].concat((o.also || []).map((a) => [].concat(a))), n = dials.length;
    if (n < 1 || n > 3 || ans.length !== n) fail('dial', 'give 1 to 3 dials and one answer for each');
    dials.forEach((d, i) => { alts.forEach((a) => { if (a[i] < d.min || a[i] > d.max || !near(Math.round((a[i] - d.min) / d.step) * d.step + d.min, a[i])) fail('dial', 'answer ' + a[i] + ' is not on dial ' + (i + 1)); }); if (Math.abs(ans[i] - d.start) / d.step > 60) fail('dial', 'answer is too many steps from the start'); });
    if (alts.some((a) => a.every((v, i) => near(v, dials[i].start)))) fail('dial', 'the dials start on the answer');
    if (dials.reduce((a, d) => a * (Math.round((d.max - d.min) / d.step) + 1), 1) < 5) fail('dial', 'the dials need at least 5 settings between them');
    const cfg = viewCfg(o.view) || { type: 'text', text: n === 1 ? '{0}' : n === 2 ? '{0}  ·  {1}' : '{0}  ·  {1}  ·  {2}' }, vh = viewH(cfg), vw = cfg.w || (VIEWS[cfg.type] && VIEWS[cfg.type].w) || 94;
    const pos = n === 1 ? [[50, 0]] : n === 2 ? [[26, 0], [74, 0]] : [[26, 0], [74, 0], [50, 1]], yd = y0 + vh + 3, rowH = 19, vals = (stage) => range(n).map((i) => stage.get('d' + (i + 1)).value);
    const eq = (cur, a) => a.every((v, i) => near(cur[i], v)), setAll = (a) => a.map((v, i) => ({ set: 'd' + (i + 1), value: v })).filter((s, i) => !near(s.value, dials[i].start));
    return {
      height: yd + (n === 3 ? 2 : 1) * rowH + 2,
      setup(stage) {
        const paint = drawView(stage, { x: 50 - vw / 2, y: y0, w: vw, h: vh }, cfg, !solo, dials.map((d) => d.start), dials.map((d) => d.label));
        dials.forEach((d, i) => { const x = pos[i][0], y = yd + pos[i][1] * rowH; if (d.label) stage.label({ text: d.label, x: x, y: y + 2.4, size: 3.2, card: true });
          stage.stepper({ id: 'd' + (i + 1), x: x, y: y + 11.6, min: d.min, max: d.max, step: d.step, value: d.start, unit: d.unit, format: (o.blind || d.blind) ? () => '↻' : d.den ? (v) => mixed(v, d.den) : d.unit ? null : (v) => String(nice(v)).replace('-', '−') }); });
        stage.on('change', () => paint(vals(stage)));
      },
      ok: (stage) => { const cur = vals(stage); return alts.some((a) => eq(cur, a)); },
      steps: () => setAll(ans),
      trap(what) { const t = [].concat(what); if (t.length !== n || alts.some((a) => eq(t, a))) fail('dial', 'a trap needs one value per dial and cannot be the answer'); const steps = setAll(t); if (!steps.length) fail('dial', 'the dials start on the trap'); return { when: (stage) => eq(vals(stage), t), steps: () => steps }; },
    };
  };

  // LINE: slide the marker along the number line
  KINDS.line = function (o, solo, y0) {
    const L = o.line || [0, 10, 1], min = L[0], max = L[1], step = L[2] || 1, count = Math.round((max - min) / step), ans = [].concat(o.ans), m = ans.length;
    const from = o.from != null ? [].concat(o.from) : ans.map(() => min), onLine = (v) => v >= min - 1e-6 && v <= max + 1e-6 && Math.abs(Math.round((v - min) / step) * step + min - v) < 1e-5;
    if (count < 3 || count > 120 || m < 1 || m > 2 || !ans.every(onLine) || !from.every(onLine)) fail('line', 'the answer must sit on a line of 3 to 120 steps');
    if (ans.every((a, i) => Math.abs(a - from[i]) < 1e-5)) fail('line', 'the marker starts on the answer');
    const kinds = String(o.fmt || '').split(':'), den = +kinds[1] || 0;
    const fmt = (v) => { if (kinds[0] === 'clock') { const t = (+kinds[1] || 12) * 60 + Math.round(v), hh = Math.floor(t / 60) % 12 || 12; return hh + ':' + String(t % 60).padStart(2, '0'); } if (kinds[0] === 'frac' || kinds[0] === 'mixed') { const k = Math.round(v * den), w = Math.trunc(k / den), r = Math.abs(k % den); if (!r) return String(w).replace('-', '−'); return kinds[0] === 'mixed' && w ? String(w).replace('-', '−') + ' {' + r + '/' + den + '}' : '{' + String(k).replace('-', '−') + '/' + den + '}'; } return (o.pre || '') + String(nice(v)).replace('-', '−') + (o.unit || ''); };
    const every = L[3] || [1, 2, 4, 5, 10, 20, 25, 50].find((e) => count / e <= (den ? 8 : 10)) || 50, icons = [o.icon || '📍', o.icon2 || '🚩'], ty = y0 + 17;
    const srt = (list) => o.pair ? list.slice().sort((a, b) => a - b) : list, cur = (stage) => range(m).map((i) => stage.get('m' + (i + 1)).value), eq = (c, a) => { const x = srt(c), y = srt(a); return y.every((v, i) => Math.abs(x[i] - v) < 1e-5); };
    const slides = (a) => a.map((v, i) => ({ slide: 'm' + (i + 1), value: v })).filter((s, i) => Math.abs(s.value - from[i]) > 1e-5);
    return {
      height: ty + 14 + (solo && !o.readout ? 0 : 9) + 3,
      setup(stage) {
        const track = stage.track({ id: 'line', x: 8, y: ty, w: 84, min: min, max: max, step: step, labelEvery: every, labels: o.labels, format: o.labels ? null : (v, i) => i % every ? '' : fmt(v) });
        (o.marks || []).forEach((mk) => { if (isIcon(String(mk[1]))) stage.sprite({ emoji: String(mk[1]), size: 6.5, x: track.at(mk[0]), y: ty - 6 }); else stage.label({ text: String(mk[1]), x: track.at(mk[0]), y: ty - 5.5, size: 3.4, card: true }); });
        range(m).forEach((i) => stage.marker({ id: 'm' + (i + 1), track: track, value: from[i], emoji: icons[i], size: 9.5, dy: -7.5, label: 'Marker ' + (i + 1) }));
        if (!solo || o.readout) { const note = stage.label({ id: 'note', text: '', x: 50, y: ty + 17, size: 4, card: true }), show = () => note.set(cur(stage).map((v, i) => icons[i] + ' ' + fmt(v)).join('     ')); stage.on('change', show); show(); }
      },
      ok: (stage) => eq(cur(stage), ans),
      steps: () => slides(ans),
      trap(what) { const t = [].concat(what); if (t.length !== m || !t.every(onLine) || eq(t, ans)) fail('line', 'a trap must be a different spot on the line'); const steps = slides(t); if (!steps.length) fail('line', 'the marker starts on the trap'); return { when: (stage) => eq(cur(stage), t), steps: () => steps }; },
    };
  };

  // PAINT: fill squares on a grid (an amount, a rectangle, or exact squares)
  KINDS.paint = function (o, solo, y0) {
    const cols = o.grid[0], rows = o.grid[1], pre = o.pre || [], key = (c) => c[0] + ',' + c[1], preSet = {}; pre.forEach((c) => { preSet[key(c)] = 1; });
    const cell = o.cell || Math.max(4.6, Math.min(9, Math.floor((90 / cols - 0.5) * 10) / 10, Math.floor((84 / rows - 0.5) * 10) / 10)), gw = cols * cell + (cols - 1) * 0.5 + 2.6, gh = rows * cell + (rows - 1) * 0.5 + 2.6;
    const free = []; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!preSet[c + ',' + r]) free.push([c, r]);
    const mode = o.cells ? 'cells' : o.rect ? 'rect' : 'need';
    if (mode === 'need' && (typeof o.need !== 'number' || o.need < 1 || o.need > free.length)) fail('paint', 'need must be between 1 and the open squares');
    const block = (d) => { const out = []; for (let r = 0; r < d[1]; r++) for (let c = 0; c < d[0]; c++) out.push([c, r]); return out; };
    const cellsFor = (t) => mode === 'cells' ? t : mode === 'rect' ? block(t[0] <= cols && t[1] <= rows ? t : [t[1], t[0]]) : free.slice(0, t);
    const test = (stage, t) => { const g = stage.get('g'); if (mode === 'need') return g.count - pre.length === t; if (mode === 'rect') { const b = g.rect(); return !!b && ((b.cols === t[0] && b.rows === t[1]) || (!o.strict && b.cols === t[1] && b.rows === t[0])); } return g.count - pre.length === t.length && t.every((c) => g.isOn(c[0], c[1])); };
    const target = mode === 'cells' ? o.cells : mode === 'rect' ? o.rect : o.need;
    if (mode === 'rect' && !((target[0] <= cols && target[1] <= rows) || (target[1] <= cols && target[0] <= rows))) fail('paint', 'the rectangle does not fit the grid');
    return {
      height: y0 + gh + (solo && !o.readout ? 0 : 9) + 3,
      setup(stage) {
        stage.grid({ id: 'g', x: 50, y: y0 + gh / 2, cols: cols, rows: rows, cell: cell, color: o.color || 'orange', emoji: o.icon, filled: pre, locked: pre });
        if (!solo || o.readout) { const note = stage.label({ id: 'note', text: '', x: 50, y: y0 + gh + 5, size: 4, card: true }), show = () => note.set((o.noun || 'Painted') + ': ' + (stage.get('g').count - pre.length)); stage.on('change', show); show(); }
      },
      ok: (stage) => test(stage, target),
      steps: () => [{ paint: 'g', cells: cellsFor(target) }],
      trap(what) { const cells = cellsFor(what); if (!cells.length) fail('paint', 'the trap paints nothing'); if (mode === 'need' ? what === target : mode === 'rect' ? (same(what, target) || (!o.strict && what[0] === target[1] && what[1] === target[0])) : false) fail('paint', 'a trap cannot be the answer'); return { when: (stage) => test(stage, what), steps: () => [{ paint: 'g', cells: cells }] }; },
    };
  };

  // PLOT: tap points on a coordinate grid
  KINDS.plot = function (o, solo, y0) {
    const ax = o.axes || [0, 8, 0, 8], nx = ax[1] - ax[0] + 1, ny = ax[3] - ax[2] + 1;
    if (nx < 3 || nx > 9 || ny < 3 || ny > 9) fail('plot', 'each axis can show 3 to 9 whole numbers');
    const pitch = Math.min(10, 88 / nx), left = 50 - (nx * pitch) / 2 + 2, top = y0 + 1, X = (x) => left + (x - ax[0] + 0.5) * pitch, Y = (y) => top + (ax[3] - y + 0.5) * pitch;
    const id = (p) => 'pt' + (p[0] - ax[0]) + '_' + (p[1] - ax[2]), inside = (p) => p[0] >= ax[0] && p[0] <= ax[1] && p[1] >= ax[2] && p[1] <= ax[3];
    const given = o.given || [], isGiven = (x, y) => given.some((g) => g[0] === x && g[1] === y), ans = o.ans || [], alts = [ans].concat(o.also || []);
    if (!ans.length || !ans.every((p) => inside(p) && !isGiven(p[0], p[1]))) fail('plot', 'every answer point must be on the grid and not already drawn');
    const picked = (stage) => { const out = []; for (let y = ax[2]; y <= ax[3]; y++) for (let x = ax[0]; x <= ax[1]; x++) { const sp = stage.get(id([x, y])); if (sp && sp.data.on) out.push([x, y]); } return out; };
    const match = (stage, pts) => { const cur = picked(stage); return cur.length === pts.length && pts.every((p) => cur.some((q) => q[0] === p[0] && q[1] === p[1])); };
    const gh = ny * pitch + 7;
    return {
      height: top + gh + ((solo && !o.readout) || o.quiet ? 0 : 9) + 3,
      setup(stage) {
        const W = Math.round(nx * pitch * 10), H = Math.round(ny * pitch * 10), u = pitch * 10, px = (x) => (x - ax[0] + 0.5) * u, py = (y) => (ax[3] - y + 0.5) * u; let back = R(0, 0, W, H, C.white, 'rx="26" stroke="' + C.soft + '" stroke-width="4"');
        for (let x = ax[0]; x <= ax[1]; x++) back += Ln(px(x), u * 0.3, px(x), H - u * 0.3, x === 0 ? 6 : 2, x === 0 ? C.forest : C.soft) + T(px(x), ax[2] <= 0 && ax[3] >= 0 && ax[2] !== 0 ? py(0) + 30 : H + 26, 26, String(x).replace('-', '−'));
        for (let y = ax[2]; y <= ax[3]; y++) back += Ln(u * 0.3, py(y), W - u * 0.3, py(y), y === 0 ? 6 : 2, y === 0 ? C.forest : C.soft) + (y !== 0 || ax[0] === 0 ? T(ax[0] <= 0 && ax[1] >= 0 && ax[0] !== 0 ? px(0) - 28 : -26, py(y), 26, String(y).replace('-', '−')) : '');
        (o.segs || []).forEach((s) => { back += Ln(px(s[0]), py(s[1]), px(s[2]), py(s[3]), 6, C.sky); });
        (o.arrows || []).forEach((q, i) => { const x1 = px(q[0]), y1 = py(q[1]), x2 = px(q[2]), y2 = py(q[3]), L = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / L, uy = (y2 - y1) / L, col = [C.sky, C.orange, C.berry][i % 3], bx = x2 - ux * 30, by = y2 - uy * 30; back += Ln(x1, y1, bx, by, 9, col) + '<polygon points="' + nice(x2) + ',' + nice(y2) + ' ' + nice(bx - uy * 15) + ',' + nice(by + ux * 15) + ' ' + nice(bx + uy * 15) + ',' + nice(by - ux * 15) + '" fill="' + col + '" stroke="' + col + '" stroke-width="3" stroke-linejoin="round"/>' + (q[4] ? T((x1 + x2) / 2 - uy * 34, (y1 + y2) / 2 + ux * 34, 28, q[4]) : ''); });
        if (o.axis) { const a0 = String(o.axis[0]), a1 = String(o.axis[1]); back += T(W - em(a0) * 7.5 - 12, py(Math.max(ax[2], Math.min(ax[3], 0))) - 24, 24, a0) + T(px(Math.max(ax[0], Math.min(ax[1], 0))) + em(a1) * 7.5 + 16, 20, 24, a1); }
        (o.curves || []).forEach((g, gi) => { const f = FN[g[0]], q = g.slice(1); if (!f) return; let d = '', pen = false; const n = 140, x0 = ax[0] - 0.45, x1 = ax[1] + 0.45; for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = f(q, x); if (!isFinite(y) || y < ax[2] - 0.45 || y > ax[3] + 0.45) { pen = false; continue; } d += (pen ? ' L ' : ' M ') + nice(px(x)) + ' ' + nice(py(y)); pen = true; } if (d) back += '<path d="' + d + '" fill="none" stroke="' + (gi ? C.orange : C.sky) + '" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>'; });
        given.forEach((g) => { back += g[2] && isIcon(String(g[2])) ? T(px(g[0]), py(g[1]), nice(u * 0.8), g[2]) : '<circle cx="' + px(g[0]) + '" cy="' + py(g[1]) + '" r="16" fill="' + C.sky + '" stroke="' + C.forest + '" stroke-width="5"/>' + (g[2] ? T(px(g[0]) + 34, py(g[1]) - 32, 28, g[2]) : ''); });
        const el = stage.add('<div></div>', { x: left, y: top, w: nx * pitch, h: ny * pitch, z: 1 }); el.style.pointerEvents = 'none'; el.style.overflow = 'visible';
        const draw = () => { const cur = picked(stage); let over = ''; if (o.join && cur.length >= 2) { const mx = cur.reduce((a, q) => a + q[0], 0) / cur.length, my = cur.reduce((a, q) => a + q[1], 0) / cur.length, s = o.join === 'shape' ? cur.slice().sort((a, b) => Math.atan2(a[1] - my, a[0] - mx) - Math.atan2(b[1] - my, b[0] - mx)) : cur.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); for (let i = 0; i + 1 < s.length; i++) over += Ln(px(s[i][0]), py(s[i][1]), px(s[i + 1][0]), py(s[i + 1][1]), 7, C.orange); if (o.join === 'shape' && s.length > 2) over += Ln(px(s[s.length - 1][0]), py(s[s.length - 1][1]), px(s[0][0]), py(s[0][1]), 7, C.orange); } el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:100%;display:block;overflow:visible">' + back + over + '</svg>'; };
        const note = (solo && !o.readout) || o.quiet ? null : stage.label({ id: 'note', text: 'Tap a point', x: 50, y: top + gh + 5, size: 3.8, card: true });
        for (let y = ax[2]; y <= ax[3]; y++) for (let x = ax[0]; x <= ax[1]; x++) { if (isGiven(x, y)) continue;
          stage.sprite({ id: id([x, y]), html: '<div class="skp-dot"></div>', w: pitch, h: pitch, x: X(x), y: Y(y), label: 'Point ' + x + ', ' + y, z: 6,
            tap: (sp) => { sp.data.on = !sp.data.on; sp.el.classList.toggle('skp-on', sp.data.on); draw(); if (note) { const cur = picked(stage); note.set(cur.length ? cur.map((p) => '(' + String(p[0]).replace('-', '−') + ', ' + String(p[1]).replace('-', '−') + ')').join('  ') : 'Tap a point'); } } }); }
        draw();
      },
      ok: (stage) => alts.some((a) => match(stage, a)),
      steps: () => ans.map((p) => ({ tap: id(p) })),
      trap(what) { if (!isArr(what) || !what.length || !what.every((p) => isArr(p) && inside(p) && !isGiven(p[0], p[1]))) fail('plot', 'a trap is a list of points on the grid'); if (alts.some((a) => what.length === a.length && what.every((p) => a.some((q) => q[0] === p[0] && q[1] === p[1])))) fail('plot', 'a trap cannot be the answer'); return { when: (stage) => match(stage, what), steps: () => what.map((p) => ({ tap: id(p) })) }; },
    };
  };

  // TYPE: key in a number and send it
  KINDS.type = function (o, solo, y0) {
    const ans = String(o.ans), also = [ans].concat((o.also || []).map(String)), all = also.concat(['trap', 'trap2', 'trap3'].filter((k) => o[k] != null).map((k) => String(o[k])));
    const keys = all.some((t) => t.indexOf('/') >= 0) ? 'fraction' : all.some((t) => t.indexOf('.') >= 0) ? 'decimal' : null, sign = !!o.signed || all.some((t) => t.charAt(0) === '-'), maxLength = o.maxLength || ((keys ? 7 : 6) + (sign ? 1 : 0));
    const num = (t) => { const p = String(t).split('/'); return p.length === 2 ? Number(p[0]) / Number(p[1]) : Number(t); };
    all.forEach((t) => { if (!/^-?[0-9./]+$/.test(t) || t.length > maxLength || !isFinite(num(t))) fail('type', '"' + t + '" cannot be typed on the keypad'); });
    const cfg = viewCfg(o.view), vh = cfg ? viewH(cfg) : 0, is = (stage, t) => { const kp = stage.get('k'); if (!kp.value) return false; return o.exact ? kp.value === String(t) : near(kp.number, num(t)); };
    return {
      height: y0 + Math.max(sign && keys ? 71 : 60, vh) + 3,
      setup(stage) {
        const kp = stage.keypad({ id: 'k', x: cfg ? 79 : 50, y: y0 + (sign && keys ? 35.5 : 30), keys: keys, sign: sign, prefix: o.pre, suffix: o.unit, maxLength: maxLength, label: 'Number pad' });
        if (cfg) { const paint = drawView(stage, { x: 2, y: y0 + Math.max(0, (60 - vh) / 2), w: 56, h: vh }, cfg, !solo, [0]); stage.on('change', () => paint([isFinite(kp.number) ? kp.number : 0])); }
        else if (o.icon !== '') { stage.sprite({ id: 'pal', emoji: o.icon || '🤖', size: 15, x: 13, y: y0 + 30, float: true }); stage.sprite({ id: 'pal2', emoji: o.icon2 || '✨', size: 9, x: 88, y: y0 + 14 }); }
      },
      ok: (stage) => also.some((t) => is(stage, t)),
      steps: () => [{ type: 'k', text: ans }],
      trap(what) { const t = String(what); if (also.some((a) => o.exact ? a === t : near(num(a), num(t)))) fail('type', 'a trap cannot be the answer'); return { when: (stage) => is(stage, t), steps: () => [{ type: 'k', text: t }] }; },
      onWin(stage) { const pal = stage.get('pal'); if (pal) pal.spin(); },
    };
  };

  // ------------------------------------------------------------- the builder
  const GAME_KEYS = ['title', 'emoji', 'premise', 'outro', 'rounds', 'finale'];
  function makeRound(o, phase, index) {
    const solo = phase === 'solo', make = KINDS[o.kind];
    if (!make) fail('game', 'unknown kind "' + o.kind + '"');
    let head = headSize(o), p = make(o, solo, 2 + head.h); const mistakes = [];
    if (p.height > 130.5 && (head.parts.cast || (head.parts.q && head.parts.q.hero))) { head = headSize(o, true); p = make(o, solo, 2 + head.h); }
    // the last round shuffles its pieces, and a shuffle can wrap onto one more line: deal again rather than give up
    for (let again = 0; solo && p.height > 130.5 && again < 12 && !(S.play && S.play.strict); again++) p = make(o, solo, 2 + head.h);
    if (p.height > 130.5) fail(o.kind, 'round ' + (index + 1) + ' is too tall for the stage (' + Math.round(p.height) + ' of 130). Use fewer or shorter pieces.');
    ['', '2', '3'].forEach((n) => {
      const what = o['trap' + n]; if (what == null) return;
      const m = p.trap(what), tag = String(o['tag' + n] || (o.tag || 'mix_up') + (n ? '_' + n : ''));
      mistakes.push({ tag: tag, when: (stage) => !p.ok(stage) && m.when(stage), steps: m.steps, say: String(o['why' + n] || [].concat(o.hints || o.hint || [])[0] || 'Not yet. Look again and try something different.') });
    });
    const round = { id: String(o.id || (solo ? 'your-turn' : 'explore-' + (index + 1))), phase: phase, say: String(o.say || ''), action: o.action || 'Check', scene: o.scene, height: Math.max(40, Math.ceil(p.height)),
      setup(stage, sk) { drawHead(stage, o, head); p.setup(stage, sk); },
      check(stage) { if (p.ok(stage)) return true; for (const m of mistakes) if (m.when(stage)) return { ok: false, mistake: m.tag }; return false; },
      solution: (stage) => p.steps(stage), mistakes: mistakes };
    if (!solo) { round.hints = [].concat(o.hints || o.hint || []).map(String).slice(0, 3); if (!round.hints.length) fail('game', 'a guided round needs a hint'); round.win = String(o.win || 'You got it!'); }
    else if (o.win) round.win = String(o.win);
    round.onWin = (stage, sk) => { const hero = stage.get('hero'); if (hero) hero.spin(); if (p.onWin) p.onWin(stage, sk); };
    return round;
  }
  // Sidekick.play(spec) turns a short description into a whole game for Sidekick.game().
  function play(spec) {
    if (!spec || !isArr(spec.rounds) || spec.rounds.length < 3 || spec.rounds.length > 6) fail('game', 'a game has 3 to 6 rounds');
    const shared = {}; Object.keys(spec).forEach((k) => { if (GAME_KEYS.indexOf(k) < 0) shared[k] = spec[k]; });
    if (shared.cast == null && spec.emoji && isIcon(spec.emoji)) shared.cast = spec.emoji;
    const last = spec.rounds.length - 1;
    return { title: spec.title, emoji: spec.emoji, premise: spec.premise, outro: spec.outro, finaleEmoji: spec.finale,
      rounds: spec.rounds.map((r, i) => { let o = Object.assign({}, shared, r); if (isArr(o.alt)) { o = Object.assign(o, S.pick(o.alt)); } delete o.alt; return makeRound(o, i === last ? 'solo' : 'guided', i); }) };
  }
  // One pattern round for a hand-written game: Sidekick.play.round({ kind: 'sort', phase: 'guided', ... })
  play.round = (o) => makeRound(o, o.phase === 'solo' ? 'solo' : 'guided', o.index || 0);
  play.kinds = Object.keys(KINDS); play.views = Object.keys(VIEWS);
  S.play = play;
})();

window.__SK_SLEEK_FONTS = {"400": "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", "500": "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", "600": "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", "700": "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"};
/* Sidekick game shells (kit-1): the core.
   A shell is a whole small game loop, built once and reused for many skills. A game picks a shell and
   supplies only its content: the questions, the right answers and the known slip. The shell supplies the
   world, what the child does, how the world reacts, the rule for winning, a worked solution and the mistakes.

   Sidekick.game(Sidekick.shell({ shell: 'kitchen', ... }))

   Every shell is its own file beside this one. The frame adds this file and only the shell a game names.
   This file holds what the shells share. See KIT.md, "Game shells". */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : globalThis;
  var S = root.Sidekick; if (!S) return;
  var INK = '#054a29', EDGE = '#c9a27c', LINE = '#7d5535', THEME = null;   // THEME is set by a sleek world (look.js)

  var fail = function (shell, text) { throw new Error('shell ' + shell + ': ' + text); };
  var str = function (v) { return String(v == null ? '' : v); };
  var isNum = function (v) { return typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(str(v).trim()); };
  var nice = function (x) { return Number(Number(x).toFixed(6)); };
  // a stable shuffle for guided rounds, so a round looks the same every time it is played
  function mix(list, key) {
    var a = 2166136261, i, out = list.slice();
    for (i = 0; i < key.length; i++) { a ^= key.charCodeAt(i); a = Math.imul(a, 16777619); }
    a >>>= 0;
    var r = function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (i = out.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = out[i]; out[i] = out[j]; out[j] = t; }
    return out;
  }
  // a pill or round button face: yellow when it is the one picked
  var chip = function (on, round) {
    return '<div style="width:100%;height:100%;box-sizing:border-box;border-radius:' + (round ? '50%' : '3cqw') + ';background:' + (on ? '#ffd45c' : '#ffffff') + ';border:.6cqw solid ' + (on ? INK : '#d9d2bd') + ';box-shadow:0 .8cqw 0 ' + (on ? INK : '#d9d2bd') + '"></div>';
  };
  // a tile with words or a number on it: a soft raised key. The look (look.js) styles .lk-key
  var tile = function (text, on, size) { return '<div class="lk-key' + (on ? ' on' : '') + '" style="font-size:' + size + 'cqw"><span>' + text + '</span></div>'; };
  // which of the numbers in `list` add up to `sum`, as their positions, or null
  function subset(list, sum) {
    for (var mask = 1; mask < (1 << list.length); mask++) { var t = 0, pick = [], i; for (i = 0; i < list.length; i++) if (mask & (1 << i)) { t += list[i]; pick.push(i); } if (Math.abs(t - sum) < 1e-9) return pick; }
    return null;
  }

  // clock time is kept as minutes after 12:00, from 0 to 719
  var toMin = function (text) { var m = /^(\d{1,2}):(\d{2})$/.exec(str(text).trim()); if (!m || +m[1] < 1 || +m[1] > 12 || +m[2] > 59) return null; return (+m[1] % 12) * 60 + (+m[2]); };
  var hm = function (mins) { mins = ((Math.round(mins) % 720) + 720) % 720; var h = Math.floor(mins / 60) || 12, m = mins % 60; return h + ':' + (m < 10 ? '0' : '') + m; };
  // a clock face showing `mins`. The short hand creeps between the numbers as the long hand goes round, like a real one.
  function clock(mins, r, rim) {
    var out = '<circle r="' + r + '" fill="' + (rim || INK) + '"/><circle r="' + (r * 0.88).toFixed(2) + '" fill="#fffdf7"/>', i, a, x, y;
    for (i = 0; i < 60; i++) { a = i * 6 * Math.PI / 180; out += '<line x1="' + (Math.sin(a) * r * (i % 5 ? 0.82 : 0.77)).toFixed(2) + '" y1="' + (-Math.cos(a) * r * (i % 5 ? 0.82 : 0.77)).toFixed(2) + '" x2="' + (Math.sin(a) * r * 0.86).toFixed(2) + '" y2="' + (-Math.cos(a) * r * 0.86).toFixed(2) + '" stroke="' + LINE + '" stroke-width="' + (i % 5 ? r * 0.012 : r * 0.03).toFixed(2) + '"/>'; }
    for (i = 1; i <= 12; i++) { a = i * 30 * Math.PI / 180; x = Math.sin(a) * r * 0.64; y = -Math.cos(a) * r * 0.64; out += '<text x="' + x.toFixed(2) + '" y="' + (y + r * 0.075).toFixed(2) + '" text-anchor="middle" font-family="Fredoka,sans-serif" font-weight="600" font-size="' + (r * 0.2).toFixed(2) + '" fill="' + INK + '">' + i + '</text>'; }
    var ha = (mins / 720) * 2 * Math.PI, ma = ((mins % 60) / 60) * 2 * Math.PI;
    out += '<line x1="0" y1="0" x2="' + (Math.sin(ha) * r * 0.42).toFixed(2) + '" y2="' + (-Math.cos(ha) * r * 0.42).toFixed(2) + '" stroke="#d6453c" stroke-width="' + (r * 0.075).toFixed(2) + '" stroke-linecap="round"/>'
      + '<line x1="0" y1="0" x2="' + (Math.sin(ma) * r * 0.72).toFixed(2) + '" y2="' + (-Math.cos(ma) * r * 0.72).toFixed(2) + '" stroke="#3f93d2" stroke-width="' + (r * 0.05).toFixed(2) + '" stroke-linecap="round"/><circle r="' + (r * 0.06).toFixed(2) + '" fill="' + INK + '"/>';
    return '<svg viewBox="' + [-r - 1, -r - 1, 2 * r + 2, 2 * r + 2].join(' ') + '">' + out + '</svg>';
  }

  // tiny built-in sounds, made in the browser (no files, no network). Silent if the device will not play them.
  var actx = null, TUNES = { tick: [[700, 0.04]], pop: [[540, 0.07]], no: [[233, 0.14], [196, 0.2]], yes: [[523, 0.09], [659, 0.09], [784, 0.2]], ding: [[1319, 0.45]], toot: [[784, 0.14], [1047, 0.3]], chop: [[180, 0.06]] };
  function sound(kind) {
    if (S.shell.look) { S.shell.look.sound(kind); return; }
    try {
      var A = window.AudioContext || window.webkitAudioContext, tune = TUNES[kind]; if (!A || !tune) return;
      actx = actx || new A(); if (actx.state === 'suspended' && actx.resume) actx.resume();
      var t = actx.currentTime;
      tune.forEach(function (n) {
        var o = actx.createOscillator(), g = actx.createGain();
        o.type = kind === 'chop' || kind === 'no' ? 'triangle' : 'sine'; o.frequency.value = n[0];
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + n[1]);
        o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + n[1] + 0.02); t += n[1] * 0.85;
      });
    } catch (e) { /* no sound on this device */ }
  }

  // how many rounds in a row, ending with this one, were right on the first try
  var streak = function (tally, index) { var n = 0, i; for (i = index; i >= 0 && tally[i] === true; i--) n += 1; return n; };
  // a badge that pops up for a run of first-try wins
  var cheer = function (stage, sk, n, x, y) {
    if (n < 2) return;
    var sp = stage.sprite({ html: '<div class="lk-cheer" style="width:100%;height:100%;box-sizing:border-box;display:grid;place-items:center;background:#ff8a5c;border:.4cqw solid ' + EDGE + ';border-radius:99px;box-shadow:0 .8cqw 0 ' + EDGE + ';transform:rotate(-4deg);font:700 3.8cqw/1 Fredoka,sans-serif;color:#fff;white-space:nowrap">' + n + ' in a row!</div>', w: 34, h: 9, x: x, y: y, z: 45 });
    sp.el.style.pointerEvents = 'none'; sp.pop(); sound('ding'); sk.after(2400, function () { sp.remove(); });
  };
  // a game may bring its own list for a theme (flavors, toys, crew...). A list that is not usable falls back to the shell's own.
  var themed = function (list, fallback, ok) { return Array.isArray(list) && list.length && list.every(ok || function (v) { return typeof v === 'string' && v; }) ? list.slice() : fallback; };

  var SHELLS = {};
  S.shell = function (spec) {
    spec = spec || {};
    var make = SHELLS[spec.shell];
    if (!make) fail(str(spec.shell || '?'), 'unknown shell. Shells here: ' + (Object.keys(SHELLS).join(', ') || 'none'));
    return make(spec);
  };
  S.shell.add = function (name, make) { SHELLS[name] = make; };
  // The device's robot voice is OFF (Deesha: "the robot voice sucks"). Games talk with words, pictures and music. `Sidekick.shell.voice = true`
  // turns it back on; a real recorded voice could take this place one day. While it is off the speaker buttons are not shown.
  function speak(text) {
    if (!S.shell.voice) return false;
    try {
      var w = window, u; if (!w.speechSynthesis || !w.SpeechSynthesisUtterance) return false;
      w.speechSynthesis.cancel(); u = new w.SpeechSynthesisUtterance(String(text).replace(/\{(\d+)\/(\d+)\}/g, '$1 over $2').replace(/[^\x20-\x7E]/g, ' ')); u.rate = 0.9; w.speechSynthesis.speak(u); return true;
    } catch (e) { return false; }
  }
  // a speaker button for the ask card: tap it to hear the line again. `say` returns the line to read.
  function ear(stage, say, hidden) { return mutes(stage.sprite({ id: 'ear', emoji: '🔊', size: 8.8, x: 90, y: 15.5, z: 8, hidden: !!hidden, label: 'Hear it read aloud', tap: function (sp) { sp.pop(); speak(say()); } })); }
  function mutes(sp) { if (!S.shell.voice) sp.el.style.display = 'none'; return sp; }

  // ------------------------------------------------------------------ the common frame of the newer shells
  // A shell written with `build` supplies only what is its own: how to read a round, the picture, what a miss and a
  // win look like, the worked steps and the checks. The frame carries the rest: the pick step and the play step that
  // open round 1, the ask card with its host, the pointing hand, the sticker row, teaching that fades (teach 2, 1, 0),
  // the solo last round with { alt: [...] }, first-try streaks, and the finale.
  //   cfg: picks, pickKey, pickLabel, lines [pick line, play line], intro, playTaps, ear, host, hostLabel, bg, done,
  //        read(o, name, spec) -> r,  data(G) -> start state,  scene(X) -> { draw, point, miss, win, begin, picked },
  //        say(G), ask(G), win(G), action(G), height(G), why(G), steps(G, slip), check(r, d), trap(r, d), ready(r, d), star(G, k)
  //   The state lives in X.d, a plain object kept on a hidden sprite, so check and trap read exactly what the scene wrote.
  var txt = function (x, y, s, size, fill, anchor, extra) { return '<text x="' + x + '" y="' + y + '" font-size="' + size + '" font-weight="700" text-anchor="' + (anchor || 'middle') + '" fill="' + (fill || (THEME ? THEME.ink : INK)) + '" font-family="' + (THEME ? 'Lexend,' : '') + 'Fredoka,sans-serif"' + (extra || '') + '>' + s + '</text>'; };
  // lay word chips out in rows: returns [{x, y, w}] for each word, centered rows between x0 and x1
  function flow(words, o) {
    var x0 = o.x0 == null ? 6 : o.x0, x1 = o.x1 == null ? 94 : o.x1, k = o.k || 2.3, pad = o.pad == null ? 3.4 : o.pad, minW = o.minW || 10, gap = o.gap == null ? 1.6 : o.gap, rowH = o.rowH || 12.5, rows = [[]], wsum = 0, out = [], i, w;
    for (i = 0; i < words.length; i++) { w = o.widths ? o.widths[i] : Math.max(minW, String(words[i]).length * k + pad); if (rows[rows.length - 1].length && wsum + w > x1 - x0) { rows.push([]); wsum = 0; } rows[rows.length - 1].push({ i: i, w: w }); wsum += w + gap; }
    rows.forEach(function (row, ri) { var tot = row.reduce(function (a, b) { return a + b.w + gap; }, -gap), x = (x0 + x1) / 2 - tot / 2; row.forEach(function (c) { out[c.i] = { x: x + c.w / 2, y: o.y + ri * rowH, w: c.w, row: ri }; x += c.w + gap; }); });
    out.rows = rows.length; return out;
  }

  // ------------------------------------------------------------------ drawing helpers for the newer worlds
  // view(X, x, y, w, h, z): one picture on the stage, drawn in STAGE UNITS (the same x and y as everything else).
  //   var V = K.view(X, 0, 26, 100, 68); V.set(svgString) in draw(). It never takes a tap. It is hidden until the play step is done, unless `always`.
  function view(X, x, y, w, h, z, always) {
    var sp = X.stage.sprite({ html: '', w: w, h: h, x: x + w / 2, y: y + h / 2, z: z || 3, label: 'The picture' }), was = null; sp.el.style.pointerEvents = 'none'; if (!always) X.g(sp);
    return { sprite: sp, set: function (svg) { if (svg === was) return; was = svg; sp.set({ html: '<svg viewBox="' + [x, y, w, h].join(' ') + '" style="width:100%;height:100%;overflow:visible">' + svg + '</svg>', w: w, h: h }); } };
  }
  // hot(X, id, x, y, w, h, label, fn): a see-through button over a part of the picture. fn runs with the usual guards, then the scene is drawn again.
  function hot(X, id, x, y, w, h, label, fn, z) { return X.g(X.stage.sprite({ id: id, html: '<div class="lk-hot"></div>', w: Math.max(9.6, w), h: Math.max(9.6, h), x: x, y: y, z: z || 10, label: label, tap: X.act(fn) })); }
  // sign(text, sub, size): the face of the number sign, for a sprite's html
  function sign(text, sub, size) { return '<div class="lk-num" style="font-size:' + (size || 5) + 'cqw"><span>' + text + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>'; }
  // readout(X, x, y, w, h): a number sign on the stage; .set(text, sub, size)
  function readout(X, x, y, w, h, z) { var sp = X.g(X.stage.sprite({ html: '', w: w, h: h, x: x, y: y, z: z || 6, label: 'What you made' })); sp.el.style.pointerEvents = 'none'; return { sprite: sp, set: function (t, sub, size) { sp.set({ html: sign(t, sub, size), w: w, h: h }); } }; }
  var fx2 = function (v) { return Math.round(v * 100) / 100; };
  // small svg makers. Every one returns a string. `more` is extra attributes, such as 'class="k-pop"' or 'opacity=".5"'.
  var D = {
    line: function (x1, y1, x2, y2, c, w, more) { return '<line x1="' + fx2(x1) + '" y1="' + fx2(y1) + '" x2="' + fx2(x2) + '" y2="' + fx2(y2) + '" stroke="' + c + '" stroke-width="' + (w || 0.6) + '" stroke-linecap="round" ' + (more || '') + '/>'; },
    rect: function (x, y, w, h, c, r, more) { return '<rect x="' + fx2(x) + '" y="' + fx2(y) + '" width="' + fx2(Math.max(0, w)) + '" height="' + fx2(Math.max(0, h)) + '" rx="' + (r || 0) + '" fill="' + c + '" ' + (more || '') + '/>'; },
    circ: function (x, y, r, c, more) { return '<circle cx="' + fx2(x) + '" cy="' + fx2(y) + '" r="' + fx2(Math.max(0, r)) + '" fill="' + c + '" ' + (more || '') + '/>'; },
    oval: function (x, y, rx, ry, c, more) { return '<ellipse cx="' + fx2(x) + '" cy="' + fx2(y) + '" rx="' + fx2(rx) + '" ry="' + fx2(ry) + '" fill="' + c + '" ' + (more || '') + '/>'; },
    poly: function (pts, c, more) { return '<polygon points="' + pts.map(function (p) { return fx2(p[0]) + ',' + fx2(p[1]); }).join(' ') + '" fill="' + c + '" stroke-linejoin="round" ' + (more || '') + '/>'; },
    path: function (d, c, more) { return '<path d="' + d + '" fill="' + (c || 'none') + '" stroke-linecap="round" stroke-linejoin="round" ' + (more || '') + '/>'; },
    // words on a picture, with a soft halo so they can be read on anything
    text: function (x, y, t, size, c, anchor, halo) { return '<g style="paint-order:stroke" stroke="' + (halo || (THEME ? THEME.bg1 : '#fffaf0')) + '" stroke-width="' + fx2((size || 5) * 0.2) + '" stroke-linejoin="round">' + txt(x, y, t, size || 5, c, anchor) + '</g>'; },
    // a drawn picture (an emoji) inside the picture, centered at x, y
    pic: function (e, x, y, s, more) { return '<g ' + (more || '') + '><text x="' + fx2(x) + '" y="' + fx2(y + s * 0.42) + '" font-size="' + fx2(s * 0.862) + '" text-anchor="middle">' + e + '</text></g>'; },
    grad: function (id, stops, flat) { return '<linearGradient id="' + id + '" x1="0" y1="0" x2="' + (flat ? 1 : 0) + '" y2="' + (flat ? 0 : 1) + '">' + stops.map(function (c, i) { return '<stop offset="' + fx2(i / (stops.length - 1)) + '" stop-color="' + c + '"/>'; }).join('') + '</linearGradient>'; },
    ball: function (id, c1, c2) { return '<radialGradient id="' + id + '" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="' + c1 + '"/><stop offset="1" stop-color="' + c2 + '"/></radialGradient>'; },
    arrow: function (x1, y1, x2, y2, c, w, more) { var a = Math.atan2(y2 - y1, x2 - x1), k = (w || 0.8) * 3.2; return D.line(x1, y1, x2 - Math.cos(a) * k * 0.6, y2 - Math.sin(a) * k * 0.6, c, w || 0.8, more) + D.poly([[x2, y2], [x2 - k * Math.cos(a - 0.5), y2 - k * Math.sin(a - 0.5)], [x2 - k * Math.cos(a + 0.5), y2 - k * Math.sin(a + 0.5)]], c, more); },
    // a stacked fraction centered at x, y
    frac: function (x, y, a, b, size, c) { size = size || 5; var w = Math.max(String(a).length, String(b).length) * size * 0.62 + 0.8, col = c || (THEME ? THEME.ink : INK); return txt(x, y - size * 0.22, a, size, col) + D.line(x - w / 2, y + size * 0.1, x + w / 2, y + size * 0.1, col, size * 0.12) + txt(x, y + size * 1.02, b, size, col); },
    // a number line from a to b; o: step (ticks), every (which ticks get a number), fmt(v), color, size, tick
    numline: function (x, y, w, a, b, o) { o = o || {}; var st = o.step || 1, n = Math.round((b - a) / st), c = o.color || (THEME ? THEME.ink : INK), s = D.line(x, y, x + w, y, c, 0.7), i, v, px; for (i = 0; i <= n; i++) { v = nice(a + i * st); px = x + w * i / n; var big = i % (o.every || 1) === 0; s += D.line(px, y - (big ? 1.8 : 1.1), px, y + (big ? 1.8 : 1.1), c, 0.5); if (big) s += txt(px, y + 3 + (o.size || 4), o.fmt ? o.fmt(v) : v, o.size || 4, c); } return s; }
  };
  function build(name, spec, cfg) {
    var rounds = Array.isArray(spec.rounds) ? spec.rounds : [];
    if (rounds.length < 3 || rounds.length > 6) fail(name, 'needs 3 to 6 rounds, got ' + rounds.length);
    var total = rounds.length, last = total - 1, tally = [], memo0 = { kind: 0, wins: 0 }, used = [];
    var PICKS = themed(spec[cfg.pickKey || 'picks'], cfg.picks), val = function (v, G) { return typeof v === 'function' ? v(G) : v; };
    // one round. `demo` is the same kind of round for "Let's do one together": full help, nothing it does is counted, and what the world keeps stays as it was
    var one = function (o0, index, demo) {
      var solo = !demo && index === last, nm = solo ? 'the last round' : 'round ' + (index + 1);
      if (solo && Array.isArray(o0.alt)) o0.alt.forEach(function (x, j) { cfg.read(x, 'the last round, variant ' + (j + 1), spec); });
      var o = solo && Array.isArray(o0.alt) && o0.alt.length ? S.pick(o0.alt) : o0, r = cfg.read(o, nm, spec), again = false; if (!demo) used[index] = o; var memo = memo0; if (demo) { try { memo = JSON.parse(JSON.stringify(memo0)); } catch (e) { memo = Object.assign({}, memo0); } }
      var teach = demo ? 2 : solo ? 0 : (o.teach == null ? (index === 0 ? 2 : index === 1 ? 1 : 0) : +o.teach);
      var gate = !demo && index === 0 && !solo && spec.play !== false && cfg.play !== false;
      var hints = solo ? [] : (Array.isArray(o.hints) ? o.hints : o.hint ? [o.hint] : Array.isArray(spec.hints) ? spec.hints : spec.hint ? [spec.hint] : []);
      if (!solo && !hints.length) fail(name, nm + ' is a guided round with no hint');
      var G = { r: r, o: o, spec: spec, index: index, total: total, solo: solo, teach: teach, gate: gate, memo: memo, PICKS: PICKS, tally: tally };
      var pre = function () { return gate && !again ? [{ tap: 'pick1' }, { tap: 'play', times: cfg.playTaps || 3 }] : []; };
      var askFor = function () { return str(o.ask || val(cfg.ask, G)); }, task = str(val(cfg.say, G)), hooks = {}, won = false, X = null, lines = cfg.lines || ['Pick one!', 'Tap 3 times!'];
      return {
        id: name + (index + 1), phase: solo ? 'solo' : 'guided', action: val(cfg.action, G) || 'Check', scene: 'paper', height: val(cfg.height, G) || 124,
        say: o.say || (solo ? (cfg.last || 'Last one. You can do it!') : gate ? cfg.intro + ' Then ' + task.charAt(0).toLowerCase() + task.slice(1) : task),
        hints: hints.slice(0, 3), win: solo ? '' : str(o.win || val(cfg.win, G)),
        gated: gate, how: demo && cfg.how ? [].concat(cfg.how(G)) : null,   // `how`: what to DO, for the example that opens the game (else the how-to line)
        lines: demo && cfg.lesson ? cfg.lesson(G) : null,   // the lesson's own words, made from the numbers on the screen
        askNow: function () { return X ? X.askFor() : task; },
        comeBack: function () { again = true; this.back = true; },   // after a lesson: no opening step this time, and the help stays on
        setup: function (stage, sk) {
          var gate = G.gate && !again, step = gate ? 0 : 2, taps = 0, gated = [], k, d, playSp = null, playAt = null, pickY = cfg.pickY || 106; won = false;
          stage.block({ x: 0, y: 0, w: 100, h: 160, color: val(cfg.bg, G) || '#fffaf0', round: 0, z: 1 });
          stage.block({ x: 3, y: 8, w: 94, h: 15, color: 'rgba(255,255,255,.97)', border: 'border', round: 3.6, z: 4 });
          var host = stage.sprite({ emoji: val(cfg.host, G) || '🤖', size: 9, x: 11, y: 15.5, z: 6, float: true, label: cfg.hostLabel || 'Your helper' });
          var mood = stage.sprite({ emoji: '💭', size: 4.2, x: 17.5, y: 10.4, z: 7 }), feel = function (e) { mood.set({ emoji: e }).pop(); };
          var line = function () { return step === 2 ? askFor() : lines[step]; };
          var ask = stage.label({ id: 'ask', text: line(), x: (cfg.ear && S.shell.voice) || cfg.playTaps ? 53 : 58, y: 15.5, w: (cfg.ear && S.shell.voice) || cfg.playTaps ? 62 : 72,   // room at the right for the speaker, or for a lesson shell's replay key
            size: cfg.askSize || 4.4, z: 5 });
          if (cfg.ear) ear(stage, line);
          var state = stage.sprite({ id: 'state', html: '', w: 1, h: 1, x: 1, y: 1, z: 1, data: {} }); state.el.style.pointerEvents = 'none'; d = state.data;
          var init = cfg.data ? cfg.data(G) : {}; Object.keys(init).forEach(function (key) { d[key] = init[key]; }); d.started = step === 2; d.moved = false;
          var hand = stage.sprite({ emoji: '👆', size: 8, x: 50, y: 50, z: 25, float: true }); hand.el.style.pointerEvents = 'none'; hand.hide();
          var starOf = function (j) { return cfg.star ? cfg.star(G, j) : PICKS[memo.kind]; };
          for (k = 0; k < total; k++) stage.sprite({ id: 'star' + k, emoji: tally[k] === undefined ? '⚪' : starOf(k), size: 3.8, x: 96.6 - (total - 1 - k) * 5, y: 4.4, z: 6, label: 'Round ' + (k + 1) });
          X = { stage: stage, sk: sk, G: G, r: r, d: d, teach: teach, solo: solo, gate: gate, index: index, total: total, memo: memo, PICKS: PICKS, wave: 0, busy: false, help: again, demo: !!demo,
            started: function () { return step === 2; }, step: function () { return step; }, won: function () { return won; }, pick: function () { return PICKS[memo.kind]; },
            ask: ask, say: function (t) { ask.set(t); }, askFor: askFor, feel: feel, host: host, hand: hand,
            // a sprite that only shows once the play step is done
            g: function (sp) { gated.push(sp); if (step < 2) sp.hide(); return sp; },
            // a tap handler with the usual guards: nothing before the round starts or after a win; the ask line goes back to the question
            act: function (fn) { return function (sp) { if (won || step < 2 || X.busy) return; X.wave += 1; ask.set(askFor()); fn(sp); X.draw(); }; },
            key: function (id, text, x, w, hot, label, fn, size, y, h) { var sp = stage.sprite({ id: id, html: tile(text, hot, size || 4.6), w: w, h: h || 12, x: x, y: y || 106, z: 9, label: label, tap: X.act(fn) }); return X.g(sp); },
            // the thing tapped in the play step of round 1. keep: true leaves it on the stage afterwards
            play: function (opts) {
              // the warm-up toy is big, and the dots under it say how many taps are left
              var need = cfg.playTaps || 3, big = opts.keep || opts.html ? 1 : 1.75, pips = gate && !opts.html && !opts.keep ? stage.sprite({ html: '', w: 40, h: 5, x: opts.x, y: opts.y + (opts.size || 14) * big / 2 + 6, z: 8, hidden: true }) : null;
              var pip = function () { if (!pips) return; var s = '', i; for (i = 0; i < need; i++) s += '<i style="width:3cqw;height:3cqw;border-radius:50%;background:' + (i < taps ? '#ff9e5e' : 'rgba(255,255,255,.75)') + ';box-shadow:0 0 0 .45cqw rgba(84,40,10,.28)"></i>'; pips.set({ html: '<div style="width:100%;height:100%;display:flex;gap:2.4cqw;align-items:center;justify-content:center">' + s + '</div>', w: 40, h: 5 }); if (step === 1) pips.show(); else pips.hide(); }; X.pip = pip;
              if (opts.size) opts.size *= big;
              playAt = opts.hand || [opts.x + 4, opts.y + 8 * Math.min(big, 1.4)];
              playSp = stage.sprite({ id: 'play', emoji: opts.emoji, html: opts.html, size: opts.size, w: opts.w, h: opts.h, x: opts.x, y: opts.y, z: opts.z || 9, hidden: gate ? step !== 1 : !opts.keep, label: opts.label || 'Tap me', tap: function (sp) {
                if (step !== 1) { if (opts.after && !won) opts.after(sp); return; }
                taps += 1; sp.pop(); sound('pop'); if (opts.onTap) opts.onTap(taps, sp); pip();
                if (taps >= (cfg.playTaps || 3)) { step = 2; sound('ding'); feel('😍'); if (!opts.keep) sp.hide(); pip(); gated.forEach(function (q) { q.show(); }); ask.set(askFor()); if (cfg.ear) speak(askFor()); if (hooks.begin) hooks.begin(); if (made[index].started) made[index].started(); }
                X.draw();
              } });
              return playSp;
            },
            later: function (ms, fn) { var mine = X.wave; sk.after(ms, function () { if (mine !== X.wave || won) return; fn(); X.draw(); }); },
            draw: function () {}
          };
          var dots = [];
          if (gate) PICKS.forEach(function (e, i) {
            dots.push(stage.sprite({ id: 'pick' + (i + 1), html: '<div class="lk-pick" style="width:100%;height:100%;box-sizing:border-box;border-radius:50%;background:#ffffff;border:.4cqw solid ' + EDGE + ';box-shadow:0 .8cqw 0 ' + EDGE + ';display:flex;align-items:center;justify-content:center;font-size:8cqw;line-height:1;cursor:pointer">' + e + '</div>', w: 13.6, h: 13.6, x: 11.5 + i * 15.4, y: pickY, z: 12, label: cfg.pickLabel || 'Pick this one', tap: function () {
              if (step !== 0) return; memo.kind = i; step = 1; dots.forEach(function (q) { q.hide(); }); if (playSp) { playSp.show(); playSp.pop(); if (X.pip) X.pip(); } sound('ding'); ask.set(lines[1]); if (hooks.picked) hooks.picked(); X.draw();
            } }));
          });
          hooks = cfg.scene(X) || {};
          if (gate && !playSp) fail(name, 'the scene made no play step');
          X.draw = function () {
            if (hooks.draw) hooks.draw(); d.started = step === 2;
            var at = null;
            if (!solo && !won && !X.busy) { if (step === 0) at = [15, pickY + 7]; else if (step === 1) at = playAt; else if (hooks.point) at = hooks.point(); }
            if (at && !demo) { hand.show(); hand.moveTo(at[0], at[1]); } else hand.hide();
          };
          X.draw(); if (step === 2 && cfg.ear) speak(askFor());
          X.mark = function (good) { if (!demo && tally[index] === undefined) tally[index] = good; };
        },
        check: function (stage) { var s = stage.get('state'); return !!(s && s.data.started && cfg.check(r, s.data)); },
        solution: function () { return pre().concat(cfg.steps(G, false)); },
        mistakes: [{ tag: str(o.tag || spec.tag || 'known_slip'), when: function (stage) { var s = stage.get('state'); return !!(s && s.data.started && cfg.trap(r, s.data)); }, say: str(o.why || val(cfg.why, G)), steps: function () { return pre().concat(cfg.steps(G, true)); } }],
        onWin: function () {
          if (!X) return; won = true; X.wave += 1; X.help = true; var firstTry = X.sk.round.attempts <= 1; X.mark(firstTry); if (firstTry) memo.wins += 1;
          X.feel('🎉'); sound('yes'); X.hand.hide(); if (demo) { if (hooks.win) hooks.win(); if (hooks.draw) hooks.draw(); X.hand.hide(); return; }
          var st = X.stage.get('star' + index); if (st) st.set({ emoji: cfg.star ? cfg.star(G, index) : PICKS[memo.kind] }).pop();
          if (hooks.win) hooks.win(); if (hooks.draw) hooks.draw(); X.hand.hide();
          var at = cfg.cheerAt || [50, 30]; cheer(X.stage, X.sk, streak(tally, index), at[0], at[1]);
          if (index === total - 1) X.sk.after(cfg.finale || 2200, function () { var n1 = tally.filter(function (v) { return v === true; }).length; X.say((cfg.done || 'All done!') + ' ' + n1 + ' of ' + total + ' first try.'); X.stage.burst(72, 6, ['🎉', '⭐', '✨']); X.sk.confetti(); });
        },
        onMiss: function () { if (!X || won) return; X.wave += 1; X.help = true; X.mark(false); sound('no'); X.feel('🤔'); X.host.shake(); if (hooks.miss) hooks.miss(); X.draw(); },
        ready: function (stage) { var s = stage.get('state'); return !!(s && s.data.started && (cfg.ready ? cfg.ready(r, s.data) : s.data.moved)); }
      };
    };
    var made = rounds.map(function (o0, i) { return one(o0, i); });
    // a sister problem for a lesson in round i: the same kind of question with other numbers, one the child has already done or will not meet
    var demo = function (i, easy) {   // easy: the example that opens the game, so a plain guided round comes before the ones kept for the end
      var me = used[i], pool = [], sig = function (o) { try { var r = cfg.read(o, 'a lesson', spec), k = r.kind || r.mode || r.type; return (typeof k === 'string' || typeof k === 'number' ? k + '|' : '') + Object.keys(o).filter(function (q) { return !/^(why|win|say|hint|hints|ask|tag|teach|teachMe|trap)$/.test(q); }).sort().join(); } catch (e) { return null; } };
      if (Array.isArray(rounds[last].alt)) pool = pool.concat(rounds[last].alt.filter(function (o) { return used.indexOf(o) < 0; })); for (var j = 0; j < last; j++) if (j !== i) pool.splice(j < i ? 0 : pool.length, 0, rounds[j]); if (easy) pool = rounds.slice(i + 1, last).concat(pool);
      var mine = sig(me), kind = mine && mine.split('|')[0], best = pool.filter(function (o) { return sig(o) === mine; })[0] || pool.filter(function (o) { var q = sig(o); return q && mine && mine.indexOf('|') > 0 && q.split('|')[0] === kind; })[0], o = best || me;
      var D0 = one(Object.assign({}, o, { teach: 2 }), Math.min(i, last - 1), true); D0.same = !best; D0.lines = o.teachMe || D0.lines || spec.teachMe || null; return D0;
    };
    return { demo: demo, title: spec.title, emoji: spec.emoji || cfg.emoji || '🎮', premise: spec.premise, outro: spec.outro, finaleEmoji: spec.finale || cfg.emoji || '🎉', rounds: made };
  }
  // ---- lesson helpers, for shells that teach an idea before the game
  // watch(X, caps): the play step of round 1 becomes a short picture lesson. There is one caption per picture; a fixed
  // "Next" button steps through them and its last tap starts the round. Set `playTaps` to caps.length. The scene draws
  // picture number W.at() while W.on() is true, and calls W.show() at the end of every draw.
  function watch(X, caps, y) {
    var n = 0, cap = X.stage.sprite({ html: '', w: 94, h: 14, x: 50, y: y || 93, z: 12, label: 'What the picture shows' }); cap.el.style.pointerEvents = 'none';
    var face = function (last) { return tile(last ? 'Got it! ▶' : 'Next ▶', true, 5); };
    X.play({ html: face(caps.length === 1), w: 46, h: 12, x: 50, y: 109, label: 'Next picture', hand: [58, 116], onTap: function (k, sp) { n = k; sp.set({ html: face(k >= caps.length - 1), w: 46, h: 12 }); } });
    // from round 2 on a small key shows the lesson again, one picture a tap, and then goes back to the round
    var again = 0, live = function () { return X.gate && X.step() === 1; };
    if (X.teach < 2 && !X.gate) X.g(X.stage.sprite({ id: 'again', emoji: '🎬', size: 8.8, x: 90, y: 15.5, z: 8, label: 'See the trick again, one picture a tap', tap: X.act(function (sp) { again = again >= caps.length ? 0 : again + 1; sound('tick'); sp.pop(); }) }));
    return { at: function () { return again ? again - 1 : Math.min(n, caps.length - 1); }, on: function () { return live() || again > 0; },
      show: function () { var k = again ? again - 1 : Math.min(n, caps.length - 1); cap.set({ html: live() || again ? '<div class="lk-cap" style="width:100%;height:100%;box-sizing:border-box;display:grid;place-items:center;text-align:center;padding:0 2cqw;background:#fffdf2;border:.4cqw solid ' + EDGE + ';border-radius:2.6cqw;font:600 ' + (again ? 3.9 : 4.3) + 'cqw/1.15 Fredoka,sans-serif;color:' + INK + '"><span><b style="color:#e8590c">' + (k + 1) + ' of ' + caps.length + '. </b>' + caps[k] + (again ? ' <b style="color:#868e96">(🎬 ' + (again >= caps.length ? 'done' : 'next') + ')</b>' : '') + '</span></div>' : '', w: 94, h: 14 }); } };
  }
  // dial(X, opts): the usual three keys that build a number in X.d.n: undo, + big, + small. opts: big (10), small (1), cap (99), y (108), after (fn)
  // touch(stage, o): hands on the picture. A drag, a swipe or a tap on a part of the stage presses the shell's own keys, so
  // the guards, the sounds and the checks stay the shell's. Coordinates are stage units.
  //   o.x, y, w, h   the area      o.on()   whether it is live now
  //   drag:  o.value() the number now, o.want(px, py) the number under the finger, o.inc / o.dec key ids (or o.set(v)),
  //          o.at() -> [x, y] where the white grip sits (null hides it), o.dir 'h', 'v' or 'turn'
  //   swipe: o.left, o.right, o.up, o.down key ids        tap: o.tap key id, or o.tap(px, py) -> key id
  function touch(stage, o) {
    var doc = document, el = doc.createElement('div'), st = stage.el, grip = null, down = null; if (!st || !st.appendChild) return null;
    el.className = 'lk-touch'; el.setAttribute('aria-hidden', 'true'); el.style.cssText = 'left:calc(' + o.x + '*1cqw);top:calc(' + o.y + '*1cqw);width:calc(' + o.w + '*1cqw);height:calc(' + o.h + '*1cqw);z-index:' + (o.z || 8); st.appendChild(el);
    var press = function (id) { var sp = stage.sprites[id]; if (!sp || sp.el.classList.contains('sk-hidden')) return false; sp.el.click(); return true; };
    var live = function () { return !stage.locked && (!o.on || o.on()); }, at = function (e) { var b = st.getBoundingClientRect(), u = b.width / 100; return [(e.clientX - b.left) / u, (e.clientY - b.top) / u]; };
    if (o.at) { grip = doc.createElement('div'); grip.className = 'lk-grip'; grip.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="#8c4f9d" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' + (o.dir === 'v' ? '<path d="M8 9l4-4 4 4M8 15l4 4 4-4"/>' : o.dir === 'turn' ? '<path d="M5 14a7 7 0 1 0 3-7M8 3v4h4"/>' : '<path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/>') + '</svg>'; st.appendChild(grip); }
    var place = function () { if (!el.isConnected) { clearInterval(tick); return; } var on = live(); el.style.pointerEvents = on ? 'auto' : 'none'; if (grip) { var p = on ? o.at() : null; grip.style.display = p ? 'grid' : 'none'; if (p) { grip.style.left = 'calc(' + p[0] + '*1cqw)'; grip.style.top = 'calc(' + p[1] + '*1cqw)'; } } }, tick = setInterval(place, 140); place();
    var follow = function (p) { var v = o.want(p[0], p[1]), n = 0, was; if (v == null || isNaN(v)) return; if (o.set) { if (v !== o.value()) { o.set(v); place(); } return; } while (o.value() !== v && n++ < 40) { was = o.value(); if (!press(was < v ? o.inc : o.dec) || o.value() === was) break; } place(); };
    el.addEventListener('pointerdown', function (e) { if (!live()) return; e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } down = at(e); walked = [0, 0]; if (o.start) o.start(down); if (o.want && !o.relative) follow(down); });
    el.addEventListener('pointermove', function (e) { if (!down) return; if (o.want) follow(at(e)); else if (o.scrub) scrub(at(e)); });
    var walked = [0, 0], scrub = function (p) { ['x', 'y'].forEach(function (ax, i) { var ids = o.scrub[ax], per = o.per || 6, dv; if (!ids) return; dv = (i ? down[1] - p[1] : p[0] - down[0]); while (Math.abs(dv - walked[i]) >= per) { var fwd = dv > walked[i]; walked[i] += fwd ? per : -per; if (!press(ids[fwd ? 1 : 0])) break; } }); };
    var up = function (e) { if (!down) return; var a = down, b = at(e), dx = b[0] - a[0], dy = b[1] - a[1]; down = null; if (o.want) return; if (walked[0] || walked[1]) return; if (Math.max(Math.abs(dx), Math.abs(dy)) > 6 && (o.left || o.up)) { var id = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? o.right : o.left) : (dy > 0 ? o.down : o.up); if (id) press(id); } else if (o.tap) { var t = typeof o.tap === 'function' ? o.tap(b[0], b[1]) : o.tap; if (t) press(t); else if (t === null) nope(stage, b[0], b[1]); } };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', function () { down = null; });
    return el;
  }
  // tape(X, y, o): the sign that shows the child's number can be slid like a tape: right adds, left takes away. o: w, h, cap, set(v)
  function tape(X, y, o) {
    var from = 0, x0 = 0, cx = o.x || 50, w = o.w || 56, d = X.d, lim = o.cap || 99;
    ['◀', '▶'].forEach(function (c, i) { var sp = X.g(X.stage.sprite({ html: '<div class="lk-chev">' + c + '</div>', w: 5, h: 5, x: i ? cx + w / 2 - 3.4 : cx - w / 2 + 3.4, y: y, z: 7 })); sp.el.style.pointerEvents = 'none'; });
    return touch(X.stage, { x: cx - w / 2, y: y - (o.h || 11) / 2, w: w, h: o.h || 11, on: function () { return X.started() && !X.won(); }, relative: true, start: function (p) { from = d.n || 0; x0 = p[0]; }, value: function () { return d.n || 0; },
      want: function (px) { var k = (px - x0) / 2.6, v = from + Math.round(Math.abs(k) > 9 ? k * 1.6 : k); return Math.max(0, Math.min(lim, v)); },
      set: function (v) { o.set(v); d.n = v; d.moved = v > 0; sound('tick'); X.say(X.askFor()); X.draw(); X.stage.changed(); } });
  }
  // padNote(X, y, big, small): one quiet line under a number pad that says what its keys do
  function padNote(X, y, big, small) { if (X.teach >= 2) return null; var sp = X.g(X.stage.sprite({ html: '<div class="lk-note" style="width:100%;height:100%;display:grid;place-items:center;text-align:center;font:600 3.1cqw/1 Fredoka,sans-serif;color:#3f4c57">Slide the ' + (THEME ? '' : 'green ') + 'sign, or tap +' + big + ' and +' + small + '. ↩ goes back.</div>', w: 98, h: 4.6, x: 50, y: y + 9.6, z: 26, label: 'How the number keys work' })); sp.el.style.pointerEvents = 'none'; return sp; }
  function dial(X, opts) {
    opts = opts || {}; var hist = [], d = X.d, big = opts.big || 10, small = opts.small || 1, cap = opts.cap || 99, y = opts.y || 108, after = opts.after || function () {};
    var bump = function (dv) { return function () { if (d.n + dv > cap) { sound('no'); return; } hist.push(d.n); d.n += dv; d.moved = true; sound('pop'); after(); }; };
    X.key('undo', '↩', 12, 16, false, 'Take the last one back', function () { if (!hist.length) { sound('no'); return; } d.n = hist.pop(); d.moved = d.n > 0; sound('tick'); after(); }, 5, y);
    if (opts.tape !== false) tape(X, opts.tapeY || 94, { x: opts.tapeX, w: opts.tapeW || 56, h: 12, cap: cap, set: function () { hist.push(d.n); after(); } });
    X.key('ten', '+' + big, 44, 34, true, big + ' more', bump(big), 5, y); X.key('one', '+' + small, 81, 30, true, small + ' more', bump(small), 5, y); padNote(X, y, big, small);
    return { point: function (ans) { return d.n === ans ? null : d.n > ans ? [15, y + 7] : ans - d.n >= big ? [48, y + 7] : [85, y + 7]; } };
  }
  function dialSteps(v, big, small) { big = big || 10; small = small || 1; var out = []; if (v >= big) out.push({ tap: 'ten', times: Math.floor(v / big) }); if (v % big) out.push({ tap: 'one', times: Math.round((v % big) / small) }); return out; }
  // Deesha: "make it where they actually have to click on the correct object and not just anywhere on the screen". A tap beside the thing answers with a
  // little empty ring and a puff of air, and does nothing else. In touch(), `tap: function (x, y)` returns the key id when a real thing is there, or null.
  function nope(stage, x, y) { var e = document.createElement('i'); e.className = 'lk-nope'; e.style.left = 'calc(' + x + '*1cqw)'; e.style.top = 'calc(' + y + '*1cqw)'; stage.el.appendChild(e); sound('air'); setTimeout(function () { e.remove(); }, 480); }
  // flock: things that must be touched themselves (fireflies, fish, falling leaves). n of them are spread over box [x, y, w, h]. Reaching one, with a tap or on a
  // sweep, presses the key `id` (made with K.hot: it moves along to a thing that is still there, for keyboards, the robot and the lesson's hand).
  //   f.at      the place of the one just touched, for fx.fly         f.sync(k)  call it in draw: k of them are left now
  //   f.list()  [[x, y, number], ...] still there, to draw them (number 0 has just come over when f.fresh went up)       o.r        how near counts (6.5)      o.z  layer (11)
  function flock(X, id, box, n, o) {
    var st = X.stage, all = [], gone = [], i, el = document.createElement('div'), down = false, f = { at: null }; o = o || {}; var R = o.r || 6.5;
    for (i = 0; i < n; i++) all.push([box[0] + 4 + (i * 0.618 + 0.13) % 1 * (box[2] - 8), box[1] + 4 + (i * 0.7548 + 0.31) % 1 * (box[3] - 8), i]);
    var near = function (p) { var best = null, d = 1e9; f.list().forEach(function (a) { var e = Math.sqrt(Math.pow(a[0] - p[0], 2) + Math.pow(a[1] - p[1], 2)); if (e < d) { d = e; best = a; } }); return best ? { a: best, d: d } : null; };
    var place = function () { var sp = st.sprites[id], a = f.list()[0]; if (sp && a && (sp.x !== a[0] || sp.y !== a[1])) sp.moveTo(a[0], a[1], { jump: true }); };
    f.list = function () { return all.filter(function (a) { return gone.indexOf(a[2]) < 0; }); };
    // the first place never empties: another one comes over to it
    f.sync = function (k) { var l = f.list(); while (l.length > Math.max(1, k)) { var q = f.at ? near(f.at).a : l[0]; if (q === l[0]) { f.fresh = (f.fresh || 0) + 1; q = l[l.length - 1]; } gone.push(q[2]); f.at = null; l = f.list(); } while (l.length < k && gone.length) { gone.pop(); l = f.list(); } place(); };
    var live = function () { return !st.locked && X.started() && !X.won() && (!o.on || o.on()); }, at = function (e) { var b = st.el.getBoundingClientRect(), u = b.width / 100; return [(e.clientX - b.left) / u, (e.clientY - b.top) / u]; };
    var grab = function (p, first) { var q = near(p), sp = st.sprites[id]; if (!q || q.d > (first ? R : R * 0.8)) { if (first) nope(st, p[0], p[1]); return; } f.at = [q.a[0], q.a[1]]; if (sp && !sp.el.classList.contains('sk-hidden')) sp.el.click(); };
    el.className = 'lk-touch'; el.setAttribute('aria-hidden', 'true'); el.style.cssText = 'left:calc(' + box[0] + '*1cqw);top:calc(' + box[1] + '*1cqw);width:calc(' + box[2] + '*1cqw);height:calc(' + box[3] + '*1cqw);z-index:' + (o.z || 11); st.el.appendChild(el); (X.areas = X.areas || []).push(el);
    el.addEventListener('pointerdown', function (e) { if (!live()) return; e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } down = true; grab(at(e), true); });
    el.addEventListener('pointermove', function (e) { if (down && live()) grab(at(e), false); }); ['pointerup', 'pointercancel'].forEach(function (t) { el.addEventListener(t, function () { down = false; }); });
    var tick = 0, look = function () { if (tick && !el.isConnected) { clearInterval(tick); return; } el.style.pointerEvents = live() ? 'auto' : 'none'; }; look(); tick = setInterval(look, 140); return f;
  }
  S.shell.kit = { nope: nope, flock: flock, fail: fail, str: str, isNum: isNum, nice: nice, mix: mix, chip: chip, tile: tile, subset: subset, clock: clock, hm: hm, toMin: toMin, sound: sound, streak: streak, cheer: cheer, themed: themed, speak: speak, ear: ear, build: build, txt: txt, flow: flow, INK: INK, EDGE: '#c9a27c', LINE: '#7d5535', watch: watch, dial: dial, dialSteps: dialSteps, padNote: padNote, touch: touch, tape: tape, view: view, hot: hot, sign: sign, readout: readout, D: D,
    // look(name, o): this world's own look. See KIT.md, "The look". A sleek world also sets the theme that txt and D use.
    look: function (name, o) { THEME = S.shell.look.add(name, o) || null; S.shell.kit.T = THEME; return THEME; } };
})();

/* Sidekick game shells: the look. Loaded after core.js, before the shell a game names.
   It gives every shell the same finish without the shell knowing about it:
     world    a painted scene for each shell (WORLDS below), one line per shell
     helper   a drawn character that blinks, cheers and looks surprised, in place of the emoji helper
     art      drawn pictures in place of emoji (art.json; frame.py sends only the ones a game can show)
     words    one short instruction at a time on the sign at the top, read aloud on request
     sound    a small instrument per world, soft music, and a sound button
   See KIT.md, "The look". */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : globalThis, S = root.Sidekick; if (!S || !S.shell) return;
  var doc = root.document, ART = root.__SK_SHELL_ART || {}, HEAD = 27;
  var reduced = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var f1 = function (v) { return Math.round(v * 100) / 100; };

  /* ---------------------------------------------------------------- the worlds
     name: top | surface | horizon (stage units, where the surface starts) | props on the shelf | instrument | music key
     tops: wall:color:pattern, sky, dusk, night, space, sea, stage     surfaces: wood, table, grass, sand, water, floor, tile, stone, road, desk, cloth, snow, dark, space, none */
  var WORLDS = {
    balloon: 'sky|grass|96|🌲🏡🌳|bell|0',
    bank: 'wall:#f7e3ec:dots|wood|36||chip|2',
    blanket: 'wall:#d9dcf7:stars|cloth:#c9cdf2|27|🌙🧸🛏️🕯️|bell|-3',
    blockzoo: 'sky|sand|27|🌴🦒🌿🐘|wood|0',
    burger: 'wall:#ffe1c4:tiles|wood|27|🍅🧅🥬🧀|wood|2',
    bus: 'sky|none|62|🌳🏢🏫🌳|chip|0',
    candy: 'wall:#ffe0ec:stripes|table:#f7e6cf|34||bell|4',
    casefile: 'wall:#e9dcc0:panel|desk:#c79a66|27|🔎📚🗝️🪴|pluck|-3',
    choco: 'wall:#ffe6cc:stripes|wood|90|🍫🫘🍪🍯|wood|0',
    clinic: 'wall:#d6f1e6:tiles|table:#f4dfb5|93|^🩺💊🧴|bell|2',
    clocktower: 'sky|stone:#f1dfc4|23||bell|5',
    comic: 'wall:#fff0b8:dots|desk:#e2b98a|27|🖍️📚🎨🖼️|pluck|4',
    corners: 'wall:#dcebfb:grid|desk:#dfb98c|27|📐✂️📏🪴|wood|2',
    dayline: 'wall:#ffe3bd:stripes|table:#fbe6c4|50|^⏰🥞🎒|bell|0',
    deli: 'wall:#fff0cf:stripes|wood|59|^🥖🥬🍅|wood|2',
    dispatcher: 'sky|stone:#c3ccd4|72|^🚉🌳🏡|chip|0',
    dragon: 'wall:#dcefd2:brick|stone:#cfdcc0|27|🌋🥚🏰🔥|wood|-3',
    drive: 'sky|grass|11|🌳🏢🏠🌳|chip|0',
    duel: 'wall:#ffdccd:banner|cloth:#f0c0ac|27|🏆🛡️🎴🏆|pluck|-3',
    eggs: 'sky|grass|24|🌾🏠🌻🐓|wood|0',
    feelings: 'wall:#e7dcfb:dots|table:#d9c6f1|27|💖🌈🪴📓|bell|4',
    fence: 'sky|grass|24|🌳🏠🌾🐄|wood|0',
    frog: 'sky|water|30|🌾🪷🌳🌿|bubble|0',
    frosting: 'wall:#ffd9b8:stripes|wood|27|🧁🍰🍩🍓|bell|2',
    gallery: 'wall:#f1dde6:panel|wood|92|^🖼️🏺🗿|pluck|5',
    garden: 'sky|grass|24|🌻🌳🥕🌷|wood|0',
    giftwrap: 'wall:#ffdfe9:dots|wood|27|🎁🎀🧸🎄|bell|4',
    golf: 'sky|grass|24|🌳⛳🌲🌳|wood|2',
    heist: 'wall:#35395f:panelnight|dark|96|🏺🖼️🗿💎|pluck|-5',
    hills: 'sky|none|0|⛰️🌲🏔️🌲|chip|0',
    hotel: 'wall:#fbe0bf:panel|cloth:#e9b98c|27|🛎️🧳🗝️🪴|bell|2',
    jelly: 'wall:#e2d9fb:tiles|table:#efe2ff|27|🍮🍇🍓🧊|bubble|4',
    junk: 'space|space|27|🪐🛰️🌍☄️|chip|-3',
    kitchen: 'wall:#ffe9c9:tiles|wood|58|^🍳🧂🫙|wood|0',
    ladybug: 'sky|grass|27|🌼🍄🌷🌿|bubble|4',
    lemonade: 'sky|wood|27|🍋🌳🧊☀️|bubble|5',
    lunchbox: 'wall:#ffe7bd:tiles|wood|27|🥪🍎🧃🍪|wood|4',
    machine: 'wall:#d5e3f7:rivets|table:#cfdcec|27|⚙️🔩🧪💡|chip|0',
    mirror: 'wall:#2f4660:brick|dark|96|💎🏛️🔮💎|bell|-5',
    mixer: 'wall:#f3e6d6:stripes|wood|88|🖌️🎨🖼️🪣|bubble|2',
    movers: 'sky|grass|38||wood|0',
    munch: 'wall:#d4efe0:brick|stone:#d9ecdc|27|🍖🌿🦴🌴|wood|-3',
    news: 'wall:#e8dfca:panel|desk:#c99e6c|27|📰☕🖊️📷|pluck|-3',
    oven: 'wall:#ffe2bf:tiles|wood|98|🥐🍞🥧🧁|bell|2',
    picnic: 'sky|grass|22|🌳🧺🌻🌳|wood|4',
    pitstop: 'sky|road|18|🏁🏆🚩🏁|chip|-3',
    pizza: 'wall:#ffdcb9:brick|wood|27|🍅🧄🌿🧀|wood|2',
    ramp: 'sky|grass|88|🌳🛹🏙️🌳|chip|0',
    reader: 'wall:#d8e9fa:panel|desk:#dcb489|27|📚🌍🍎✏️|chip|4',
    recycle: 'sky|over|0|^🌳🏡🌳|wood|0',
    rescue: 'dusk|over|0|^🏢🌳🏢|chip|-3',
    rocket: 'space|stone:#5a6580|85|^🪐🌍🛰️|chip|-3',
    scale: 'sky|sand|64|🌴🏝️⚓🌴|wood|0',
    shapes: 'wall:#dbe4fb:peg|table:#e4cfae|27|📐🧵🔨🪛|wood|2',
    shootout: 'sky|grass|34|^🏆🚩🥇|chip|0',
    smoothie: 'wall:#ffe5c0:tiles|table:#a5dcd3|92|🍓🍌🥭🫐|bubble|4',
    snail: 'sky|grass|27|🌷🏁🍄🌼|wood|4',
    snip: 'wall:#ffdede:dots|cloth:#f6cfcf|27|🧵🪡✂️🧶|pluck|2',
    socks: 'sky|grass|96|🌳🧺🏡🌳|bubble|0',
    stage: 'stage|none|0|^🎭🎻🎺|pluck|0',
    stickers: 'wall:#ffdceb:stripes|table:#f7d9e6|27|⭐🌈🦄💖|bell|5',
    storybook: 'wall:#e6dcc6:books|desk:#cfa06c|27|📖🕯️🪴📚|bell|0',
    tank: 'sea|sand|92|🐚🪸🐠🪸|bubble|-3',
    tiny: 'wall:#f8e3c6:stripes|wood|96|🪑🕯️🖼️🪴|bell|4',
    towers: 'sky|grass|88|🌳🏗️🏢🌳|wood|2',
    toys: 'wall:#d9e8f8:stars|cloth:#f3d9ae|27|🧸🪀🎲🚂|bell|4',
    train: 'sky|over|0|^🌲🏡🌉|chip|0',
    vending: 'wall:#dfe3fa:tiles|tile:#cfd6ee|27|🥨🧃🍫🪴|chip|2',
    vote: 'wall:#dbe8fb:banner|wood|96|🐶🐱🐰🏅|chip|2',
    wand: 'wall:#dccbf3:stars|wood:#9a78bd|27|🔮📜🧪🕯️|bell|-3',
    wheel: 'sky|road|96|🏘️🌳🎨🌳|bubble|0',
    wordlab: 'wall:#d3f0e2:tiles|table:#d9efe4|27|🧪⚗️🔬🧫|bubble|2',
    wordtrain: 'sky|grass|62|🌲🏡🌉🌲|chip|0',
    zap: 'wall:#e1d5f8:rivets|table:#d3c3ee|88|🧪🔬💡🧫|bubble|-3',
    zip: 'sky|grass|84|🌴🏕️🌲🌴|pluck|0'
  };

  /* ---------------------------------------------------------------- worlds that bring their own look
     A newer shell calls K.look(name, o) in its own file, so nothing in this file changes for a new world.
       o.world  the same line as in WORLDS          o.host  the emoji of the face on the cover        o.fx  the big button's sound (a key of FX, or 'press')
       o.art    function (p) -> svg, painted over the world's walls and floor. p: T (height), top (where the stage starts), H, pic, rnd, dark, light, mix, uid
       o.sleek  { bg: [c1, c2], acc, acc2, light, pattern, crew } the grown-up look for grades 6 and up, instead of walls and floors */
  var OWN = {}, SLEEK = null, EXTRA = [];
  function add(name, o) {
    o = o || {}; WORLDS[name] = o.world || (o.sleek ? 'none|none|0||' + (o.sound || 'pluck|0') : 'wall:#ffe7c9:stripes|wood|27||bell|0'); HOSTS[name] = o.host || '🤖'; OWN[name] = o; if (o.fx && FX[o.fx]) FX[o.fx] += ' ' + name;
    if (!o.sleek) return null;
    var k = o.sleek, lt = !!k.light, b1 = k.bg[0], b2 = k.bg[1] || k.bg[0], ink = lt ? '#14181f' : '#f4f7fb', acc = k.acc || '#ffb020', q = hex(acc), lum = (q[0] * .3 + q[1] * .59 + q[2] * .11) / 255;
    SLEEK = { bg1: b1, bg2: b2, ink: ink, soft: lt ? mixc(b1, '#14181f', .62) : mixc(b1, '#ffffff', .68), panel: lt ? '#ffffff' : mixc(b2, '#ffffff', .10), key: lt ? '#ffffff' : mixc(b2, '#ffffff', .18), line: lt ? mixc(b1, '#14181f', .16) : mixc(b2, '#ffffff', .26),
      acc: acc, acc2: k.acc2 || '#4cc9f0', accInk: lum > .52 ? '#14181f' : '#ffffff', good: lt ? '#0f9d63' : '#5ee0a0', warn: lt ? '#d9480f' : '#ff9d66', light: lt, pattern: k.pattern || 'grid', crew: k.crew || {} };
    return SLEEK;
  }
  function paintSleek(name, H) {
    uid += 1; var k = SLEEK, T = H + HEAD, id = 'sg' + uid, r = rnd(name.length * 977 + name.charCodeAt(0) * 31), out = '', c = k.light ? 'rgba(20,24,31,' : 'rgba(255,255,255,', i, y, d, p = k.pattern;
    out += '<defs>' + grad(id, [[0, k.bg1], [1, k.bg2]], .35) + '<radialGradient id="' + id + 'g" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="' + k.acc + '" stop-opacity="' + (k.light ? .30 : .26) + '"/><stop offset="1" stop-color="' + k.acc + '" stop-opacity="0"/></radialGradient><radialGradient id="' + id + 'h" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="' + k.acc2 + '" stop-opacity="' + (k.light ? .26 : .22) + '"/><stop offset="1" stop-color="' + k.acc2 + '" stop-opacity="0"/></radialGradient></defs><rect width="100" height="' + T + '" fill="url(#' + id + ')"/>';
    out += '<ellipse cx="88" cy="' + f1(T * .16) + '" rx="62" ry="48" fill="url(#' + id + 'g)"/><ellipse cx="6" cy="' + f1(T * .84) + '" rx="66" ry="52" fill="url(#' + id + 'h)"/>';
    if (p === 'grid') { for (i = 0; i <= 100; i += 10) out += '<path d="M' + i + ' 0V' + T + '" stroke="' + c + '.055)" stroke-width=".3"/>'; for (y = 0; y < T; y += 10) out += '<path d="M0 ' + y + 'H100" stroke="' + c + '.055)" stroke-width=".3"/>'; }
    if (p === 'dots') for (y = 3; y < T; y += 6) for (i = 3; i < 100; i += 6) out += '<circle cx="' + i + '" cy="' + y + '" r=".42" fill="' + c + '.11)"/>';
    if (p === 'diag') for (i = -T; i < 100; i += 9) out += '<path d="M' + i + ' ' + T + 'L' + (i + T) + ' 0" stroke="' + c + '.05)" stroke-width="2.6"/>';
    if (p === 'rings') for (i = 1; i < 12; i++) out += '<circle cx="78" cy="' + f1(T * .34) + '" r="' + i * 11 + '" fill="none" stroke="' + c + '.06)" stroke-width=".5"/>';
    if (p === 'waves') for (y = 6; y < T; y += 8) { d = 'M0 ' + y; for (i = 0; i <= 100; i += 5) d += ' L' + i + ' ' + f1(y + 1.6 * Math.sin(i * .13 + y * .3)); out += '<path d="' + d + '" fill="none" stroke="' + c + '.065)" stroke-width=".4"/>'; }
    if (p === 'topo') for (i = 0; i < 9; i++) { d = ''; for (y = 0; y <= 24; y++) { var a = y / 24 * 6.2832, q = 9 + i * 9 + 3 * Math.sin(a * 3 + i * .5) + 2 * Math.sin(a * 5 + 1); d += (y ? 'L' : 'M') + f1(24 + q * Math.cos(a) * 1.15) + ' ' + f1(T * .62 + q * Math.sin(a)); } out += '<path d="' + d + 'Z" fill="none" stroke="' + c + '.07)" stroke-width=".4"/>'; }
    if (p === 'court') out += '<g fill="none" stroke="' + c + '.09)" stroke-width=".7"><rect x="4" y="' + (HEAD + 2) + '" width="92" height="' + (T - HEAD - 6) + '"/><path d="M4 ' + f1((T + HEAD) / 2) + 'H96"/><circle cx="50" cy="' + f1((T + HEAD) / 2) + '" r="15"/><path d="M24 ' + (HEAD + 2) + 'v22h52v-22M24 ' + (T - 4) + 'v-22h52v22"/></g>';
    if (p === 'circuit') for (i = 0; i < 16; i++) { var x = f1(r() * 94 + 3), z = f1(r() * T), w = f1(6 + r() * 14); out += '<path d="M' + x + ' ' + z + 'v' + w + 'l5 5h' + w + '" fill="none" stroke="' + c + '.08)" stroke-width=".45"/><circle cx="' + x + '" cy="' + z + '" r=".9" fill="' + c + '.14)"/>'; }
    if (p === 'stars') for (i = 0; i < 90; i++) out += '<circle cx="' + f1(r() * 100) + '" cy="' + f1(r() * T) + '" r="' + f1(.12 + r() * .4) + '" fill="' + c + f1(.2 + r() * .5) + ')"/>';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 ' + T + '" preserveAspectRatio="none" aria-hidden="true">' + out + own(name, H, T) + '</svg>';
  }
  function own(name, H, T) { var o = OWN[name]; if (!o || typeof o.art !== 'function') return ''; try { return o.art({ T: T, top: HEAD, H: H, pic: pic, rnd: rnd(name.length * 53 + 11), dark: dark, light: light, mix: mixc, uid: 'own' + (uid += 1), cloud: cloud, hill: hill }) || ''; } catch (e) { if (root.console) root.console.warn('art', e && e.message); return ''; } }
  // the person on the ask card of a sleek world: a flat portrait in a ring. crew: { skin, hair, style, gear, top }
  //   style: crop fade bun long curls locs cap beanie scarf braids   gear: phones glasses visor none
  function crewFace(name) {
    var k = SLEEK, o = k.crew, n = name.length * 7 + name.charCodeAt(0) + name.charCodeAt(name.length - 1), of = function (a, j) { return a[(n >> j) % a.length]; }, sk = o.skin || of(['#8d5a3b', '#f0c3a0', '#c68a5e', '#5e3a26', '#e2ab82'], 0), hr = o.hair || of(['#1d1a22', '#3b2419', '#5a2e1b', '#26202e'], 1), st = o.style || of(['crop', 'fade', 'bun', 'long', 'curls', 'locs', 'cap', 'beanie', 'scarf', 'braids'], 0), gr = o.gear || of(['phones', 'none', 'glasses', 'none'], 2), top = o.top || k.acc2, id = 'cf' + (uid += 1), sh = mixc(sk, '#2a1208', .22), back = '', front = '';
    if (st === 'long' || st === 'braids') back = '<path d="M27 44q0-26 23-26t23 26v30H27z" fill="' + hr + '"/>'; if (st === 'bun') back = '<circle cx="50" cy="15" r="9" fill="' + hr + '"/>'; if (st === 'curls') back = '<g fill="' + hr + '"><circle cx="30" cy="38" r="10"/><circle cx="70" cy="38" r="10"/><circle cx="34" cy="25" r="11"/><circle cx="66" cy="25" r="11"/><circle cx="50" cy="19" r="12"/></g>'; if (st === 'locs') back = '<g stroke="' + hr + '" stroke-width="6" stroke-linecap="round"><path d="M30 36v26M36 28v38M64 28v38M70 36v26"/></g>'; if (st === 'scarf') back = '<path d="M24 46q0-32 26-32t26 32q0 26-10 34H34q-10-8-10-34z" fill="' + k.acc + '"/>';
    if (/^(crop|bun|long|braids|locs|curls)$/.test(st)) front = '<path d="M31 42q-2-22 19-22t19 22q-5-9-12-11-12 3-19 0-5 4-7 11z" fill="' + hr + '"/>'; if (st === 'fade') front = '<path d="M33 34q1-14 17-14t17 14q-17-5-34 0z" fill="' + hr + '"/>'; if (st === 'cap') front = '<path d="M30 35q0-17 20-17t20 17z" fill="' + k.acc + '"/><path d="M50 31q24-1 30 5-14 2-30 0z" fill="' + mixc(k.acc, '#000000', .25) + '"/>'; if (st === 'beanie') front = '<path d="M30 35q-1-19 20-19t20 19z" fill="' + k.acc + '"/><rect x="28" y="31" width="44" height="7.5" rx="3.4" fill="' + mixc(k.acc, '#000000', .2) + '"/>'; if (st === 'scarf') front = '<path d="M30 46q0-23 20-23t20 23q-4-13-20-13t-20 13z" fill="' + mixc(k.acc, '#000000', .12) + '"/>'; if (st === 'braids') front += '<g stroke="' + hr + '" stroke-width="5" stroke-dasharray="3 2.4" stroke-linecap="round"><path d="M30 56v24M70 56v24"/></g>';
    if (gr === 'phones') front += '<path d="M29 46Q27 15 50 15t21 31" fill="none" stroke="' + k.ink + '" stroke-width="3.4"/><rect x="24.5" y="42" width="8" height="14" rx="3.6" fill="' + k.acc + '"/><rect x="67.5" y="42" width="8" height="14" rx="3.6" fill="' + k.acc + '"/>'; if (gr === 'glasses') front += '<g fill="rgba(255,255,255,.18)" stroke="#14181f" stroke-width="1.9"><rect x="34" y="42.5" width="13.5" height="10" rx="3.5"/><rect x="52.5" y="42.5" width="13.5" height="10" rx="3.5"/><path d="M47.5 46.500h5"/></g>'; if (gr === 'visor') front += '<rect x="31" y="40.5" width="38" height="12.5" rx="6" fill="' + k.acc2 + '" opacity=".85"/><path d="M36 43.500h12" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".7"/>';
    var eye = function (y) { return '<ellipse cx="41.5" cy="' + y + '" rx="2" ry="2.5" fill="#17131a"/><ellipse cx="58.5" cy="' + y + '" rx="2" ry="2.5" fill="#17131a"/>'; }, brow = function (a, b) { return '<path d="M37.5 ' + a + 'q4-2 7.5 0M55 ' + b + 'q4-2 7.5 0" fill="none" stroke="' + mixc(hr, '#17131a', .4) + '" stroke-width="1.9" stroke-linecap="round"/>'; };
    return '<div class="lk-ch" data-m="idle"><svg viewBox="0 0 100 100"><defs><clipPath id="' + id + '"><circle cx="50" cy="50" r="44"/></clipPath></defs><circle cx="50" cy="50" r="46" fill="' + mixc(k.bg2, k.light ? '#ffffff' : '#000000', .25) + '"/><g clip-path="url(#' + id + ')"><circle cx="50" cy="50" r="46" fill="' + mixc(k.acc2, k.bg1, .45) + '"/>' + back + '<path d="M14 104q2-30 36-30t36 30z" fill="' + top + '"/><path d="M38 76q12 11 24 0l-3 -1q-9 7-18 0z" fill="' + mixc(top, '#000000', .28) + '"/><path d="M43 62h14v13q-7 6-14 0z" fill="' + sh + '"/><path d="M32 42q0-16 18-16t18 16v8q0 18-18 18T32 50z" fill="' + sk + '"/><path d="M49 49l-1.5 5h3" fill="none" stroke="' + sh + '" stroke-width="1.6" stroke-linecap="round"/>'
      + '<g class="m-idle">' + brow(41, 41) + '<g class="lk-blink" style="transform-origin:50px 47px">' + eye(47) + '</g><path d="M44.5 59.500q5.5 3.400 11 0" fill="none" stroke="#7a2f2a" stroke-width="2" stroke-linecap="round"/></g><g class="m-yay">' + brow(39, 39) + eye(47) + '<path d="M42.5 58q7.5 2 15 0-1.5 7-7.5 7t-7.500-7z" fill="#fff" stroke="#7a2f2a" stroke-width="1.5" stroke-linejoin="round"/></g><g class="m-oh">' + brow(38.500, 41.500) + eye(47) + '<path d="M46 60.500q4-2 8 .5" fill="none" stroke="#7a2f2a" stroke-width="2" stroke-linecap="round"/></g>'
      + front + '</g><circle class="lk-ring" cx="50" cy="50" r="46" fill="none" stroke="' + k.acc + '" stroke-width="4"/></svg></div>';
  }

  /* ---------------------------------------------------------------- painting */
  function rnd(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
  function hex(c) { return [1, 3, 5].map(function (i) { return parseInt(c.substr(i, 2), 16); }); }
  function mixc(c, to, k) { var a = hex(c), b = hex(to); return '#' + a.map(function (v, i) { return ('0' + Math.round(v + (b[i] - v) * k).toString(16)).slice(-2); }).join(''); }
  var dark = function (c, k) { return mixc(c, '#3a1c08', k); }, light = function (c, k) { return mixc(c, '#ffffff', k); };
  function pic(e, x, y, s, o) { var src = ART[e.replace(/\uFE0F/g, '')]; return src ? '<ellipse cx="' + x + '" cy="' + f1(y + s * .47) + '" rx="' + f1(s * .4) + '" ry="' + f1(s * .07) + '" fill="rgba(60,28,8,.22)"/><image href="data:image/webp;base64,' + src + '" x="' + f1(x - s / 2) + '" y="' + f1(y - s / 2) + '" width="' + s + '" height="' + s + '"' + (o ? ' opacity="' + o + '"' : '') + '/>' : ''; }
  function grad(id, stops, x2, y2) { return '<linearGradient id="' + id + '" x1="0" y1="0" x2="' + (x2 || 0) + '" y2="' + (y2 == null ? 1 : y2) + '">' + stops.map(function (s) { return '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"' + (s[2] != null ? ' stop-opacity="' + s[2] + '"' : '') + '/>'; }).join('') + '</linearGradient>'; }
  function cloud(x, y, s, o) { return '<g fill="#fff" opacity="' + (o || .9) + '"><ellipse cx="' + x + '" cy="' + y + '" rx="' + s + '" ry="' + s * .36 + '"/><circle cx="' + (x - s * .35) + '" cy="' + (y - s * .22) + '" r="' + s * .36 + '"/><circle cx="' + (x + s * .2) + '" cy="' + (y - s * .34) + '" r="' + s * .46 + '"/></g>'; }
  function hill(y, amp, col, off, H) { var d = 'M0 ' + H + ' L0 ' + y, i; for (i = 0; i <= 10; i++) d += ' L' + i * 10 + ' ' + f1(y - amp * (.5 + .5 * Math.sin(i * .9 + off))); return '<path d="' + d + ' L100 ' + H + 'Z" fill="' + col + '" stroke="' + col + '" stroke-width="3" stroke-linejoin="round"/>'; }
  var uid = 0, sleekName = '', here = '';
  function paint(name, H) {
    if (SLEEK) return paintSleek(name, H);
    uid += 1; var LT = 'lt' + uid, LS = 'ls' + uid, LP = 'lp' + uid, LV = 'lv' + uid;
    var row = (WORLDS[name] || 'wall:#ffe7c9:stripes|wood|27||bell|0').split('|'), top = row[0].split(':'), sur = row[1].split(':'), T = H + HEAD, hz = HEAD + (+row[2]), r = rnd(name.length * 977 + name.charCodeAt(0) * 31), out = '', defs = '', i, c, x, y, hi = row[3].charAt(0) === '^', over = sur[0] === 'over', props = Array.from(row[3].replace('^', '')).filter(function (e) { return e !== '\uFE0F'; });
    if (sur[0] === 'none' || sur[0] === 'over') hz = Math.max(hz, HEAD);
    var skyish = top[0] !== 'wall', y0 = sur[0] === 'over' ? HEAD : Math.min(T, hz);
    // the top
    if (top[0] === 'sky' || top[0] === 'dusk') {
      defs += grad(LT, top[0] === 'sky' ? [[0, '#7fcdf6'], [.55, '#bfe8fb'], [1, over ? '#c9ebfb' : '#fdf3da']] : [[0, '#f7a37c'], [.6, '#ffd0a0'], [1, '#fff0cf']]); out += '<rect width="100" height="' + T + '" fill="url(#' + LT + ')"/>';
      out += '<circle cx="88" cy="20" r="11" fill="#fff6c9" opacity=".45"/><circle cx="88" cy="20" r="6.4" fill="#ffe27a"/>' + cloud(22, 19, 9, .9) + cloud(63, 24, 7, .75); if (y0 > 60) out += cloud(80, 52, 9, .55) + cloud(14, 64, 8, .5);
      if (!over) out += hill(y0 + 1, 9, top[0] === 'sky' ? '#a9d8a0' : '#e5a583', 0, y0 + 4) + hill(y0 + 2, 5, top[0] === 'sky' ? '#8fcb86' : '#d58f74', 2.2, y0 + 4);
    } else if (top[0] === 'space' || top[0] === 'night') {
      defs += grad(LT, [[0, '#141437'], [.6, '#2b2b66'], [1, '#4a3f86']]); out += '<rect width="100" height="' + T + '" fill="url(#' + LT + ')"/><ellipse cx="70" cy="' + T * .5 + '" rx="60" ry="26" fill="#7a5bc7" opacity=".20" transform="rotate(-24 70 ' + T * .5 + ')"/>'; for (i = 0; i < 90; i++) out += '<circle cx="' + f1(r() * 100) + '" cy="' + f1(r() * T) + '" r="' + f1(.15 + r() * .45) + '" fill="#fff" opacity="' + f1(.3 + r() * .7) + '"/>';
    } else if (top[0] === 'sea') {
      defs += grad(LT, [[0, '#8fe0f2'], [.5, '#4fb9e0'], [1, '#2f93c9']]); out += '<rect width="100" height="' + T + '" fill="url(#' + LT + ')"/>'; for (i = 0; i < 5; i++) out += '<path d="M' + (8 + i * 20) + ' 0 L' + (16 + i * 20) + ' 0 L' + (i * 22 - 4) + ' ' + T + ' L' + (i * 22 - 18) + ' ' + T + 'Z" fill="#fff" opacity=".09"/>'; for (i = 0; i < 22; i++) out += '<circle cx="' + f1(r() * 100) + '" cy="' + f1(r() * T) + '" r="' + f1(.4 + r() * 1.1) + '" fill="none" stroke="#fff" stroke-width=".25" opacity=".6"/>';
    } else if (top[0] === 'stage') {
      defs += grad(LT, [[0, '#7d1530'], [1, '#c2283a']]); out += '<rect width="100" height="' + T + '" fill="#3b2a4a"/><rect width="100" height="' + (HEAD + 3) + '" fill="url(#' + LT + ')"/>'; for (i = 0; i < 13; i++) out += '<rect x="' + i * 8 + '" y="0" width="3" height="' + (HEAD + 3) + '" fill="rgba(0,0,0,.14)"/>';
    } else {
      c = top[1] || '#ffe7c9'; var nite = hex(c)[0] < 100; defs += grad(LT, [[0, nite ? mixc(c, '#0c0f24', .35) : dark(c, .09)], [1, light(c, nite ? .04 : .42)]]); out += '<rect width="100" height="' + T + '" fill="url(#' + LT + ')"/>'; var p = top[2], ink = nite ? 'rgba(255,255,255,.07)' : 'rgba(255,255,255,.38)';
      if (p === 'stripes') for (i = 0; i < 10; i++) out += '<rect x="' + (i * 10 + 2.5) + '" width="5" height="' + Math.max(0, y0) + '" fill="' + ink + '"/>';
      if (p === 'dots') for (y = 4; y < y0; y += 7) for (x = (y % 14 < 7 ? 3 : 7); x < 100; x += 8) out += '<circle cx="' + x + '" cy="' + y + '" r="1" fill="' + ink + '"/>';
      if (p === 'stars') for (i = 0; i < y0 * .5; i++) out += '<path d="M0 -1.3 L.35 -.35 L1.3 0 L.35 .35 L0 1.3 L-.35 .35 L-1.3 0 L-.35 -.35Z" transform="translate(' + f1(r() * 100) + ' ' + f1(r() * y0) + ')" fill="' + (nite ? '#fff' : 'rgba(255,255,255,.75)') + '"/>';
      if (p === 'tiles' || p === 'grid') { for (y = 0; y < y0; y += 8) out += '<path d="M0 ' + y + 'H100" stroke="' + ink + '" stroke-width=".7"/>'; for (x = 4; x < 100; x += 8) out += '<path d="M' + x + ' 0V' + y0 + '" stroke="' + ink + '" stroke-width=".7"/>'; }
      if (p === 'brick') for (y = 0, i = 0; y < y0; y += 5, i++) for (x = i % 2 ? -5 : 0; x < 100; x += 11) out += '<rect x="' + (x + .4) + '" y="' + (y + .4) + '" width="10.2" height="4.2" rx=".9" fill="' + (nite ? 'rgba(255,255,255,' : 'rgba(255,255,255,') + f1((nite ? .02 : .1) + r() * (nite ? .06 : .22)) + ')"/>';
      if (p === 'panel' || p === 'panelnight') for (i = 0; i < 4; i++) for (y = 3; y < y0 - 6; y += 42) out += '<rect x="' + (i * 25 + 2.5) + '" y="' + y + '" width="20" height="' + Math.max(4, Math.min(37, y0 - y - 3)) + '" rx="1.6" fill="' + ink + '" stroke="' + (nite ? 'rgba(255,255,255,.08)' : dark(c, .16)) + '" stroke-width=".4"/>';
      if (p === 'peg') for (y = 3; y < y0; y += 4.5) for (x = 3; x < 100; x += 4.5) out += '<circle cx="' + x + '" cy="' + y + '" r=".55" fill="' + dark(c, .2) + '" opacity=".5"/>';
      if (p === 'rivets') for (i = 0; i < 5; i++) { out += '<path d="M' + i * 25 + ' 0V' + y0 + '" stroke="' + dark(c, .16) + '" stroke-width=".5"/>'; for (y = 3; y < y0; y += 9) out += '<circle cx="' + (i * 25 + 1.8) + '" cy="' + y + '" r=".7" fill="' + light(c, .5) + '" stroke="' + dark(c, .2) + '" stroke-width=".2"/>'; }
      if (p === 'banner') for (i = 0; i < 9; i++) out += '<path d="M' + (i * 11.5 + 1) + ' ' + f1(13.4 + 1.5 * Math.sin(i * .8)) + ' h9 l-4.5 8Z" fill="' + ['#f79256', '#b7ce63', '#aa6da3', '#ffd45c'][i % 4] + '" opacity=".85"/>';
      if (p === 'books') for (x = 2, i = 0; x < 97; i++) { var bw = 2.4 + r() * 2, bh = 7 + r() * 4; out += '<rect x="' + f1(x) + '" y="' + f1(HEAD + 1 - bh) + '" width="' + f1(bw) + '" height="' + f1(bh) + '" rx=".5" fill="' + ['#c0564b', '#4f8f6f', '#d9a441', '#7c6bb0', '#5b8fb9', '#e58a5a'][i % 6] + '"/>'; x += bw + .3; }
    }
    // a shelf or the skyline, with the world's own things on it
    if (props.length) {
      var base = HEAD + (hi ? -4.4 : 1.6), shelf = !skyish && top[2] !== 'books'; if (shelf) out += '<rect x="24" y="' + (base + 2.9) + '" width="76" height="2.2" fill="' + (hex(top[1])[0] < 100 ? '#4b4f80' : '#b97a48') + '"/><rect x="24" y="' + (base + 5.1) + '" width="76" height="1" fill="rgba(60,28,8,.25)"/>';
      if (top[2] !== 'books') props.forEach(function (e, k) { if (k > 2) return; var s = [11, 12, 11][k]; out += pic(e, [31, 46, 60][k], base + 3 - s / 2 + (skyish ? 1.6 : 0), s, top[0] === 'sky' ? .96 : 1); });
    }
    // the surface under the puzzle
    if (sur[0] !== 'none' && sur[0] !== 'over') {
      var h = Math.max(1, T - hz), cols = { wood: '#e6b07a', table: '#efd3aa', desk: '#d6a675', cloth: '#f0cdb0', grass: '#a3d97f', sand: '#f4dba0', water: '#7ccbe0', floor: '#e2b98a', tile: '#d9deee', stone: '#d5d8cc', road: '#8f97a8', snow: '#f4faff', dark: '#1d2742', space: '#2b2b66' }; c = sur[1] || cols[sur[0]] || '#e6b07a';
      if (sur[0] !== 'space') { defs += grad(LS, sur[0] === 'dark' ? [[0, '#2b3558'], [1, '#141b33']] : [[0, dark(c, .10)], [.12, light(c, .16)], [.6, c], [1, dark(c, .16)]]); out += '<rect x="0" y="' + (hz - 1.2) + '" width="100" height="2" fill="rgba(60,28,8,.16)"/><rect x="0" y="' + hz + '" width="100" height="' + h + '" fill="url(#' + LS + ')"/>'; }
      if (sur[0] === 'wood' || sur[0] === 'desk' || sur[0] === 'floor') { for (i = 0; i < 34; i++) { y = hz + 1.5 + r() * (h - 3); x = r() * 80; out += '<path d="M' + f1(x) + ' ' + f1(y) + ' q' + f1(8 + r() * 10) + ' ' + f1(r() * 1.6 - .8) + ' ' + f1(20 + r() * 24) + ' 0" fill="none" stroke="' + (r() < .5 ? dark(c, .35) : light(c, .6)) + '" stroke-width="' + f1(.2 + r() * .3) + '" opacity=".2"/>'; } for (y = hz + 34; y < T; y += 40) out += '<path d="M0 ' + y + 'H100" stroke="' + dark(c, .4) + '" stroke-width=".35" opacity=".5"/>'; }
      if (sur[0] === 'table' || sur[0] === 'cloth' || sur[0] === 'stone') for (i = 0; i < 90; i++) out += '<circle cx="' + f1(r() * 100) + '" cy="' + f1(hz + r() * h) + '" r="' + f1(.15 + r() * (sur[0] === 'stone' ? 1.1 : .4)) + '" fill="' + (r() < .5 ? '#fff' : dark(c, .3)) + '" opacity=".28"/>';
      if (sur[0] === 'grass') for (i = 0; i < Math.min(60, h * .7); i++) { x = r() * 98; y = hz + 2 + r() * (h - 3); out += '<path d="M' + f1(x) + ' ' + f1(y) + ' l.7 -2 l.6 2 l.8 -1.6 l.3 1.6" fill="none" stroke="' + (r() < .6 ? '#7dbb5a' : '#c6ec9d') + '" stroke-width=".4" stroke-linecap="round" opacity=".38"/>'; }
      if (sur[0] === 'sand') for (i = 0; i < 120; i++) out += '<circle cx="' + f1(r() * 100) + '" cy="' + f1(hz + 1 + r() * h) + '" r="' + f1(.15 + r() * .35) + '" fill="' + (r() < .5 ? '#fff6d8' : '#cfa75c') + '" opacity=".6"/>';
      if (sur[0] === 'water') for (i = 0; i < 26; i++) { x = r() * 88; y = hz + 3 + r() * (h - 5); out += '<path d="M' + f1(x) + ' ' + f1(y) + ' q2.5 -1.6 5 0 t5 0" fill="none" stroke="#fff" stroke-width=".5" stroke-linecap="round" opacity="' + f1(.25 + r() * .35) + '"/>'; }
      if (sur[0] === 'tile') { for (y = hz; y < T; y += 11) out += '<path d="M0 ' + y + 'H100" stroke="#fff" stroke-width=".6" opacity=".6"/>'; for (x = 0; x <= 100; x += 11) out += '<path d="M' + x + ' ' + hz + 'V' + T + '" stroke="#fff" stroke-width=".6" opacity=".6"/>'; }
      if (sur[0] === 'road' && h < 60) out += '<path d="M0 ' + (hz + h * .5) + 'H100" stroke="#fff" stroke-width="1" stroke-dasharray="6 5" opacity=".7"/>';
      if (sur[0] !== 'dark' && sur[0] !== 'space') { defs += '<radialGradient id="' + LP + '" cx=".5" cy=".42" r=".62"><stop offset="0" stop-color="#fffbe9" stop-opacity=".72"/><stop offset="1" stop-color="#fffbe9" stop-opacity="0"/></radialGradient>'; out += '<rect x="0" y="' + hz + '" width="100" height="' + h + '" fill="url(#' + LP + ')"/>'; }
      if (sur[0] !== 'space') out += '<rect x="0" y="' + hz + '" width="100" height=".6" fill="#fff" opacity=".5"/>';
    }
    defs += '<radialGradient id="' + LV + '" cx=".5" cy=".5" r=".78"><stop offset=".66" stop-color="#4a1c04" stop-opacity="0"/><stop offset="1" stop-color="#4a1c04" stop-opacity=".22"/></radialGradient>';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 ' + T + '" preserveAspectRatio="none" aria-hidden="true"><defs>' + defs + '</defs>' + out + own(name, H, T) + '<rect width="100" height="' + T + '" fill="url(#' + LV + ')"/></svg>';
  }

  /* ---------------------------------------------------------------- the helpers: emoji -> kind, color, second color, hat, extra */
  var CAST = {
    '🐶': 'flop #d9a066 #8a5a34', '🐕': 'flop #d9a066 #8a5a34', '🐱': 'point #f2a65a #ffd9ad', '🐈': 'point #f2a65a #ffd9ad', '🐰': 'long #efe6e0 #ffb9c6', '🐇': 'long #efe6e0 #ffb9c6 straw', '🐻': 'round #b97a4b #e3b688', '🧸': 'round #d9a066 #f4d3a4 night', '🐼': 'round #ffffff #2c2c34 - patch', '🐨': 'round #a9b4c0 #e7edf2', '🐯': 'point #f59b3f #fff0d8 - stripe', '🦁': 'round #f3b54d #ffe2a3 - mane', '🦊': 'point #ef7d3b #fff3e2', '🐸': 'frog #7cc957 #d8f2b4', '🐷': 'pig #ffb3c1 #ff8fa6', '🐖': 'pig #ffb3c1 #ff8fa6', '🐵': 'round #a9714a #f3cfa4', '🐒': 'round #a9714a #f3cfa4', '🐭': 'round #b9bfca #ffc6d2', '🐹': 'round #e9b36d #fff2dc visor', '🦝': 'point #9aa3ad #f3f5f7 - mask', '🐿️': 'point #c9783f #ffe3c0 straw', '🐐': 'flop #ece6dc #b7a48c - horn', '🐮': 'flop #ffffff #5a4a42 - horn', '🐔': 'bird #ffffff #ffb02e - comb', '🐧': 'bird #3d4a66 #ffb02e - belly', '🦉': 'bird #a9784c #ffb02e grad belly', '🐦': 'bird #6ab7e8 #ffb02e cap belly', '🦜': 'bird #e5533d #ffd04a pirate belly', '🦆': 'bird #ffd84d #ff9a3c', '🐬': 'fish #6fb5e6 #e8f6ff', '🐢': 'frog #6dbb7a #e2f3c9', '🦋': 'bug #aa7bd6 #ffd45c', '🐞': 'bug #e5533d #2c2c34', '🤖': 'robot #a9bfd6 #5fe0d0', '🧶': 'ball #f0789a #ffc3d2', '🚪': 'door #c98a52 #ffd45c', '🦖': 'frog #63b86a #d6f0b0', '🐲': 'frog #63b86a #d6f0b0 - horn', '🦄': 'long #ffffff #d79af0 - horn',
    '🧑‍🍳': 'kid #f6c99b #6b3f22 chef', '👩‍🍳': 'kid #c98a5b #3a2116 chef long', '👨‍🍳': 'kid #f3c092 #3a2116 chef', '🧑‍🌾': 'kid #f3c092 #a8672c straw', '👨‍🌾': 'kid #c98a5b #3a2116 straw', '👷': 'kid #e0a878 #4a2a18 hard', '🧑‍🔧': 'kid #e0a878 #3a2116 cap', '👩‍🔧': 'kid #f3c092 #b4512f cap long', '🧑‍🎨': 'kid #f3c092 #7a3f8f beret', '🧑‍🎤': 'kid #c98a5b #e2577f - quiff', '🧑‍🏫': 'kid #f3c092 #6b3f22 grad glasses', '👩‍🔬': 'kid #c98a5b #2f2320 - goggles', '🧑‍🔬': 'kid #f3c092 #6b3f22 - goggles', '🧑‍🚀': 'kid #f3c092 #6b3f22 space', '👩‍🚀': 'kid #c98a5b #2f2320 space', '👨‍🚀': 'kid #9c6440 #2f2320 space', '🧑‍🚒': 'kid #e0a878 #3a2116 fire', '👩‍🚒': 'kid #c98a5b #3a2116 fire long', '🧑‍✈️': 'kid #f3c092 #3a2116 pilot', '🧑‍✈': 'kid #f3c092 #3a2116 pilot', '👵': 'kid #f3c9a6 #e9e4ea - bun', '👴': 'kid #f3c9a6 #e9e4ea - beard', '🧔': 'kid #e0a878 #5a3420 - beard', '🧒': 'kid #e0a878 #4a2a18 cap', '👦': 'kid #c98a5b #2f2320 -', '👧': 'kid #f3c092 #a8542c - pigtails', '🧑': 'kid #c98a5b #2f2320 -', '👩': 'kid #e0a878 #3a2116 - long', '👨': 'kid #f3c092 #6b3f22 -', '🧑‍🦰': 'kid #f9d2ae #e0672f -', '🧑‍🦱': 'kid #9c6440 #2b1a12 - curls', '👨‍🦳': 'kid #e0a878 #e0a878 - beard', '🧢': 'kid #c98a5b #2f2320 cap', '🧝': 'kid #f3c092 #e6b34a elf long', '🕵️': 'kid #e0a878 #3a2116 cap'
  };
  var COATS = { chef: '#ffffff', straw: '#5b8fb9', hard: '#f79256', cap: '#4f8f6f', beret: '#aa6da3', space: '#eef2f8', fire: '#d8493a', pilot: '#31476b', grad: '#7c6bb0', elf: '#3f9a5c', '-': '#f79256' };
  var HATS = {
    chef: '<g transform="rotate(7 50 26)"><circle cx="37" cy="17" r="10" fill="#fff"/><circle cx="63" cy="17" r="10" fill="#fff"/><circle cx="50" cy="12" r="12.5" fill="#fff"/><path d="M36 14h28v14H36z" fill="#fff"/><rect x="34" y="25" width="32" height="7.5" rx="3" fill="#f79256"/><path d="M43 23v-7M50 23v-8M57 23v-7" stroke="#e3d6c6" stroke-width="1.6" stroke-linecap="round"/></g>',
    straw: '<ellipse cx="50" cy="29" rx="37" ry="7.5" fill="#e2b04c"/><path d="M31 28q2-20 19-20t19 20q-19 6-38 0z" fill="#f4cd6c"/><path d="M31.5 25q18.5 6 37 0l.5 4q-19 6-38 0z" fill="#d8493a"/>',
    hard: '<path d="M24 31q0-23 26-23t26 23z" fill="#ffc83d"/><rect x="19" y="29" width="62" height="6" rx="3" fill="#f0a91f"/><rect x="45" y="6" width="10" height="24" rx="4" fill="#ffdc78"/>',
    cap: '<path d="M25 32q0-22 25-22t25 22z" fill="#3f8f6a"/><path d="M60 28q22-1 27 6-14 3-28 0z" fill="#2f7355"/><circle cx="50" cy="10" r="2.6" fill="#b7ce63"/>',
    beret: '<ellipse cx="46" cy="20" rx="28" ry="11" fill="#aa6da3" transform="rotate(-8 46 20)"/><circle cx="42" cy="8" r="2.6" fill="#8a4f84"/>',
    grad: '<path d="M50 6 88 19 50 31 12 19z" fill="#3c3a5c"/><path d="M30 24v8q20 8 40 0v-8" fill="#4d4a74"/><path d="M84 20v13" stroke="#ffd45c" stroke-width="2.4"/><circle cx="84" cy="35" r="3" fill="#ffd45c"/>',
    fire: '<path d="M24 31q0-23 26-23t26 23z" fill="#e0483a"/><path d="M14 33q36-10 72 0-36 8-72 0z" fill="#c13a2e"/><path d="M50 12l8 5v9l-8 5-8-5v-9z" fill="#ffd45c"/>',
    pilot: '<path d="M22 24q4-14 28-14t28 14l-4 8H26z" fill="#31476b"/><path d="M27 31q23 9 46 0l-2 5q-21 6-42 0z" fill="#1c2a42"/><circle cx="50" cy="22" r="4.4" fill="#ffd45c"/>',
    elf: '<path d="M25 32Q36 6 78 6 66 14 75 32z" fill="#3f9a5c"/><circle cx="78" cy="7" r="4" fill="#ffd45c"/><rect x="22" y="28" width="56" height="7" rx="3.5" fill="#d8f2b4"/>',
    night: '<path d="M25 30Q36 6 76 12 66 18 74 32z" fill="#7c86c9"/><circle cx="78" cy="13" r="4.5" fill="#fff"/><rect x="22" y="27" width="56" height="7.5" rx="3.7" fill="#fff"/>',
    pirate: '<path d="M16 30Q50-10 84 30q-34-9-68 0z" fill="#2c2c34"/><circle cx="50" cy="17" r="4" fill="#fff"/><path d="M42 24l16 4M58 24l-16 4" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>',
    visor: '<path d="M25 30q25-12 50 0l12 5q-38-8-64 0z" fill="#fff" stroke="#d5dbe0" stroke-width="1"/>', space: ''
  };
  // a world may draw its own helper: face(mood) -> svg inside 0 0 100 100, for 'idle', 'yay' and 'oh'. Any other emoji without a drawn face shows its picture, big, with a hop and a tilt
  function ownFace(o) { return '<div class="lk-ch" data-m="idle"><svg viewBox="0 0 100 100">' + ['idle', 'yay', 'oh'].map(function (m) { return '<g class="m-' + m + '">' + o.face(m) + '</g>'; }).join('') + '</svg></div>'; }
  function picFace(e) { var src0 = ART[e.replace(/\uFE0F/g, '')]; if (!src0) return null; var im = function (t) { return '<g transform="' + t + '"><image href="data:image/webp;base64,' + src0 + '" x="6" y="6" width="88" height="88"/></g>'; }; return '<div class="lk-ch" data-m="idle"><svg viewBox="0 0 100 100"><g class="m-idle">' + im('') + '</g><g class="m-yay">' + im('rotate(-8 50 60)') + '</g><g class="m-oh">' + im('rotate(9 50 90)') + '</g></svg></div>'; }
  function helper(e) {
    if (SLEEK) return crewFace(sleekName);
    if (OWN[here] && OWN[here].face && e === HOSTS[here]) return ownFace(OWN[here]);
    var row = CAST[e] || CAST[e.replace(/\uFE0F/g, '')] || CAST[e + '\uFE0F']; if (!row) return OWN[here] ? picFace(e) : null;
    var p = row.split(' '), k = p[0], a = p[1], b = p[2], hat = p[3] || '-', x = p[4] || '', id = 'h' + (uid += 1), o = '', under = '', kid = k === 'kid', EY = kid ? 53 : 51;
    var g = '<radialGradient id="' + id + '" cx=".36" cy=".3" r=".85"><stop offset="0" stop-color="' + light(a, .42) + '"/><stop offset=".62" stop-color="' + a + '"/><stop offset="1" stop-color="' + dark(a, .2) + '"/></radialGradient>', body = 'url(#' + id + ')';
    var coat = COATS[hat] || '#f79256'; o += '<path d="M20 102q1-24 30-24t30 24z" fill="' + coat + '"/><path d="M40 80q10 10 20 0" fill="none" stroke="rgba(0,0,0,.14)" stroke-width="2.5"/>'; if (hat === 'chef') o += '<path d="M34 88h32v14H34z" fill="#054a29"/>';
    if (k === 'point') under = '<path d="M20 44 18 13 42 25z" fill="' + dark(a, .06) + '"/><path d="M80 44 82 13 58 25z" fill="' + dark(a, .06) + '"/><path d="M24 34 23.5 20 35 27z" fill="' + b + '"/><path d="M76 34 76.5 20 65 27z" fill="' + b + '"/>';
    if (k === 'round') under = (x === 'mane' ? '<circle cx="50" cy="51" r="42" fill="#c9762b"/>' : '') + '<circle cx="22" cy="25" r="12" fill="' + (x === 'patch' ? b : dark(a, .06)) + '"/><circle cx="78" cy="25" r="12" fill="' + (x === 'patch' ? b : dark(a, .06)) + '"/>' + (x === 'patch' ? '' : '<circle cx="22" cy="25" r="6.5" fill="' + b + '"/><circle cx="78" cy="25" r="6.5" fill="' + b + '"/>');
    if (k === 'long') under = '<ellipse cx="35" cy="13" rx="8" ry="21" fill="' + dark(a, .05) + '" transform="rotate(-9 35 13)"/><ellipse cx="66" cy="13" rx="8" ry="21" fill="' + dark(a, .05) + '" transform="rotate(12 66 13)"/><ellipse cx="35" cy="14" rx="4" ry="15" fill="' + b + '" transform="rotate(-9 35 14)"/><ellipse cx="66" cy="14" rx="4" ry="15" fill="' + b + '" transform="rotate(12 66 14)"/>';
    if (k === 'frog') under = '<circle cx="30" cy="25" r="13" fill="' + a + '"/><circle cx="70" cy="25" r="13" fill="' + a + '"/>';
    if (k === 'bug') under = '<path d="M36 26Q30 8 22 8M64 26Q70 8 78 8" fill="none" stroke="#5a3b28" stroke-width="3" stroke-linecap="round"/><circle cx="22" cy="8" r="4" fill="' + b + '"/><circle cx="78" cy="8" r="4" fill="' + b + '"/>';
    if (k === 'robot') under = '<path d="M50 20V8" stroke="#7d90a8" stroke-width="4"/><circle cx="50" cy="7" r="5.5" fill="#ff7f6b"/><rect x="8" y="42" width="10" height="20" rx="4" fill="#7d90a8"/><rect x="82" y="42" width="10" height="20" rx="4" fill="#7d90a8"/>';
    if (x === 'comb') under += '<path d="M38 22q0-13 7-8 4-12 9-1 8-6 7 9z" fill="#e5533d"/>'; if (k === 'fish') under += '<path d="M46 20Q50 4 66 8 60 14 62 22z" fill="' + dark(a, .1) + '"/>';
    if (kid && (x === 'long' || x === 'pigtails')) under += x === 'long' ? '<path d="M15 52q0-36 35-36t35 36v26q-8 6-14 0H29q-6 6-14 0z" fill="' + b + '"/>' : '<circle cx="13" cy="50" r="10" fill="' + b + '"/><circle cx="87" cy="50" r="10" fill="' + b + '"/>'; if (kid && x === 'bun') under += '<circle cx="50" cy="12" r="11" fill="' + b + '"/>'; if (hat === 'space') under += '<circle cx="50" cy="50" r="43" fill="#f4f7fb"/><circle cx="50" cy="50" r="43" fill="none" stroke="#c9d3e0" stroke-width="2.5"/>';
    o += under; o += k === 'robot' ? '<rect x="16" y="20" width="68" height="60" rx="17" fill="' + body + '"/><rect x="24" y="33" width="52" height="36" rx="12" fill="#24344d"/>' : k === 'door' ? '<rect x="19" y="8" width="62" height="78" rx="9" fill="' + body + '"/><rect x="27" y="15" width="46" height="18" rx="4" fill="rgba(80,40,10,.16)"/><circle cx="72" cy="66" r="4" fill="' + b + '"/>' : '<ellipse cx="50" cy="51" rx="' + (kid ? 32 : 36) + '" ry="' + (kid ? 32 : 33) + '" fill="' + body + '"/>';
    if (k === 'ball') o += '<path d="M20 40q30-20 60 0M16 54q34-16 68 0M22 68q28-12 56 0" fill="none" stroke="' + b + '" stroke-width="2.4" opacity=".8"/>';
    if (x === 'patch') o += '<ellipse cx="34" cy="50" rx="11" ry="13" fill="' + b + '" transform="rotate(18 34 50)"/><ellipse cx="66" cy="50" rx="11" ry="13" fill="' + b + '" transform="rotate(-18 66 50)"/>'; if (x === 'mask') o += '<path d="M15 50q18-14 35-3 17-11 35 3-10 15-26 9-9-5-18 0-16 6-26-9z" fill="#4d5560"/>'; if (x === 'stripe') o += '<path d="M44 19v9M50 18v11M56 19v9M17 45l9 3M83 45l-9 3" stroke="#6b3a14" stroke-width="3.4" stroke-linecap="round"/>'; if (x === 'horn') o += '<path d="M33 22Q24 14 27 4q10 5 13 16zM67 22Q76 14 73 4q-10 5-13 16z" fill="#fff0cf"/>'; if (x === 'belly') o += '<ellipse cx="34" cy="49" rx="13" ry="15" fill="#fff"/><ellipse cx="66" cy="49" rx="13" ry="15" fill="#fff"/>';
    if (/^(point|round|long|flop)$/.test(k)) o += '<ellipse cx="50" cy="66" rx="15" ry="11.5" fill="' + (x === 'patch' ? '#fff' : light(b, .35)) + '"/><ellipse cx="50" cy="60" rx="5" ry="3.6" fill="#4a2c22"/>'; if (k === 'flop') o += '<path d="M18 28Q2 38 9 62q12 4 15-10 2-14 4-22zM82 28q16 10 9 34-12 4-15-10-2-14-4-22z" fill="' + b + '"/>'; if (k === 'pig') o += '<path d="M20 34 17 15l18 7zM80 34 83 15l-18 7z" fill="' + b + '"/><ellipse cx="50" cy="63" rx="13" ry="9" fill="' + b + '"/><circle cx="45" cy="63" r="2.4" fill="#b5475f"/><circle cx="55" cy="63" r="2.4" fill="#b5475f"/>'; if (k === 'bird') o += '<path d="M41 59h18L50 71z" fill="' + b + '"/>';
    if (kid) { o += '<ellipse cx="18.5" cy="54" rx="5" ry="6.5" fill="' + a + '"/><ellipse cx="81.5" cy="54" rx="5" ry="6.5" fill="' + a + '"/>'; if (e !== '👨‍🦳') o += x === 'curls' ? '<g fill="' + b + '"><circle cx="26" cy="33" r="10"/><circle cx="38" cy="24" r="11"/><circle cx="53" cy="21" r="11"/><circle cx="67" cy="26" r="11"/><circle cx="76" cy="36" r="8"/></g>' : x === 'quiff' ? '<path d="M18 45Q14 12 52 8q34-2 30 36-10-14-26-15-18 0-38 16z" fill="' + b + '"/>' : '<path d="M18 47Q16 18 50 18t32 29q-8-14-22-16-22 1-42 16z" fill="' + b + '"/>'; if (x === 'beard') o += '<path d="M19 56q3 32 31 32t31-32q-8 9-18 7-13-5-26 0-10 2-18-7z" fill="' + b + '"/>'; if (x === 'glasses') o += '<g fill="rgba(255,255,255,.35)" stroke="#3c3a5c" stroke-width="2.6"><circle cx="37" cy="53" r="10"/><circle cx="63" cy="53" r="10"/><path d="M47 53h6"/></g>'; if (x === 'goggles') o += '<rect x="22" y="24" width="56" height="13" rx="6.5" fill="#8fd9ee" stroke="#4d5f73" stroke-width="2.6"/>'; }
    if (k === 'fish') o += '<path d="M22 60q28 22 56 0-6 24-28 24T22 60z" fill="' + b + '"/>';
    if (HATS[hat]) o += HATS[hat];
    var eyeY = k === 'frog' ? 25 : k === 'robot' ? 48 : EY, dx = k === 'frog' ? 20 : 14, col = k === 'robot' ? b : '#3b2114', white = k === 'frog' ? '<circle cx="' + (50 - dx) + '" cy="' + eyeY + '" r="8.5" fill="#fff"/><circle cx="' + (50 + dx) + '" cy="' + eyeY + '" r="8.5" fill="#fff"/>' : '', my = k === 'robot' ? 60 : /^(point|round|long|flop)$/.test(k) ? 67 : k === 'pig' ? 76 : k === 'bird' ? 0 : 66;
    var eye = function (s) { return [50 - dx, 50 + dx].map(function (cx) { return '<ellipse cx="' + cx + '" cy="' + eyeY + '" rx="' + 5.2 * s + '" ry="' + 6.4 * s + '" fill="' + col + '"/><circle cx="' + (cx + 1.8) + '" cy="' + (eyeY - 2.3) + '" r="' + 2 * s + '" fill="#fff"/>'; }).join(''); };
    var smile = function (m) { return !my ? '' : m === 'yay' ? '<path d="M41 ' + my + 'q9 3 18 0-2 12-9 12t-9-12z" fill="#8c2f3c" stroke="' + col + '" stroke-width="2" stroke-linejoin="round"/>' : m === 'oh' ? '<ellipse cx="50" cy="' + (my + 5) + '" rx="4.4" ry="5.6" fill="#8c2f3c"/>' : '<path d="M42.5 ' + (my + 1) + 'q7.5 7.5 15 0" fill="none" stroke="' + col + '" stroke-width="2.8" stroke-linecap="round"/>'; };
    o += white + (k === 'robot' ? '' : '<ellipse cx="' + (kid ? 28 : 24) + '" cy="63" rx="6" ry="3.8" fill="rgba(240,98,120,.38)"/><ellipse cx="' + (kid ? 72 : 76) + '" cy="63" rx="6" ry="3.8" fill="rgba(240,98,120,.38)"/>');
    o += '<g class="m-idle"><g class="lk-blink" style="transform-origin:50px ' + eyeY + 'px">' + eye(1) + '</g>' + smile('idle') + '</g><g class="m-yay"><path d="M' + (44 - dx) + ' ' + (eyeY + 2) + 'q6-8 12 0M' + (44 + dx) + ' ' + (eyeY + 2) + 'q6-8 12 0" fill="none" stroke="' + col + '" stroke-width="3.4" stroke-linecap="round"/>' + smile('yay') + '</g><g class="m-oh">' + eye(1.2) + smile('oh') + '</g>';
    return '<div class="lk-ch" data-m="idle"><svg viewBox="0 0 100 100"><defs>' + g + '</defs>' + o + '</svg></div>';
  }

  /* ---------------------------------------------------------------- sound: a few voices, one per world, all made in the browser */
  var ac = null, bus = null, musicBus = null, quiet = false, inst = 'bell', key0 = 0, run = 0, lastPop = 0, clockId = null;
  var SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24], hz = function (n) { return 392 * Math.pow(2, (n + key0) / 12); };
  function audio() {
    var A = root.AudioContext || root.webkitAudioContext; if (!A) return null;
    if (!ac) { ac = new A(); bus = ac.createGain(); bus.gain.value = quiet ? 0 : 1.3; var comp = ac.createDynamicsCompressor ? ac.createDynamicsCompressor() : null; if (comp) { bus.connect(comp); comp.connect(ac.destination); } else bus.connect(ac.destination); musicBus = ac.createGain(); musicBus.gain.value = .26; musicBus.connect(bus); }
    if (ac.state === 'suspended' && ac.resume) ac.resume(); return ac;
  }
  function osc(type, f, t, d, v, to, out) { var o = ac.createOscillator(), a = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d); a.gain.setValueAtTime(.0001, t); a.gain.exponentialRampToValueAtTime(v, t + .006); a.gain.exponentialRampToValueAtTime(.0001, t + d); o.connect(a); a.connect(out || bus); o.start(t); o.stop(t + d + .03); }
  function hiss(t, d, v, f, q, type, to, out) { var n = Math.floor(ac.sampleRate * d), b = ac.createBuffer(1, n, ac.sampleRate), x = b.getChannelData(0), i; for (i = 0; i < n; i++) x[i] = Math.random() * 2 - 1; var s = ac.createBufferSource(), a = ac.createGain(), k = ac.createBiquadFilter(); s.buffer = b; k.type = type || 'bandpass'; k.frequency.setValueAtTime(f, t); if (to) k.frequency.exponentialRampToValueAtTime(to, t + d); k.Q.value = q || 1; a.gain.setValueAtTime(v, t); a.gain.exponentialRampToValueAtTime(.0001, t + d); s.connect(k); k.connect(a); a.connect(out || bus); s.start(t); }
  // one note on this world's instrument
  function note(n, t, v, out) {
    var f = hz(n);
    if (inst === 'wood') { osc('sine', f, t, .22, v, null, out); osc('sine', f * 3.9, t, .06, v * .4, null, out); }
    else if (inst === 'pluck') { osc('triangle', f, t, .34, v, null, out); osc('sine', f * 2, t, .2, v * .3, null, out); }
    else if (inst === 'chip') { osc('triangle', f, t, .16, v, null, out); osc('square', f * 2, t, .05, v * .09, null, out); }
    else if (inst === 'bubble') { osc('sine', f * .7, t, .17, v * 1.1, f * 1.5, out); }
    else { osc('sine', f, t, .55, v, null, out); osc('sine', f * 2.76, t, .28, v * .22, null, out); osc('sine', f * 5.4, t, .1, v * .1, null, out); }
  }
  // the big button sounds like the place: an engine, a splash, a coin, a chomp
  var FX = { splash: 'tank jelly frog frosting smoothie rescue mixer wheel gallery', vroom: 'bus drive hills train dispatcher pitstop recycle movers wordtrain ramp', coin: 'bank lemonade wand machine garden giftwrap eggs', chomp: 'munch pizza burger deli kitchen picnic choco candy oven lunchbox', whoosh: 'balloon zip rocket golf shootout toys stickers junk socks', zing: 'mirror zap wordlab vending reader heist duel', bell: 'hotel clocktower dayline vote snail stage scale storybook', snip: 'snip comic corners blanket clinic dragon', thud: 'towers tiny shapes blockzoo fence casefile news feelings ladybug', press: '' }, fx = 'press';
  function place(t) {
    if (fx === 'splash') { hiss(t, .42, .2, 900, .7, 'bandpass', 2600); [0, 1, 2].forEach(function (i) { osc('sine', 420 + i * 130, t + .08 + i * .07, .12, .11, 760 + i * 180); }); }
    else if (fx === 'vroom') { osc('triangle', 82, t, .5, .24, 190); osc('sine', 164, t, .5, .12, 380); hiss(t, .4, .07, 500, .8, 'lowpass', 1500); }
    else if (fx === 'coin') { osc('sine', 988, t, .1, .14); osc('sine', 1319, t + .08, .4, .14); hiss(t, .03, .08, 5000, 1); }
    else if (fx === 'chomp') { [0, .13, .26].forEach(function (d) { hiss(t + d, .08, .24, 1300, .9, 'bandpass', 420); osc('sine', 170, t + d, .07, .14, 95); }); }
    else if (fx === 'whoosh') { hiss(t, .5, .2, 500, 1.2, 'bandpass', 3800); osc('sine', 300, t, .4, .07, 900); }
    else if (fx === 'zing') { osc('sine', 520, t, .3, .12, 1560); osc('triangle', 1040, t + .06, .24, .06, 2080); }
    else if (fx === 'bell') { [0, .16].forEach(function (d) { osc('sine', 880, t + d, .5, .13); osc('sine', 2429, t + d, .2, .04); }); }
    else if (fx === 'snip') { [0, .1].forEach(function (d) { hiss(t + d, .05, .2, 4200, 1.4); osc('triangle', 1500, t + d, .04, .06, 900); }); }
    else { osc('sine', 170, t, .16, .26, 75); hiss(t, .06, .14, 900, .8); }
  }
  function sound(kind) {
    try {
      if (quiet || !audio()) return; var t = ac.currentTime + .004, now = Date.now();
      if (kind === 'pop') { run = now - lastPop < 1400 ? Math.min(run + 1, 10) : 0; lastPop = now; note(SCALE[run], t, .2); hiss(t, .03, .05, 3200, 1); }
      else if (kind === 'tick') { osc('sine', 880, t, .05, .1, 620); hiss(t, .02, .06, 2400, 1); }
      else if (kind === 'chop') { hiss(t, .09, .3, 1800, .8, 'bandpass', 500); osc('sine', 190, t, .12, .24, 80); }
      else if (kind === 'no') { osc('triangle', 260, t, .2, .15, 170); osc('triangle', 200, t + .15, .28, .13, 125); }
      else if (kind === 'ding') { note(12, t, .16); note(16, t + .08, .14); note(24, t + .16, .1); }
      else if (kind === 'toot') { osc('triangle', hz(0), t, .16, .14); osc('triangle', hz(7), t + .16, .34, .15); osc('triangle', hz(4), t + .16, .34, .09); }
      else if (kind === 'yes') { run = 0; [0, 4, 7, 12, 16].forEach(function (n, i) { note(n, t + i * .085, .17); }); [12, 16, 19, 24].forEach(function (n) { note(n, t + .46, .08); }); hiss(t + .42, .5, .05, 6500, .6, 'highpass'); }
      else if (kind === 'start') { [0, 7, 12].forEach(function (n, i) { note(n, t + i * .1, .15); }); }
      else if (kind === 'page') { note(7, t, .09); note(12, t + .07, .08); }                                      // a new line to read
      else if (kind === 'watch') { [12, 9, 7, 4].forEach(function (n, i) { note(n, t + i * .13, .13); }); }        // eyes here: a soft walk down
      else if (kind === 'turn') { [0, 4, 7].forEach(function (n, i) { note(n, t + i * .09, .17); }); [12, 16].forEach(function (n) { note(n, t + .3, .16); }); osc('sine', hz(-12), t + .3, .5, .16); }   // your turn!
      else if (kind === 'ready') { note(7, t, .1); note(14, t + .09, .11); }                                       // the big button is awake
      else if (kind === 'air') hiss(t, .12, .1, 900, .7, 'bandpass', 420);                                         // nothing there
      else if (kind === 'press') osc('sine', 330, t, .09, .13, 210);
      else if (kind === 'go') place(t);
    } catch (e) { /* no sound on this device */ }
  }
  // ---- music: every world has its own little song, made up from its name: a style, four chords, and a tune with its own rhythm. It is always the same song in
  // the same world. The mood changes it: 'play' while the child works, 'watch' (slow, no tune, no drums) while the hand shows something, 'last' (quicker, brighter).
  var PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21], PROG = [[[0, 4, 7], [-3, 0, 4], [5, 9, 12], [7, 11, 14]], [[0, 4, 7], [5, 9, 12], [0, 4, 7], [7, 11, 14]], [[0, 4, 7], [4, 7, 11], [5, 9, 12], [7, 11, 14]], [[5, 9, 12], [7, 11, 14], [4, 7, 11], [-3, 0, 4]], [[-3, 0, 4], [5, 9, 12], [0, 4, 7], [7, 11, 14]], [[0, 4, 7], [2, 5, 9], [7, 11, 14], [0, 4, 7]]], DARK = [[[-3, 0, 4], [2, 5, 9], [-3, 0, 4], [4, 7, 11]], [[-3, 0, 4], [5, 9, 12], [2, 5, 9], [4, 7, 11]]];
  //         speed, eighths in a bar, swing, low notes, chord notes, drums, dark
  var STYLE = { bounce: [98, 8, 0, [0], [2, 6]], march: [108, 8, 0, [0, 4], [2, 6]], waltz: [150, 6, 0, [0], [2, 4]], drift: [80, 8, 0, [0], 'arp'], skip: [104, 8, .3, [0, 4], [3, 7]], island: [100, 8, 0, [0, 3, 6], [2, 5, 7]], sneak: [90, 8, .2, [0, 5], [3], , 1],
    lofi: [80, 8, .24, [0, 5], [0], [[0, 5], [4], [0, 2, 4, 6]]], pulse: [104, 8, 0, [0, 2, 4, 6], [3, 6], [[0, 4], [], [2, 6]]], night: [92, 8, 0, [0], 'arp', [[0], [4], [2, 6]], 1], groove: [96, 8, .16, [0, 3, 6], [2, 7], [[0, 3], [4], [0, 1, 2, 3, 4, 5, 6, 7]]] };
  var RHYTHM = [[0, 3, 6], [0, 2, 4, 5], [0, 1, 3, 5], [2, 4, 5, 7], [0, 3, 4, 6], [1, 3, 4, 6], [0, 2, 3, 6, 7]], mood = 'play', soloNow = false, songNow = null;
  function songOf(name) {
    var h = 7, k; for (k = 0; k < name.length; k++) h = (h * 31 + name.charCodeAt(k)) % 99991; var r = rnd(h), one = function (l) { return l[Math.floor(r() * l.length)]; }, st = STYLE[one(SLEEK ? ['lofi', 'pulse', 'night', 'groove'] : ['bounce', 'march', 'waltz', 'drift', 'skip', 'island', 'sneak'])], q = 2 + Math.floor(r() * 3), tuneA = [];
    one(RHYTHM).forEach(function (b) { if (b < st[1]) { q = Math.max(0, Math.min(7, q + one([-2, -1, -1, 1, 1, 2]))); tuneA.push([b, q]); } }); return { bpm: st[0] * (.96 + r() * .08), n: st[1], swing: st[2], low: st[3], chord: st[4], drums: st[5], ch: one(st[6] ? DARK : PROG), tune: tuneA, turn: one([1, 2, -1]) };
  }
  // one bar of it, starting at time t. Returns how long it lasts
  function playBar(g, m, t) {
    var c = g.ch[m % 4], slow = mood === 'watch', step = 60 / (g.bpm * (slow ? .74 : mood === 'last' ? 1.14 : 1)) / 2, at = function (b) { return t + (b + (b % 2 && !slow ? g.swing : 0)) * step; }, part = Math.floor(m / 4) % 4, b;
    g.low.forEach(function (b, i) { if (!slow || !i) osc('sine', hz(c[i % 2 && g.low.length > 1 ? 2 : 0] - 24), at(b), i ? step * 1.6 : step * 3.4, i ? .1 : .16, null, musicBus); });
    if (slow || g.chord === 'arp') for (b = 0; b < g.n; b++) note(c[[0, 1, 2, 1][b % 4]] - (b % 4 === 0 ? 12 : 0), at(b), slow ? .055 : .045, musicBus); else g.chord.forEach(function (b) { note(c[1] - 12, at(b), .05, musicBus); note(c[2] - 12, at(b), .04, musicBus); });
    if (slow) return g.n * step;
    if (g.drums) { g.drums[0].forEach(function (b) { osc('sine', 118, at(b), .17, .3, 44, musicBus); }); g.drums[1].forEach(function (b) { hiss(at(b), .11, .13, 1900, .8, 'bandpass', 1200, musicBus); }); (mood === 'last' ? [0, 1, 2, 3, 4, 5, 6, 7] : g.drums[2]).forEach(function (b) { hiss(at(b), .035, b % 2 ? .035 : .06, 7600, 1, 'highpass', null, musicBus); }); }
    // the tune: said, answered a little higher or lower, then a rest, so it never nags
    if (part === 3 && mood !== 'last') return g.n * step;
    g.tune.forEach(function (x, i) { if (m % 4 === 3 && i > 1) return; if (part === 2 && i % 2) return; var p = PENTA[Math.max(0, Math.min(9, x[1] + (m % 4 === 2 ? g.turn : m % 4 === 3 ? -1 : 0)))]; if (x[0] % 4 === 0) p = c.concat([c[0] + 12]).sort(function (a, z) { return Math.abs(a - p) - Math.abs(z - p); })[0]; note(p, at(x[0]), .085, musicBus); if (mood === 'last' && x[0] % 4 === 0) note(p + 12, at(x[0]), .04, musicBus); });
    return g.n * step;
  }
  function tune(m) { if (m === 'play' && soloNow) m = 'last'; if (m === mood) return; mood = m; if (clockId) music(true); }
  function music(on) {
    if (clockId) { clearInterval(clockId); clockId = null; } if (!on || quiet || reduced) return;
    try { if (!audio()) return; } catch (e) { return; }
    var next = ac.currentTime + .35, bar = 0, g = songNow || songOf(here || 'sidekick');
    clockId = setInterval(function () { try { if (doc.hidden || ac.state !== 'running') { next = ac.currentTime + .2; return; } while (next < ac.currentTime + .6) { next += playBar(g, bar, next); bar += 1; } } catch (e) { clearInterval(clockId); } }, 200);
  }
  // big friendly words over the picture for a moment
  function shout(wrap, text) { if (!wrap || !wrap.appendChild) return; var e = doc.createElement('div'); e.className = 'lk-shout' + (SLEEK ? ' sl' : ''); if (SLEEK) { e.style.setProperty('--acc', SLEEK.acc); e.style.setProperty('--accink', SLEEK.accInk); } e.innerHTML = '<b>' + text + '</b>'; wrap.appendChild(e); setTimeout(function () { e.remove(); }, 1700); }

  /* ---------------------------------------------------------------- styles */
  var CSS = [
    '.lk #sk-root,#sk-root.lk{padding:2px 2px 10px}', '.lk .sk-top,.lk .sk-say{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}',
    '.lk .sk-stage-wrap{position:relative;border:0;border-radius:26px;box-shadow:0 10px 26px rgba(84,40,10,.28),0 2px 0 rgba(255,255,255,.6) inset;background:#ffe7c9}', '.lk .sk-stage{background:none!important}',
    '.lk-scene{position:absolute;inset:0;pointer-events:none}.lk-scene>svg{display:block;width:100%;height:100%}',
    '.lk-head{position:relative;container-type:inline-size;height:auto}.lk-head-in{height:' + HEAD + 'cqw;position:relative}',
    '.lk-sign{position:absolute;left:3cqw;right:14.5cqw;top:2cqw;min-height:10.4cqw;display:flex;align-items:center;gap:1.6cqw;padding:1cqw 2cqw 1cqw 3cqw;border:0;border-radius:4cqw;background:rgba(255,253,246,.96);box-shadow:0 .8cqw 1.8cqw rgba(84,40,10,.22);font:600 clamp(14px,4.1cqw,27px)/1.14 Fredoka,sans-serif;color:#1f3a2c;text-align:left;cursor:pointer}',
    '.lk-sign b{flex:1;font-weight:600}.lk-more{flex:none;min-width:8cqw;height:8cqw;border-radius:99px;display:grid;place-items:center;background:#ffb27f;color:#4a1c04;font-size:.86em}.lk-more[hidden]{display:none}',
    '.lk-mute{position:absolute;right:2.5cqw;top:2.2cqw;width:10cqw;height:10cqw;min-width:34px;min-height:34px;padding:0;border:0;border-radius:50%;background:rgba(255,253,246,.96);box-shadow:0 .8cqw 1.8cqw rgba(84,40,10,.22);display:grid;place-items:center;cursor:pointer}.lk-mute svg{width:62%;height:62%}',
    '.lk-ch{width:100%;height:100%}.lk-ch svg{width:100%;height:100%;overflow:visible;filter:drop-shadow(0 .7cqw .8cqw rgba(84,40,10,.26))}.lk-ch .m-yay,.lk-ch .m-oh{display:none}.lk-ch[data-m=yay] .m-idle,.lk-ch[data-m=oh] .m-idle{display:none}.lk-ch[data-m=yay] .m-yay,.lk-ch[data-m=oh] .m-oh{display:block}.lk-blink{animation:lk-blink 4.2s infinite}@keyframes lk-blink{0%,95%,100%{transform:scaleY(1)}97.5%{transform:scaleY(.08)}}',
    '.lk-ch[data-m=yay]{animation:lk-hop .5s ease-out 2}@keyframes lk-hop{0%,100%{transform:none}45%{transform:translateY(-18%) rotate(-3deg)}}',
    '.lk-bub{border:0!important;box-shadow:0 .9cqw 2cqw rgba(84,40,10,.24);background:#fffefa!important}',
    '.lk .sk-sprite.sk-emoji{filter:drop-shadow(0 .5cqw .5cqw rgba(84,40,10,.24))}.lk img.lk-a{display:inline-block;height:1.140em;width:1.140em;vertical-align:-.24em;pointer-events:none;-webkit-user-drag:none}.lk .sk-emoji>img.lk-a{width:100%;height:100%;display:block;vertical-align:0}',
    '.lk .sk-tap{transition:left .32s cubic-bezier(.3,1.3,.5,1),top .32s cubic-bezier(.3,1.3,.5,1),opacity .2s,filter .12s}.lk .sk-tap:active>.lk-key{transform:translateY(.7cqw);box-shadow:0 .3cqw 0 var(--kd),0 .6cqw 1cqw rgba(84,40,10,.2)}',
    '.lk-key{width:100%;height:100%;box-sizing:border-box;position:relative;display:grid;place-items:center;text-align:center;font-family:Fredoka,sans-serif;font-weight:700;line-height:1.05;color:#4a1c04;border-radius:3.6cqw;cursor:pointer;--kd:#d9cdb6;background:linear-gradient(#fff,#f6ecd9);box-shadow:0 1cqw 0 var(--kd),0 1.7cqw 1.8cqw rgba(84,40,10,.22);transition:transform .08s,box-shadow .08s}.lk-key.on{--kd:#c45d25;background:linear-gradient(#ffb885,#f58c4d)}.lk-key:before{content:"";position:absolute;left:8%;right:8%;top:8%;height:18%;border-radius:99px;background:rgba(255,255,255,.42)}.lk-key>*{position:relative}',
    '.lk .sk-bar{justify-content:center;padding:14px 4px 0}.lk .sk-check{flex:1 1 220px;max-width:420px;min-height:60px;font-size:24px;font-weight:700;color:#4a1c04;background:linear-gradient(#ffb885,#f2803f);box-shadow:0 6px 0 #c45d25,0 12px 18px rgba(84,40,10,.22)}.lk .sk-check.next{color:#0b3d22;background:linear-gradient(#d5ea86,#a9c94c);box-shadow:0 6px 0 #7f9c2f,0 12px 18px rgba(84,40,10,.2)}.lk .sk-check[disabled]{opacity:1;color:#a08c78;background:linear-gradient(#f3eadc,#e8dccb);box-shadow:0 6px 0 #d6c7b1}',
    '.lk .sk-check:not([disabled]):not(.sk-shake){animation:lk-ready 1.8s ease-in-out infinite}@keyframes lk-ready{0%,100%{transform:none}50%{transform:scale(1.018)}}.lk .sk-hint{border:0;min-height:56px;font-family:Fredoka,sans-serif;font-weight:600;font-size:17px;box-shadow:0 5px 0 #ddd0ba,0 9px 14px rgba(84,40,10,.16)}.lk .sk-back{flex:1 1 100%;justify-content:center;text-align:center;font-family:Fredoka,sans-serif;font-weight:500;font-size:18px;border-radius:20px}.lk .sk-back.good{background:#e4f3b4}.lk .sk-back.try{background:#ffe9d3}',
    '.lk .sk-card{position:relative;overflow:hidden;border:0;border-radius:28px;box-shadow:0 10px 26px rgba(84,40,10,.28);padding:0 18px 30px;background:#fffaf0;isolation:isolate}.lk .sk-card>*{position:relative}.lk .sk-card .lk-cover{position:relative;height:58vw;max-height:300px;margin:0 -18px 14px;overflow:hidden}.lk-cover .lk-scene{bottom:auto;height:auto}.lk-cover .lk-ch{position:absolute;left:50%;bottom:-4%;width:min(46vw,230px);height:min(46vw,230px);transform:translateX(-50%);animation:none!important}.lk .sk-card .sk-art{display:none}.lk .sk-card h1{color:#1f3a2c;font-weight:700}.lk .sk-card p{font-family:Fredoka,sans-serif;font-weight:500;color:#5b4636;font-size:19px}.lk .sk-card .sk-check{flex:none;width:min(100%,300px);max-width:none}',
    '.lk-slot{width:100%;height:100%;box-sizing:border-box;border-radius:50%;border:.5cqw dashed rgba(90,50,20,.55);background:rgba(255,253,246,.7)}',
    '.lk-touch{position:absolute;touch-action:none;cursor:grab;-webkit-tap-highlight-color:transparent}.lk-touch:active{cursor:grabbing}.lk-grip{position:absolute;z-index:9;width:8.4cqw;height:8.4cqw;margin:-4.2cqw 0 0 -4.2cqw;border-radius:50%;background:#fff;box-shadow:0 .7cqw 1.6cqw rgba(84,40,10,.4),0 0 0 .5cqw rgba(140,79,157,.35);display:grid;place-items:center;pointer-events:none;transition:left .12s,top .12s}.lk-grip svg{width:70%;height:70%}.lk-chev{width:100%;height:100%;display:grid;place-items:center;color:#b7ce63;font-size:3.4cqw;animation:lk-ready 1.8s infinite}',
    '.lk-big{scale:1.65}', '.lk .lk-key.on img.lk-a{filter:drop-shadow(0 0 .25cqw #fff) drop-shadow(0 0 .25cqw #fff)}',
    '.lk .sk-custom>svg{filter:drop-shadow(0 .45cqw .5cqw rgba(84,40,10,.22))}',
    '.lk-num{width:100%;height:100%;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.6cqw;text-align:center;background:#245a3e;box-shadow:0 0 0 .6cqw #c98a52,0 1.3cqw 1.6cqw rgba(84,40,10,.26);border-radius:3cqw;font-weight:700;line-height:1.05;font-family:Fredoka,sans-serif;color:#ffd45c}.lk-num small{font-size:.7em;font-weight:600;color:#e3eee8}.lk-hot{width:100%;height:100%;border-radius:2.4cqw;cursor:pointer}',
    '.k-pop,.k-grow,.k-fall,.k-rise,.k-shake,.k-bob,.k-spin,.k-glow{transform-box:fill-box;transform-origin:center}.k-pop{animation:kpop .34s cubic-bezier(.3,1.5,.5,1) backwards}@keyframes kpop{from{opacity:0;transform:scale(.3)}}.k-grow{animation:kgrow .7s cubic-bezier(.3,.8,.4,1) backwards}@keyframes kgrow{from{transform:scale(.05)}}.k-fall{animation:kfall .6s cubic-bezier(.5,0,.8,.6) backwards}@keyframes kfall{from{transform:translateY(-34px);opacity:0}}.k-rise{animation:krise 1.4s ease-in-out both}@keyframes krise{to{transform:translateY(-26px)}}',
    '.k-shake{animation:kshake .5s ease-in-out 2}@keyframes kshake{25%{transform:translateX(-1.4px) rotate(-3deg)}75%{transform:translateX(1.4px) rotate(3deg)}}.k-bob{animation:kbob 2.4s ease-in-out infinite}@keyframes kbob{50%{transform:translateY(-1.4px)}}.k-spin{animation:kspin 6s linear infinite}@keyframes kspin{to{transform:rotate(360deg)}}.k-glow{animation:kglow 1.4s ease-in-out infinite}@keyframes kglow{50%{opacity:.45}}.k-draw{stroke-dasharray:300;animation:kdraw 1.1s ease-out both}@keyframes kdraw{from{stroke-dashoffset:300}to{stroke-dashoffset:0}}',
    '.sleek{background:var(--bg1);border-radius:24px}.sleek .sk-stage-wrap{border-radius:20px;box-shadow:none;background:var(--bg1)}.sleek .sk-stage,.sleek .sk-stage *{font-family:Lexend,Fredoka,sans-serif}.sleek .sk-stage .sk-emoji{font-family:"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif}.sleek .sk-stage{color:var(--ink)}',
    '.sleek .lk-sign{background:var(--panel);color:var(--ink);border-radius:2.6cqw;box-shadow:0 0 0 .25cqw var(--line);font:500 clamp(13px,3.75cqw,25px)/1.18 Lexend,Fredoka,sans-serif}.sleek .lk-sign b{font-weight:500}.sleek .lk-more{background:var(--acc);color:var(--accink);border-radius:2cqw}.sleek .lk-mute{background:var(--panel);box-shadow:0 0 0 .25cqw var(--line);border-radius:2.6cqw}.sleek .lk-mute svg *{stroke:var(--ink)}.sleek .lk-mute svg path:first-child{fill:var(--ink)}',
    '.sleek .lk-bub{background:var(--panel)!important;box-shadow:0 0 0 .25cqw var(--line)!important;border-radius:2.8cqw!important}.sleek .lk-ch svg{filter:none}.sleek .lk-ch[data-m=yay]{animation:lk-ready .5s ease-out 2}.sleek .lk-ch[data-m=yay] .lk-ring{stroke:var(--good)}.sleek .lk-ch[data-m=oh] .lk-ring{stroke:var(--warn)}',
    '.sleek .lk-key{border-radius:2.4cqw;color:var(--ink);font-family:Lexend,Fredoka,sans-serif;font-weight:600;letter-spacing:-.01em;--kd:rgba(0,0,0,.34);background:var(--key);box-shadow:0 .7cqw 0 var(--kd),inset 0 0 0 .22cqw var(--line)}.sleek.lt .lk-key{--kd:rgba(20,24,31,.16)}.sleek .lk-key:before{display:none}.sleek .lk-key.on{color:var(--accink);background:var(--acc);box-shadow:0 .7cqw 0 var(--kd)}.sleek .lk-key.on img.lk-a{filter:none}.sleek .sk-tap:active>.lk-key{box-shadow:0 .1cqw 0 var(--kd),inset 0 0 0 .22cqw var(--line)}',
    '.sleek .lk-pick{background:var(--panel)!important;border:.3cqw solid var(--line)!important;box-shadow:none!important;border-radius:3cqw!important}.sleek .lk-slot{border:.35cqw solid var(--line);background:none}.sleek .lk-cheer{background:var(--acc)!important;color:var(--accink)!important;border:0!important;box-shadow:none!important;transform:none!important;border-radius:2cqw!important}.sleek .lk-cap{background:var(--panel)!important;border:.25cqw solid var(--line)!important;color:var(--ink)!important}.sleek .lk-cap b{color:var(--acc)!important}.sleek .lk-note{color:var(--soft)!important}.sleek .lk-chev{color:var(--acc)}.sleek .lk-grip{background:var(--acc);box-shadow:0 0 0 .5cqw rgba(255,255,255,.28),0 .8cqw 2cqw rgba(0,0,0,.4)}.sleek .lk-grip svg{stroke:var(--accink)}',
    '.sleek .lk-num{background:var(--panel);box-shadow:inset 0 0 0 .25cqw var(--line);border-radius:2.6cqw;color:var(--ink);font-family:Lexend,Fredoka,sans-serif;font-weight:600;font-variant-numeric:tabular-nums}.sleek .lk-num small{color:var(--soft);font-weight:500}.sleek .sk-custom>svg,.sleek .sk-sprite.sk-emoji{filter:none}',
    '.sleek .sk-check{min-height:58px;border-radius:14px;font-family:Lexend,Fredoka,sans-serif;font-weight:600;font-size:20px;color:var(--accink);background:var(--acc);box-shadow:none}.sleek .sk-check.next{color:#0c2a1b;background:#5ee0a0;box-shadow:none}.sleek .sk-check[disabled]{color:var(--soft);background:var(--panel);box-shadow:inset 0 0 0 1px var(--line)}.sleek .sk-hint{border-radius:14px;background:var(--panel);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line);font-family:Lexend,Fredoka,sans-serif;font-weight:500;font-size:16px}.sleek .sk-back{font-family:Lexend,Fredoka,sans-serif;font-weight:400;font-size:16px;border-radius:14px;color:#14181f}.sleek .sk-back.good{background:#c9f5de}.sleek .sk-back.try{background:#ffe0cc}',
    '.sleek .sk-card{background:var(--bg2);box-shadow:none;border-radius:22px}.sleek .sk-card h1{color:var(--ink);font-family:Lexend,Fredoka,sans-serif;font-weight:700;letter-spacing:-.02em}.sleek .sk-card p{color:var(--soft);font-family:Lexend,Fredoka,sans-serif;font-weight:400;font-size:17px}.sleek .sk-card .lk-cover .lk-ch{bottom:7%;width:min(38vw,190px);height:min(38vw,190px)}',
    '.lk-teach-box{position:absolute;left:0;right:0;top:0;height:0;z-index:46;container-type:inline-size}.lk-teach{position:absolute;left:2cqw;right:2cqw;top:1.4cqw;box-sizing:border-box;min-height:21cqw;display:flex;align-items:center;gap:2.4cqw;padding:2cqw 3cqw;border-radius:4.4cqw;background:#fffdf2;border:.9cqw solid #ffb443;box-shadow:0 1.2cqw 0 rgba(70,34,8,.35),0 3cqw 6cqw rgba(40,18,4,.35);color:#4a2412}.lk-teach b{flex:1;font:600 5.2cqw/1.18 Fredoka,sans-serif}.lk-teach b.long{font-size:4.3cqw}.lk-teach .lk-film{font-style:normal;font-size:9cqw;line-height:1}.lk-teach button{flex:none;min-height:44px;min-width:52px;border:0;border-radius:99px;padding:0 12px;font:600 15px/1 Fredoka,sans-serif;color:#7a4a22;background:#ffe9c4;cursor:pointer}.lk-teach.sl{background:#141a26;border:.5cqw solid var(--acc,#7de3ff);color:#f4f7fb;box-shadow:0 3cqw 8cqw rgba(0,0,0,.55)}.lk-teach.sl b,.lk-teach.sl button{font-family:Lexend,sans-serif;font-weight:500}.lk-teach.sl b{font-size:4.5cqw}.lk-teach.sl b.long{font-size:3.8cqw}.lk-teach.sl button{background:rgba(255,255,255,.12);color:#fff}' +
    '.lk-teach b span{display:inline-block;animation:lkWord .22s backwards}@keyframes lkWord{from{opacity:0;transform:translateY(35%)}}.lk-shout{position:absolute;inset:0;z-index:48;pointer-events:none;display:grid;place-items:center;container-type:inline-size}.lk-shout b{font:700 11cqw/1 Fredoka,sans-serif;color:#4a1c04;background:#ffd45c;border:1cqw solid #fff;border-radius:99px;padding:3.4cqw 6cqw;box-shadow:0 2cqw 5cqw rgba(40,18,4,.4);animation:lkShout 1.7s both}.lk-shout.sl b{font:700 9cqw/1 Lexend,sans-serif;background:var(--acc,#ffd45c);color:var(--accink,#111);border:0;border-radius:4cqw}@keyframes lkShout{0%{opacity:0;transform:scale(.4) rotate(-6deg)}16%{opacity:1;transform:scale(1.08) rotate(2deg)}26%,74%{opacity:1;transform:none}100%{opacity:0;transform:scale(.92) translateY(-30%)}}' +
    '.lk-shield{position:absolute;inset:0;z-index:40;cursor:default;touch-action:manipulation}.lk-watching{outline:4px solid #ffb443;outline-offset:-4px;border-radius:inherit}.lk-ghost{position:absolute;z-index:70;width:0;height:0;pointer-events:none}.lk-ghost span{position:absolute;left:-19px;top:-5px;width:56px;height:56px;font-size:50px;line-height:56px;filter:drop-shadow(0 4px 5px rgba(0,0,0,.45));transform-origin:38% 8%}.lk-ghost::before{content:"";position:absolute;left:-26px;top:-26px;width:52px;height:52px;border-radius:50%;border:5px solid #fff;box-sizing:border-box;opacity:0}.lk-ghost.tap span{animation:lkTap .3s}.lk-ghost.tap::before{animation:lkRing .45s}.lk-ghost.hold span{transform:scale(.86)}.lk-ghost.hold::before{opacity:.8}@keyframes lkTap{40%{transform:scale(.8)}}@keyframes lkRing{0%{opacity:.95;transform:scale(.4)}100%{opacity:0;transform:scale(1.5)}}' +
    '.lk-nope{position:absolute;width:9cqw;height:9cqw;margin:-4.5cqw 0 0 -4.5cqw;border-radius:50%;border:.7cqw dashed rgba(255,255,255,.95);box-shadow:0 0 0 .3cqw rgba(40,20,10,.35);z-index:30;pointer-events:none;animation:lkNope .46s ease-out both}@keyframes lkNope{0%{opacity:.95;transform:scale(.5)}40%{transform:scale(1) translateX(-6%)}70%{transform:scale(1) translateX(6%)}100%{opacity:0;transform:scale(1.05)}}' +
    '.lk-pill{position:absolute;right:10px;z-index:60;min-height:56px;padding:0 24px;border:0;border-radius:99px;font:700 20px/1 Fredoka,sans-serif;color:#4a1c04;background:linear-gradient(#ffb885,#f2803f);box-shadow:0 5px 0 #c45d25,0 12px 24px rgba(40,18,4,.45),0 0 0 4px rgba(255,255,255,.75);cursor:pointer;animation:lk-ready 1.2s ease-in-out infinite}.lk-pill[hidden]{display:none}.lk-pill.next{color:#0b3d22;background:linear-gradient(#d5ea86,#a9c94c);box-shadow:0 5px 0 #7f9c2f,0 12px 24px rgba(40,18,4,.45),0 0 0 4px rgba(255,255,255,.75)}.lk-pill.sl{font-family:Lexend,Fredoka,sans-serif;font-weight:600;border-radius:16px;color:var(--accink,#14181f);background:var(--acc,#ffb020);box-shadow:0 10px 26px rgba(0,0,0,.5),0 0 0 3px rgba(255,255,255,.3)}.lk-pill.sl.next{color:#0c2a1b;background:#5ee0a0}',
    '.lk .sk-label{color:inherit}.lk .sk-badge{background:#8c4f9d}', '@media (prefers-reduced-motion:reduce){.lk *,.lk{animation:none!important}}'
  ].join('\n');

  /* ---------------------------------------------------------------- pictures for emoji, wherever a shell writes one */
  var EMO = null; try { EMO = new RegExp('\\p{Extended_Pictographic}\\uFE0F?(?:\\u200D\\p{Extended_Pictographic}\\uFE0F?)*', 'gu'); } catch (e) { EMO = null; }
  var src = function (e) { var v = ART[e.replace(/\uFE0F/g, '')]; return v && (v.charAt(0) === '+' ? 'data:image/svg+xml;base64,' + v.slice(1) : 'data:image/webp;base64,' + v); };
  function swapText(n) {
    var t = n.nodeValue, up = n.parentNode; if (!t || !up || !EMO) return; EMO.lastIndex = 0; if (!EMO.test(t)) return; EMO.lastIndex = 0;
    if (up.namespaceURI === 'http://www.w3.org/2000/svg') { // an emoji alone in an SVG <text> becomes an <image> in the same place
      var one = t.trim(), s = src(one); if (!s || up.tagName !== 'text' || up.childNodes.length !== 1) return; var fs = parseFloat(up.getAttribute('font-size')) || 6, x = parseFloat(up.getAttribute('x')) || 0, y = parseFloat(up.getAttribute('y')) || 0, an = up.getAttribute('text-anchor'), im = doc.createElementNS('http://www.w3.org/2000/svg', 'image'), w = fs * 1.16;
      im.setAttribute('href', s); im.setAttribute('x', an === 'middle' ? x - w / 2 : an === 'end' ? x - w : x); im.setAttribute('y', y - fs * .98); im.setAttribute('width', w); im.setAttribute('height', w); ['transform', 'opacity', 'style'].forEach(function (k) { if (up.getAttribute(k)) im.setAttribute(k, up.getAttribute(k)); }); up.parentNode.replaceChild(im, up); return;
    }
    var out = doc.createDocumentFragment(), at = 0, any = false; t.replace(EMO, function (m, i) { var s2 = src(m); if (!s2) return m; any = true; if (i > at) out.appendChild(doc.createTextNode(t.slice(at, i))); var im2 = doc.createElement('img'); im2.className = 'lk-a'; im2.alt = ''; im2.draggable = false; im2.src = s2; out.appendChild(im2); at = i + m.length; return m; });
    if (!any) return; if (at < t.length) out.appendChild(doc.createTextNode(t.slice(at))); up.replaceChild(out, n);
  }
  function swapAll(el) { if (el.nodeType === 3) { swapText(el); return; } if (el.nodeType !== 1 || (el.classList && el.classList.contains('lk-scene'))) return; var w = doc.createTreeWalker(el, 4), list = [], n; while ((n = w.nextNode())) list.push(n); list.forEach(swapText); }

  /* ---------------------------------------------------------------- putting it on */
  var SPK = function (on) { return '<svg viewBox="0 0 24 24" fill="none" stroke="#1f3a2c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z" fill="#1f3a2c"/>' + (on ? '<path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>' : '<path d="M16 9.5l5 5M21 9.5l-5 5"/>') + '</svg>'; };
  function sentences(text) { return String(text || '').replace(/([.!?])\s+(?=[A-Z0-9])/g, '$1\u0001').split('\u0001').map(function (s) { return s.trim(); }).filter(Boolean); }
  var plainOf = function (s) { return s.replace(/\{(\d+)\/(\d+)\}/g, '<sup>$1</sup>&frasl;<sub>$2</sub>'); }, esc = function (s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
  var ready = false, styled = null;
  function dress(name) {
    here = name;
    if (SLEEK) sleekName = name;
    if (!doc || !doc.getElementById) return; var row = (WORLDS[name] || '|||bell|0').split('|'); inst = row[4] || 'bell'; key0 = +row[5] || 0; fx = Object.keys(FX).filter(function (k) { return (' ' + FX[k] + ' ').indexOf(' ' + name + ' ') >= 0; })[0] || 'press'; songNow = songOf(name);
    var host = doc.getElementById('sk-root'); if (!host) return; host.classList.add('lk'); if (ready) return; ready = true;
    var face = '', k = SLEEK, fonts = root.__SK_SLEEK_FONTS || {}; if (k) { Object.keys(fonts).forEach(function (w) { face += '@font-face{font-family:Lexend;font-weight:' + w + ';font-display:block;src:url(data:font/woff2;base64,' + fonts[w] + ') format("woff2")}'; }); host.classList.add('sleek'); if (k.light) host.classList.add('lt'); [['bg1', k.bg1], ['bg2', k.bg2], ['ink', k.ink], ['soft', k.soft], ['panel', k.panel], ['key', k.key], ['line', k.line], ['acc', k.acc], ['accink', k.accInk], ['good', k.good], ['warn', k.warn]].forEach(function (v) { host.style.setProperty('--' + v[0], v[1]); }); }
    styled = doc.createElement('style'); styled.textContent = face + CSS; doc.head.appendChild(styled);
    if (root.MutationObserver) new MutationObserver(function (list) { list.forEach(function (m) { if (m.type === 'characterData') swapText(m.target); else Array.prototype.forEach.call(m.addedNodes, function (n) { if (n.isConnected) { swapAll(n); } }); }); }).observe(host, { childList: true, characterData: true, subtree: true });
    host.style.position = 'relative'; try { inSight(host); } catch (e) { /* the plain button is still there */ }
    var woke = false; doc.addEventListener('pointerdown', function (e) { if (!woke) { woke = true; music(true); } var el = e.target.closest && e.target.closest('.sk-check,.sk-hint'); if (el && !el.disabled) sound(el.classList.contains('sk-check') && !/^next|play|again/i.test(el.textContent.trim()) ? 'go' : 'press'); }, true);
  }
  // the big button is always in sight. On a big screen the game is only as wide as fits the screen's height; and when the button is
  // still below the edge (a short window, a page that scrolls), a copy of it floats where the child is looking. Works inside the app's frame:
  // an IntersectionObserver knows what part of the game is really on the screen.
  function inSight(host) {
    var told = false, fit = function () { var h = (root.screen && root.screen.availHeight) || 0; if (told) { host.removeAttribute('data-own-width'); return; } host.setAttribute('data-own-width', ''); host.style.maxWidth = root.innerWidth > 480 && h > 500 ? Math.max(330, Math.min(760, Math.round((h - 230) / 1.76))) + 'px' : ''; }; fit(); root.addEventListener('resize', fit); root.addEventListener('message', function (e) { if (e && e.data && e.data.type === 'fit' && !told) { told = true; fit(); } });   // the app says how tall the game may be: then it decides
    if (!root.IntersectionObserver) return;
    var pill = doc.createElement('button'), low = 0, seen = true, since = 0, steps = [], i; pill.type = 'button'; pill.className = 'lk-pill' + (SLEEK ? ' sl' : ''); if (SLEEK) { pill.style.setProperty('--acc', SLEEK.acc); pill.style.setProperty('--accink', SLEEK.accInk); } pill.hidden = true; pill.setAttribute('aria-hidden', 'true'); pill.tabIndex = -1; doc.body.appendChild(pill); for (i = 0; i <= 50; i++) steps.push(i / 50);
    new IntersectionObserver(function (l) { var e = l[l.length - 1]; low = e.intersectionRect.bottom; }, { threshold: steps }).observe(host);
    var btn = null, eye = new IntersectionObserver(function (l) { seen = l[l.length - 1].intersectionRatio > 0.55; }, { threshold: [0, 0.55, 1] });
    pill.addEventListener('click', function () { if (btn && !btn.disabled) btn.click(); });
    var slept = true, tick = function () { var b = host.querySelector('.sk-bar .sk-check'); if (!host.isConnected) return; if (b) { if (slept && !b.disabled && !b.classList.contains('next')) sound('ready'); slept = b.disabled; } if (b !== btn) { if (btn) eye.unobserve(btn); btn = b; seen = true; if (b) eye.observe(b); } var want = !!(b && !b.disabled && !seen && low > 120 && b.offsetParent); if (!want) { since = 0; pill.hidden = true; } else { since += 1; if (since > 2) { if (pill.hidden) sound('ding'); pill.hidden = false; pill.textContent = b.textContent; pill.classList.toggle('next', b.classList.contains('next')); pill.style.top = Math.round(low - 68) + 'px'; pill.style.right = Math.max(8, Math.round(root.innerWidth - host.getBoundingClientRect().right + 10)) + 'px'; } } };
    root.setInterval(tick, 200);
  }
  function cover(host, name, face) { var c = doc.createElement('div'); c.className = 'lk-cover'; c.innerHTML = '<div class="lk-scene">' + paint(name, 74) + '</div>' + (face || ''); host.insertBefore(c, host.firstChild); }

  // hands on the picture for shells whose controls are keys: a slide, a swipe or a tap on the picture presses the same keys.
  // [key that must be showing, area x, y, w, h, what the gesture does]
  var DIAL = { scrub: { x: ['less', 'more'] }, per: 5, tap: 'more' }, HANDS = {
    eggs: [['less', 25, 93, 50, 15, DIAL]], picnic: [['less', 17, 91, 66, 22, DIAL]], bus: [['less', 17, 99, 66, 22, DIAL]], scale: [['less', 17, 98, 66, 23, DIAL]],
    drive: [['west', 20, 34, 76, 70, { left: 'west', right: 'east', up: 'north', down: 'south' }]],
    dragon: [['less', 2, 28, 96, 60, { scrub: { x: ['less', 'more'] }, per: 6 }]],
    smoothie: [['up', 30, 30, 48, 58, { scrub: { y: ['down', 'up'] }, per: 5 }]],
    garden: [['rowLess', 4, 28, 92, 60, { scrub: { x: ['colLess', 'colMore'], y: ['rowMore', 'rowLess'] }, per: 7 }], ['one', 4, 28, 92, 60, { tap: 'one' }]],
    vote: [['up1', 14, 30, 74, 74, { tap: function (x) { return 'up' + (x < 38 ? 1 : x < 62 ? 2 : 3); } }]],
    rocket: [['moreH', 4, 37, 62, 49, { tap: function (x) { return x < 24 ? 'moreH' : x < 46 ? 'moreT' : 'moreO'; } }], ['moreT', 10, 37, 48, 49, { tap: function (x) { return x < 33 ? 'moreT' : 'moreO'; }, not: 'moreH' }]],
    tank: [['one', 3, 28, 94, 60, { tap: 'one' }]], fence: [['one', 3, 28, 94, 58, { tap: 'one' }]], socks: [['pair', 3, 28, 94, 52, { tap: 'pair' }]] };
  function hands(stage, name) {
    (HANDS[name] || []).forEach(function (h) { var o = { x: h[1], y: h[2], w: h[3], h: h[4], z: 8 }, k, sp = function (id) { var q = stage.sprites[id]; return !!q && !q.el.classList.contains('sk-hidden'); }; for (k in h[5]) o[k] = h[5][k]; o.on = function () { return sp(h[0]) && !(o.not && sp(o.not)); }; S.shell.kit.touch(stage, o); });
  }
  function frameStage(stage, name, round, solo) {
    var last = null, wrap = null, bubbles = 0, baseDone = false, H = round.height || 124;
    var mkBlock = stage.block.bind(stage), mkSprite = stage.sprite.bind(stage), over = /\|over\|/.test(WORLDS[name] || '');
    stage.block = function (o) {
      var b;
      if (!baseDone && !o.x && !o.y && o.w === 100 && o.h >= 100) { baseDone = true; b = mkBlock(o); if (!over) { b.el.style.background = 'none'; var set0 = b.set; b.set = function (n) { if (n && n.color) { n = Object.assign({}, n); delete n.color; } return set0(n); }; } return b; }
      if (o.border === 'border' && /^rgba\(255,255,255/.test(String(o.color)) && o.h < 30) { b = mkBlock(o); b.el.classList.add('lk-bub'); bubbles += 1; return b; }
      return mkBlock(o);
    };
    stage.sprite = function (o) {
      if (o && o.emoji === '💭' && last && (o.size || 0) < 7) { // the little mood cloud: the helper's own face does that now
        var m = mkSprite(o), who = last; m.el.style.display = 'none'; m.set = function (n) { if (n && n.emoji) { var c = who.el.querySelector('.lk-ch'); if (c) { c.setAttribute('data-m', /[🎉😍😋🤩👏💖😀😴⭐]/u.test(n.emoji) ? 'yay' : /[🤔🥵🥶😮😢]/u.test(n.emoji) ? 'oh' : 'idle'); if (/🤔|🎉|😍/u.test(n.emoji)) { var mine = c; setTimeout(function () { if (mine.isConnected && n.emoji !== '🎉') mine.setAttribute('data-m', 'idle'); }, 2600); } } } return m; }; return m;
      }
      var face = o && o.emoji && o.float && (o.size || 0) >= 8 && o.emoji !== '👆' && !(name === 'bank' && o.x >= 14) ? helper(o.emoji) : null;   // in the toy shop only the helper gets a face, not the toy for sale
      if (face) {
        var big = o.size < 10.5 ? 17.5 : o.size * 1.24, q = Object.assign({}, o, { html: face, w: big, h: big }); delete q.emoji; if (o.size < 10.5) { q.y = o.y - 1.6; if (o.x < 14) q.x = 10.8; }
        var sp = mkSprite(q), set1 = sp.set; sp.emoji = o.emoji; sp.set = function (n) { if (n && n.emoji != null) { var fc = helper(n.emoji); sp.emoji = n.emoji; n = Object.assign({}, n); if (fc) { n.html = fc; n.w = n.h = big; delete n.emoji; } } return set1.call(sp, n); };
        if (o.x < 14) last = sp; return sp;
      }
      if (o && /^star\d$/.test(o.id || '') && o.emoji === '⚪') { o = Object.assign({}, o, { html: '<div class="lk-slot"></div>', w: 4.6, h: 4.6, y: name === 'shootout' || o.x < 60 ? o.y : 1.9 }); delete o.emoji; }
      else if (o && /^star\d$/.test(o.id || '') && o.x > 60) o = Object.assign({}, o, { size: 4.6, y: 1.9 });
      return mkSprite(o);
    };
    // no robot voice, so no speaker buttons
    var quietSprite = stage.sprite; stage.sprite = function (o) { var sp = quietSprite(o); if (!S.shell.voice && o && /^(ear|hear|listen)$/.test(o.id || '')) sp.el.style.display = 'none'; return sp; };
    // the pointing hand points at things from below and to the right, so it never sits on the words
    // in the opening round the thing to tap is big until it has been tapped three times
    var WARM = { blanket: 'pet', munch: 'pet', tank: 'pet', snail: 'bell', zap: 'lamp' }[name] || '';
    var hand0 = stage.sprite; stage.sprite = function (o) { var sp = hand0(o); if (o && o.id && o.hidden && WARM.split(' ').indexOf(o.id) >= 0) { var left = 3; sp.el.classList.add('lk-big'); sp.el.addEventListener('click', function () { left -= 1; if (left <= 0) sp.el.classList.remove('lk-big'); }); } if (o && o.emoji === '👆' && !o.id) { var mv = sp.moveTo; sp.moveTo = function (x, y, p) { return mv.call(sp, Math.min(96, x + 3.4), Math.min(H - 3.4, y + 3.2), p); }; } return sp; };
    // the scene behind the stage, and the sign above it
    wrap = stage.el.parentNode; if (!wrap || !wrap.classList || !wrap.classList.contains('sk-stage-wrap')) return;
    var sc = doc.createElement('div'); sc.className = 'lk-scene'; sc.innerHTML = paint(name, H); wrap.insertBefore(sc, stage.el);
    var list = sentences(round.say), i = 0, picked = 0, gateN = !solo && /^Pick /.test(list[0] || '') && list.length > 1 ? 2 : 0, back = round.back && gateN ? list.splice(0, gateN) : null, head = doc.createElement('div'); if (back) { gateN = 0; if (!list.length) list = sentences(round.askNow ? round.askNow() : ''); } head.className = 'lk-head';
    head.innerHTML = '<div class="lk-head-in"><button type="button" class="lk-sign" aria-label="Read the next step"><b></b><span class="lk-more">▶</span></button><button type="button" class="lk-mute" aria-label="Sound on or off">' + SPK(!quiet) + '</button></div>'; wrap.insertBefore(head, stage.el);
    var sign = head.querySelector('.lk-sign'), b0 = sign.querySelector('b'), more = sign.querySelector('.lk-more'), mute = head.querySelector('.lk-mute');
    var show = function () { b0.innerHTML = plainOf(esc((list[i] || '').replace(/^(Then|And then|But) (\S)/, function (m, a, c) { return c.toUpperCase(); }))); more.hidden = list.length < 2 || i < gateN; }; show();
    var step = function (n) { i = n; show(); if (!reduced && b0.animate) b0.animate([{ opacity: 0, transform: 'translateY(30%)' }, { opacity: 1, transform: 'none' }], { duration: 220 }); };
    sign.addEventListener('click', function () { if (list.length > 1 && i >= gateN) { sound('tick'); step(i + 1 < list.length ? i + 1 : gateN); } });
    mute.addEventListener('click', function () { quiet = !quiet; mute.innerHTML = SPK(!quiet); if (bus) bus.gain.value = quiet ? 0 : 1.3; if (quiet) { music(false); try { root.speechSynthesis.cancel(); } catch (e) { /* fine */ } } else { sound('ding'); music(true); } });
    if (gateN) stage.el.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-sk-id]'), id = t && t.getAttribute('data-sk-id'); if (!id) return; if (/^pick\d/.test(id) && i === 0) step(1); else if (id === 'play') setTimeout(function () { var p = stage.sprites.play; if (i < gateN && (!p || p.el.classList.contains('sk-hidden') || (stage.get('state') && stage.get('state').data.started))) step(gateN); }, 30); });
    // longer explanations turn their own pages, slowly, until the child has started
    var auto = setInterval(function () { if (!stage.el.isConnected) { clearInterval(auto); return; } if (i >= gateN && i + 1 < list.length) step(i + 1); else if (i + 1 >= list.length) clearInterval(auto); }, 6500);
  }

  // ---- "Let's do one together". When a child misses twice in a round, the game teaches: a problem of the same kind is set up, a hand
  // plays it slowly while the lines are read aloud, and then the child's own round comes back with the help left on. Nothing in it is counted.
  //   the problem   def.demo(i) (core.js picks a sister round), or another guided round for shells that build their own rounds
  //   the words     cfg.lesson(G) in the world: 2 or 3 short lines made from the numbers in G.r (best); or teachMe: ['First ...', 'Then ...'] on a
  //                 round or on the game; or else the round's first hint. Lines are read while the steps play. A step may
  //                 carry its own line: { tap: 'tens', times: 3, say: 'Three tens.' }
  var LESSON = { speed: 1, after: 2, intro: true };
  function together(def, dressUp) {
    var rec = null, n = 0, timer = null, down = 0; doc.addEventListener('pointerdown', function () { down = Date.now(); }, true); ['pointerup', 'pointercancel', 'click'].forEach(function (t) { root.addEventListener(t, function () { down = 0; }, true); });
    var game = function () { return root.__SK && root.__SK.game && root.__SK.game(); };
    def.rounds.forEach(function (r, i) {
      var miss = r.onMiss;
      r.onMiss = function (stage, sk, info) {
        if (miss) miss.call(r, stage, sk, info); var g = game(); if (!g || !g.lesson || g.teaching) return; if (g.record !== rec) { rec = g.record; n = 0; } n += 1; if (n < LESSON.after) return;
        var mine = g.record; clearTimeout(timer); if (r.phase !== 'solo') { g.showMe = function () { start(g, i, r); }; g.hintButton.textContent = '🎬 Show me'; }
        var go = function () { if (g.record !== mine || mine.solved || mine.gaveUp || g.teaching || g.stage !== stage) return; if (down && Date.now() - down < 4000 / LESSON.speed) { timer = setTimeout(go, 400 / LESSON.speed); return; } start(g, i, r); }; timer = setTimeout(go, 3000 / LESSON.speed);
      };
    });
    // the first round opens with "Watch one first!": after the warm-up the hand plays one example and says what to do. Never when a robot plays.
    var r0 = def.rounds[0], shown = false, intro = function (wait) { var g = game(); if (shown || !LESSON.intro || !g || !g.lesson || g.index !== 0 || g.teaching || root.__SK.driven) return; shown = true; setTimeout(function () { if (g.index === 0 && g.record && !g.record.attempts && !g.teaching && !root.__SK.driven) start(g, 0, r0, true); }, wait / LESSON.speed); };
    if (r0 && r0.phase !== 'solo') { if (r0.gated) r0.started = function () { intro(900); }; else { var set0 = r0.setup; r0.setup = function (stage, sk) { var out = set0.call(r0, stage, sk); intro(1500); return out; }; } }
    var start = function (g, i, r, first) {
      clearTimeout(timer); var demo = null, own = true, same = false, k;
      if (def.demo) { try { demo = def.demo(i, first); dressUp(demo); same = !!demo.same; } catch (e) { demo = null; if (root.console) root.console.warn('lesson', e && e.message); } }
      if (!demo) { own = false; for (k = i - 1; k >= 0 && !demo; k--) if (def.rounds[k].phase !== 'solo') demo = def.rounds[k]; for (k = i + 1; k < def.rounds.length && !demo; k++) if (def.rounds[k].phase !== 'solo') demo = def.rounds[k]; if (!demo) return; }
      var T = g.lesson(demo, { back: 'Your turn!', keepHint: !first && r.phase !== 'solo', hintLabel: '🎬 Show me', onEnd: function () { if (r.phase !== 'solo') g.showMe = function () { start(g, i, r); }; } }); if (!T) return; n = 0; g.hintButton.hidden = true;
      var ui = lessonUi(g, T), alive = function () { return g.teaching === T && g.stage === T.stage; }, pend = null, end0 = T.end; T.ui = ui;
      T.end = function () { ui.close(); pend = null; if (r.comeBack) r.comeBack(); tune('play'); end0(); sound('turn'); shout(g.wrap, 'Your turn!'); };
      ui.skip.addEventListener('click', function () { T.end(); });
      var wait = function (ms, fn) { var id, go = function () { clearTimeout(id); if (pend !== go) return; pend = null; if (alive()) fn(); }; pend = go; id = setTimeout(go, ms / LESSON.speed / (first ? 1.2 : 1)); };
      ui.shield.addEventListener('pointerdown', function () { if (pend && !T.done) pend(); });   // a tap turns the page
      // a line is read aloud; the hand starts moving part way through it, and the next line waits until this one is over
      var over = 0, long = function (line) { return Math.max(1900, 900 + String(line).split(/\s+/).length * 330); }, say = function (line, then, soon) { var ms = long(line); over = Date.now() + ms / LESSON.speed / (first ? 1.2 : 1); ui.say(line); sound('page'); if (then) wait(soon ? Math.max(1300, ms * 0.5) : ms, then); }, quietly = function (fn) { var left = (over - Date.now()) * LESSON.speed * (first ? 1.2 : 1); if (left > 60) wait(left, fn); else fn(); };
      var plan = []; try { plan = typeof demo.solution === 'function' ? demo.solution(T.stage, g.sk) : demo.solution; } catch (e) { plan = []; } plan = (plan || []).slice();
      // the lines are spread over the presses: the first before the first press, the next one half way ... or exactly after `at` presses: { at: 10, say: 'Ten is full!' }
      var idea = first ? (demo.how || sentences(demo.say).slice(0, 2)) : demo.lines ? [].concat(demo.lines) : (demo.hints || []).slice(0, 1), size = function (s) { return s && s.wait != null ? 0 : s && s.tap != null ? (s.times || 1) : 1; }, total = plan.reduce(function (n, s) { return n + size(s); }, 0), words = [], cut = [], seen = 0;
      var marks = plan.some(function (s) { return s && s.say; }) ? [] : idea.map(function (l, q) { return typeof l === 'object' ? { at: Math.max(0, Math.min(total, l.at || 0)), say: l.say } : { at: Math.floor(q * total / idea.length), say: l }; });
      plan.forEach(function (s) { var left = size(s), first = true; do { var line = marks.filter(function (m) { return !m.used && m.at <= seen && (left > 0 || m.at < seen); }).map(function (m) { m.used = true; return m.say; }).join(' '), nxt = marks.filter(function (m) { return !m.used && m.at > seen && m.at < seen + left; })[0], take = nxt ? nxt.at - seen : left; words.push([first && s && s.say, line].filter(Boolean).join(' ')); cut.push(take !== left || !first ? Object.assign({}, s, { times: take }) : s); seen += take; left -= take; first = false; } while (left > 0); });
      plan = cut; marks.forEach(function (m) { if (!m.used) { plan.push({ wait: 200 }); words.push(m.say); } });
      var step = function (q) {
        if (q >= plan.length) { quietly(function () { wait(350, press); }); return; } var run = function () { var list; try { list = root.__SK.act(plan[q]); } catch (e) { step(q + 1); return; } doAll(plan[q], list, 0, function () { wait(words[q + 1] ? 420 : 160, function () { step(q + 1); }); }); };
        if (words[q]) quietly(function () { say(words[q], run, true); }); else run();
      };
      // the hand: goes to the place, presses, and the real thing happens (the same taps and drags a child makes)
      var doAll = function (st, list, j, then) {
        var a = list[j]; if (!a) { then(); return; } var next = function (ms) { wait(ms, function () { doAll(st, list, j + 1, then); }); };
        if (a.type === 'wait') { next(a.ms); return; }
        // a step can say how a child would do it: { drag: 'chop', toXY: [...], show: [x1, y1, x2, y2] } makes the hand swipe there, and the step happens at the end of the swipe
        if (st.show && !a.shown) { var S0 = T.stage.toClient(st.show[0], st.show[1]), S1 = T.stage.toClient(st.show[2], st.show[3]), g0 = 0; ui.to(S0.x, S0.y, 420); wait(460, function () { ui.press(true); var slide = function () { g0 += 1; var e = g0 / 12, x5 = S0.x + (S1.x - S0.x) * e, y5 = S0.y + (S1.y - S0.y) * e; ui.to(x5, y5, 0); if (g0 < 12) wait(28, slide); else { ui.press(false); a.shown = true; doAll(st, list, j, then); } }; slide(); }); return; }
        if (a.type === 'click') { var el = st.tap != null ? ((T.stage.handles[st.tap] || {}).el || g.root && g.root.querySelector('[data-sk-id="' + st.tap + '"]') || doc.querySelector('[data-sk-id="' + st.tap + '"]')) : ui.under(a.at.x, a.at.y), quick = j > 0 && list.length > 3; if (!el) { next(0); return; }
          var b = el.getBoundingClientRect(), x = st.tap != null ? b.left + b.width / 2 : a.at.x, y = st.tap != null ? b.top + b.height / 2 : a.at.y, move = ui.to(x, y, j ? 150 : 460); wait(j ? (move ? 170 : 20) : 480, function () { ui.press(); ['pointerdown', 'pointerup'].forEach(function (t) { try { el.dispatchEvent(new root.PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: y })); } catch (e) { /* an old browser */ } }); el.dispatchEvent(new root.MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y })); next(quick ? Math.max(130, 420 - j * 60) : 430); }); return; }
        var sp = T.stage.sprites[st.drag != null ? st.drag : st.slide], de = sp && sp.el; if (!de) { next(0); return; }
        var fire = function (type, x2, y2) { var e; try { e = new root.PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', isPrimary: true, button: 0, clientX: x2, clientY: y2 }); } catch (err) { return; } de.dispatchEvent(e); };
        var hid = !!a.shown; if (!hid) ui.to(a.from.x, a.from.y, 420); wait(hid ? 10 : 450, function () { if (!hid) ui.press(true); fire('pointerdown', a.from.x, a.from.y); var s = 0, N = LESSON.speed > 4 || hid ? 4 : 16, glide = function () { s += 1; var f = s / N, e = f * f * (3 - 2 * f), x3 = a.from.x + (a.to.x - a.from.x) * e, y3 = a.from.y + (a.to.y - a.from.y) * e; if (!hid) ui.to(x3, y3, 0); fire('pointermove', x3, y3); if (s < N) wait(hid ? 8 : 42, glide); else { fire('pointerup', a.to.x, a.to.y); ui.press(false); next(420); } }; glide(); });
      };
      var press = function () {
        var b = g.checkButton.getBoundingClientRect(); ui.to(b.left + b.width / 2, b.top + b.height / 2, 420); wait(460, function () { ui.press(); sound('go'); var ok = false; try { var res = demo.check(T.stage, g.sk); ok = res === true || !!(res && res.ok === true); } catch (e) { ok = false; } T.ok = ok; ui.hide(); if (!ok && root.console) root.console.warn('lesson did not reach the answer');
          T.stage.lock(); if (ok) { T.stage.burst(50, T.stage.H / 2, ['⭐', '✨', '🎉']); if (own && demo.onWin) { try { demo.onWin(T.stage, g.sk); } catch (e2) { if (root.console) root.console.warn('lesson', e2 && e2.message); } } else sound('yes'); }
          wait(700, function () { say(demo.win || 'That is how it goes!'); wait(1500, function () { ui.done(); T.finish('Now you try!'); }); }); });
      };
      tune('watch'); sound('watch'); if (first) say('Watch one first!', function () { step(0); }); else say(same ? 'Let’s do this one together. Watch!' : 'Let’s do one together. Watch!', function () { var ask = demo.askNow ? demo.askNow() : sentences(demo.say).pop(); if (ask) say(ask, function () { step(0); }); else step(0); });
    };
    return start;
  }
  function lessonUi(g, T) {
    var wrap = T.stage.el.parentNode, host = doc.getElementById('sk-root') || wrap, bar = doc.createElement('div'), shield = doc.createElement('div'), hand = doc.createElement('div'), px = null, py = null;
    bar.className = 'lk-teach' + (SLEEK ? ' sl' : ''); bar.setAttribute('role', 'status'); bar.innerHTML = '<i class="lk-film">🎬</i><b></b><button type="button" data-sk-id="lesson-skip" aria-label="Skip the example">Skip</button>'; shield.className = 'lk-shield'; hand.className = 'lk-ghost'; hand.innerHTML = '<span>👆</span>'; hand.style.opacity = 0;
    wrap.classList.add('lk-watching'); var box = doc.createElement('div'); box.className = 'lk-teach-box'; box.appendChild(bar); wrap.appendChild(shield); wrap.appendChild(box); host.appendChild(hand); var words = bar.querySelector('b');
    return { shield: shield, skip: bar.querySelector('button'),
      say: function (t) { words.innerHTML = String(t).split(/\s+/).map(function (w, q) { return '<span style="animation-delay:' + (q * 0.11).toFixed(2) + 's">' + plainOf(esc(w)) + '</span>'; }).join(' '); words.style.fontSize = ''; words.classList.toggle('long', String(t).length > 62); for (var fs = 5.2, w = box.getBoundingClientRect().width || 1; fs > 3 && bar.offsetHeight > w * 0.252; fs -= 0.3) words.style.fontSize = fs.toFixed(1) + 'cqw'; },
      to: function (x, y, ms) { var h = host.getBoundingClientRect(), far = px === null || Math.abs(px - x) + Math.abs(py - y) > 6; px = x; py = y; hand.style.transition = ms && !reduced ? 'left ' + ms / LESSON.speed + 'ms cubic-bezier(.4,0,.3,1),top ' + ms / LESSON.speed + 'ms cubic-bezier(.4,0,.3,1),opacity .2s' : 'none'; hand.style.opacity = 1; hand.style.left = x - h.left + 'px'; hand.style.top = y - h.top + 'px'; return far; },
      press: function (hold) { hand.classList.remove('tap', 'hold'); void hand.offsetWidth; if (hold === false) return; hand.classList.add(hold ? 'hold' : 'tap'); },
      under: function (x, y) { return (doc.elementsFromPoint ? doc.elementsFromPoint(x, y) : []).filter(function (e) { return e !== shield && !hand.contains(e) && !bar.contains(e) && wrap.contains(e); })[0] || null; },
      hide: function () { hand.style.opacity = 0; }, done: function () { hand.remove(); shield.remove(); bar.querySelector('button').hidden = true; },
      close: function () { hand.remove(); shield.remove(); box.remove(); wrap.classList.remove('lk-watching'); } };
  }

  var make = S.shell, wrapShell = function (spec) {
    var def = make(spec), name = spec && spec.shell; if (!def || !Array.isArray(def.rounds) || !doc) return def; dress(name);
    var faceOf = null;
    var dressUp = function (r) { var setup = r.setup; if (typeof setup !== 'function') return; r.setup = function (stage, sk) { soloNow = r.phase === 'solo'; tune(r.demo ? 'watch' : 'play'); if (soloNow && !r.back) shout(stage.el.parentNode, 'Last one!'); try { frameStage(stage, name, r, r.phase === 'solo'); } catch (e) { if (root.console) root.console.warn('look', e && e.message); } var made = setup.call(r, stage, sk); try { hands(stage, name); } catch (e2) { if (root.console) root.console.warn('hands', e2 && e2.message); } return made; }; }; def.rounds.forEach(dressUp); LESSON.start = together(def, dressUp);
    // the first and last card get the world and its helper
    var hostEl = doc.getElementById('sk-root'); if (hostEl && root.MutationObserver) new MutationObserver(function () { Array.prototype.forEach.call(hostEl.querySelectorAll('.sk-card'), function (c) { if (c.hidden || !c.querySelector('h1') || c.querySelector('.lk-cover')) return; faceOf = helper(HOSTS[name] || '🤖'); cover(c, name, c.previousSibling && c.previousSibling.previousSibling && faceOf ? faceOf.replace('data-m="idle"', 'data-m="yay"') : faceOf); if (/did it/.test(c.textContent)) sound('yes'); }); }).observe(hostEl, { childList: true, subtree: true });
    return def;
  };
  var HOSTS = { balloon: '🧑‍✈️', bank: '🐷', blanket: '🧸', blockzoo: '🧑‍🎨', burger: '🧒', bus: '🐦', candy: '🧑‍🍳', casefile: '🧔', choco: '🧑‍🍳', clinic: '🐶', clocktower: '🧑‍🍳', comic: '🧒', corners: '🦉', dayline: '🧒', deli: '🐻', dispatcher: '🧑‍✈️', dragon: '🧑‍🌾', drive: '🐰', duel: '🧑‍🏫', eggs: '🧑‍🌾', feelings: '🧑‍🚀', fence: '🧑‍🌾', frog: '🐸', frosting: '👩‍🍳', gallery: '🦊', garden: '🐇', giftwrap: '🧝', golf: '🐹', heist: '👷', hills: '🐐', hotel: '🧑‍🍳', jelly: '🐧', junk: '👩‍🚀', kitchen: '🐰', ladybug: '🦋', lemonade: '🧑‍🌾', lunchbox: '🧑‍🍳', machine: '👩‍🔬', mirror: '🧑‍🔧', mixer: '🧑‍🎨', movers: '👷', munch: '🧑‍🍳', news: '🧑‍🎤', oven: '🧑‍🍳', picnic: '🐿️', pitstop: '🧑‍🔧', pizza: '🧑‍🍳', ramp: '🧢', reader: '🧑‍🏫', recycle: '🦝', rescue: '🧑‍🚒', rocket: '🧑‍🚀', scale: '🦜', shapes: '🤖', shootout: '🐻', smoothie: '🐻', snail: '🦉', snip: '🧶', socks: '🦝', stage: '🦉', stickers: '🧑‍🎨', storybook: '🦉', tank: '🐬', tiny: '👵', towers: '🧒', toys: '🚪', train: '🧑‍✈️', vending: '🤖', vote: '🤖', wand: '🧔', wheel: '👩‍🔧', wordlab: '👩‍🔬', wordtrain: '🧑‍✈️', zap: '🤖', zip: '🧑‍🚒' };
  wrapShell.add = make.add; wrapShell.kit = make.kit; S.shell = wrapShell;
  S.shell.look = { song: function (name, m, t, ctx, out) { var a0 = ac, b0 = musicBus, m0 = mood, g = songOf(name), i, n = 0; ac = ctx; musicBus = out; mood = m; for (i = 0; i < 16; i++) n += playBar(g, i, t + n); ac = a0; musicBus = b0; mood = m0; return n; }, lesson: LESSON, add: add, worlds: WORLDS, hosts: HOSTS, sound: sound, paint: paint, helper: helper, music: music, sentences: sentences };
})();

/* Sidekick game shells: pieces. Loaded after look.js, only for a shell that uses it.
   K.fx  things that move: particles, flights, shakes, weather. All skipped when the device asks for less motion.
   K.P   painted things for a picture: every one returns an svg string in stage units, drawn standing on (x, y) unless it says center.
   See KIT.md, "Pieces". */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : globalThis, S = root.Sidekick; if (!S || !S.shell || !S.shell.kit) return;
  var K = S.shell.kit, D = K.D, doc = root.document, TAU = Math.PI * 2, n0 = 0;
  var calm = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var f = function (v) { return Math.round(v * 100) / 100; }, ri = function (a, b) { return a + Math.random() * (b - a); }, one = function (l) { return l[Math.floor(Math.random() * l.length)]; };
  var hex = function (c) { return [1, 3, 5].map(function (i) { return parseInt(c.substr(i, 2), 16); }); };
  var mix = function (c, to, k) { var a = hex(c), b = hex(to); return '#' + a.map(function (v, i) { return ('0' + Math.round(v + (b[i] - v) * k).toString(16)).slice(-2); }).join(''); };
  var dk = function (c, k) { return mix(c, '#1b0f2e', k == null ? 0.25 : k); }, lt = function (c, k) { return mix(c, '#ffffff', k == null ? 0.35 : k); };

  /* ------------------------------------------------------------ fx: one canvas over the stage */
  var PAL = { party: ['#ff5d73', '#ffd23f', '#3bceac', '#4d9de0', '#b388eb', '#ff9f43'], gold: ['#fff3b0', '#ffd23f', '#f7a51c', '#ffffff'], ice: ['#ffffff', '#c9f0ff', '#8fd8f8'], fire: ['#fff3b0', '#ffb02e', '#ff6b35', '#e63946'], leaf: ['#7cb518', '#b7ce63', '#f3a712', '#d1495b'], petal: ['#ffc8dd', '#ffafcc', '#ffffff', '#f4acb7'], neon: ['#00f5d4', '#fee440', '#f15bb5', '#9b5de5', '#00bbf9'], water: ['#d7f5ff', '#8fdcff', '#4fb9e0', '#ffffff'] };
  function layer(stage) {
    if (stage.__fx && stage.__fx.el.isConnected) return stage.__fx;
    var el = doc.createElement('canvas'), L = { el: el, list: [], air: null, on: false, last: 0 }; el.setAttribute('aria-hidden', 'true'); el.style.cssText = 'left:0;top:0;width:100%;height:100%;z-index:40;pointer-events:none'; stage.el.appendChild(el); L.g = el.getContext('2d');
    L.go = function () { if (!L.on) { L.on = true; L.last = 0; root.requestAnimationFrame(L.step); } };
    L.step = function (t) {
      if (!el.isConnected) { L.on = false; return; }
      var b = stage.el.getBoundingClientRect(), r = Math.min(2, root.devicePixelRatio || 1), W = Math.round(b.width * r), H = Math.round(b.height * r); if (el.width !== W || el.height !== H) { el.width = W; el.height = H; }
      var u = W / 100, g = L.g, dt = L.last ? Math.min(0.05, (t - L.last) / 1000) : 0.016, hh = H / u; L.last = t; g.clearRect(0, 0, W, H);
      if (L.air) L.air(dt, hh, L.list);
      L.list = L.list.filter(function (p) {
        p.age += dt; if (p.age < 0) return true; if (p.age > p.life) return false; var k = p.age / p.life; p.vy += p.gr * dt; p.vx *= Math.pow(p.drag, dt * 60); p.vy *= Math.pow(p.drag, dt * 60); p.x += (p.vx + (p.sway ? Math.sin(p.age * p.sway + p.ph) * p.sw : 0)) * dt; p.y += p.vy * dt; p.a += p.va * dt;
        g.save(); g.translate(p.x * u, p.y * u); g.globalAlpha = p.pulse ? (0.35 + 0.65 * Math.abs(Math.sin(p.age * p.pulse + p.ph))) * Math.min(1, p.age * 2, (p.life - p.age) * 2) : k > 0.65 ? (1 - k) / 0.35 : 1; g.rotate(p.a); var s = p.s * u * (p.grow ? 0.3 + k * p.grow : 1);
        if (p.glow) { var gr = g.createRadialGradient(0, 0, 0, 0, 0, s * 2.6); gr.addColorStop(0, p.c); gr.addColorStop(0.35, p.c + '88'); gr.addColorStop(1, p.c + '00'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, s * 2.6, 0, TAU); g.fill(); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, s * 0.55, 0, TAU); g.fill(); }
        else if (p.k === 'paper') { g.scale(1, Math.cos(p.age * 9 + p.ph)); g.fillStyle = p.c; g.fillRect(-s / 2, -s / 3.4, s, s / 1.7); }
        else if (p.k === 'star') { g.fillStyle = p.c; g.beginPath(); for (var i = 0; i < 10; i++) { var q = i % 2 ? s * 0.42 : s, a = i / 10 * TAU - TAU / 4; g[i ? 'lineTo' : 'moveTo'](q * Math.cos(a), q * Math.sin(a)); } g.closePath(); g.fill(); }
        else if (p.k === 'ring') { g.strokeStyle = p.c; g.lineWidth = Math.max(1, s * 0.12 * (1 - k)); g.beginPath(); g.arc(0, 0, s, 0, TAU); g.stroke(); }
        else if (p.k === 'bubble') { g.strokeStyle = 'rgba(255,255,255,.9)'; g.fillStyle = 'rgba(255,255,255,.22)'; g.lineWidth = u * 0.22; g.beginPath(); g.arc(0, 0, s, 0, TAU); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(-s * 0.35, -s * 0.35, s * 0.2, 0, TAU); g.fill(); }
        else if (p.k === 'petal') { g.fillStyle = p.c; g.beginPath(); g.ellipse(0, 0, s, s * 0.52, 0, 0, TAU); g.fill(); }
        else if (p.k === 'line') { g.strokeStyle = p.c; g.lineWidth = u * 0.3; g.beginPath(); g.moveTo(0, 0); g.lineTo(-s * 0.18, -s); g.stroke(); }
        else { g.fillStyle = p.c; g.beginPath(); g.arc(0, 0, s, 0, TAU); g.fill(); }
        g.restore(); return true;
      });
      if (L.list.length || L.air) root.requestAnimationFrame(L.step); else { g.clearRect(0, 0, W, H); L.on = false; }
    };
    stage.__fx = L; return L;
  }
  function bit(L, o) { var p = { x: 50, y: 50, vx: 0, vy: 0, gr: 0, drag: 1, s: 1, c: '#fff', a: 0, va: 0, age: 0, life: 1, ph: Math.random() * TAU }, k; for (k in o) p[k] = o[k]; if (L.list.length < 420) L.list.push(p); }
  // boom(stage, kind, x, y, o): one shot of particles. kinds: spark confetti splash smoke star firework ring bubble petal dust ember coin
  function boom(stage, kind, x, y, o) {
    if (calm || !stage || !stage.el) return; o = o || {}; var L = layer(stage), n = o.n, c = o.colors || null, i, a, v, k = o.size || 1;
    if (kind === 'confetti') for (i = 0; i < (n || 60); i++) { a = -TAU / 4 + ri(-0.75, 0.75); v = ri(45, 105) * k; bit(L, { k: 'paper', x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gr: 95, drag: 0.975, s: ri(1.4, 2.6) * k, c: one(c || PAL.party), va: ri(-8, 8), life: ri(1.4, 2.4) }); }
    else if (kind === 'splash') { for (i = 0; i < (n || 26); i++) { a = -TAU / 4 + ri(-0.95, 0.95); v = ri(18, 52) * k; bit(L, { x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gr: 110, s: ri(0.5, 1.4) * k, c: one(c || PAL.water), life: ri(0.5, 0.95) }); } bit(L, { k: 'ring', x: x, y: y, s: 9 * k, grow: 1.4, c: '#ffffff', life: 0.6 }); }
    else if (kind === 'smoke') for (i = 0; i < (n || 14); i++) bit(L, { x: x + ri(-3, 3) * k, y: y + ri(-1, 1), vx: ri(-7, 7), vy: ri(-22, -8), drag: 0.98, s: ri(2, 4.4) * k, grow: 1.6, c: one(c || ['#ffffff', '#eceff4', '#dfe5ee']), life: ri(0.7, 1.4) });
    else if (kind === 'firework') { bit(L, { k: 'ring', x: x, y: y, s: 16 * k, grow: 1.2, c: '#ffffff', life: 0.5 }); var fc = c || [one(PAL.neon), one(PAL.neon), '#ffffff']; for (i = 0; i < (n || 54); i++) { a = i / (n || 54) * TAU; v = ri(26, 52) * k * (i % 3 ? 1 : 0.6); bit(L, { glow: true, x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gr: 22, drag: 0.955, s: ri(0.6, 1) * k, c: one(fc), life: ri(0.9, 1.6) }); } }
    else if (kind === 'ring') bit(L, { k: 'ring', x: x, y: y, s: 14 * k, grow: 1.3, c: (c || ['#ffffff'])[0], life: 0.6 });
    else if (kind === 'bubble') for (i = 0; i < (n || 12); i++) bit(L, { k: 'bubble', x: x + ri(-6, 6), y: y + ri(-3, 3), vy: ri(-26, -10), sway: 4, sw: 6, s: ri(0.8, 2.2) * k, life: ri(1, 2) });
    else if (kind === 'petal') for (i = 0; i < (n || 18); i++) { a = ri(0, TAU); v = ri(8, 30) * k; bit(L, { k: 'petal', x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 14, gr: 24, drag: 0.97, sway: 3, sw: 8, s: ri(1, 1.9) * k, c: one(c || PAL.petal), va: ri(-4, 4), life: ri(1.3, 2.3) }); }
    else if (kind === 'star') for (i = 0; i < (n || 16); i++) { a = ri(0, TAU); v = ri(18, 52) * k; bit(L, { k: 'star', x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gr: 40, drag: 0.97, s: ri(1.1, 2.4) * k, c: one(c || PAL.gold), va: ri(-6, 6), life: ri(0.7, 1.3) }); }
    else if (kind === 'coin') for (i = 0; i < (n || 14); i++) { a = -TAU / 4 + ri(-0.6, 0.6); v = ri(40, 80) * k; bit(L, { k: 'paper', x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gr: 130, s: ri(2.2, 3) * k, c: one(['#ffd23f', '#f7a51c', '#ffe88a']), life: ri(0.9, 1.4) }); }
    else if (kind === 'dust') for (i = 0; i < (n || 12); i++) bit(L, { x: x + ri(-5, 5) * k, y: y, vx: ri(-16, 16) * k, vy: ri(-10, -2), drag: 0.93, s: ri(0.8, 2) * k, grow: 1.3, c: one(c || ['#e9d8bf', '#d8c3a5', '#f3e7d3']), life: ri(0.4, 0.8) });
    else for (i = 0; i < (n || 20); i++) { a = ri(0, TAU); v = ri(14, 48) * k; bit(L, { glow: true, x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gr: kind === 'ember' ? -20 : 30, drag: 0.95, s: ri(0.4, 0.9) * k, c: one(c || (kind === 'ember' ? PAL.fire : PAL.gold)), life: ri(0.5, 1.1) }); }
    L.go();
  }
  // weather(stage, kind, o): something always in the air. kinds: snow rain petals leaves dust embers bubbles fireflies stars confetti. weather(stage, null) stops it
  function weather(stage, kind, o) {
    if (calm || !stage || !stage.el) return; o = o || {}; var L = layer(stage), wait = 0, rate = o.rate || 1, c = o.colors; L.el.style.zIndex = o.z || 40;
    if (!kind) { L.air = null; return; }
    L.air = function (dt, H) { wait -= dt; while (wait <= 0) { var x = ri(-4, 104), top = -3;
      if (kind === 'snow') bit(L, { x: x, y: top, vy: ri(7, 15), sway: 1.6, sw: 5, s: ri(0.4, 1.1), c: '#ffffff', life: H / 9 }), wait += 0.12 / rate;
      else if (kind === 'rain') bit(L, { k: 'line', x: x, y: top, vy: 150, vx: -18, s: ri(3, 6), c: 'rgba(210,235,255,.65)', life: H / 140 }), wait += 0.02 / rate;
      else if (kind === 'petals' || kind === 'leaves') bit(L, { k: 'petal', x: x, y: top, vy: ri(9, 17), sway: 1.8, sw: 12, s: ri(0.9, 1.7), c: one(c || PAL[kind === 'petals' ? 'petal' : 'leaf']), va: ri(-2, 2), life: H / 11 }), wait += 0.4 / rate;
      else if (kind === 'embers') bit(L, { glow: true, x: x, y: H + 2, vy: ri(-26, -12), sway: 3, sw: 5, s: ri(0.3, 0.6), c: one(c || PAL.fire), life: ri(2, 4) }), wait += 0.16 / rate;
      else if (kind === 'bubbles') bit(L, { k: 'bubble', x: x, y: H + 2, vy: ri(-16, -8), sway: 2.4, sw: 5, s: ri(0.6, 1.8), life: H / 11 }), wait += 0.45 / rate;
      else if (kind === 'fireflies') bit(L, { glow: true, x: ri(4, 96), y: ri(H * 0.2, H * 0.8), vx: ri(-4, 4), vy: ri(-3, 3), sway: 1.4, sw: 5, s: ri(0.45, 0.8), c: '#fff59d', pulse: ri(1, 2.2), life: ri(4, 7) }), wait += 0.5 / rate;
      else if (kind === 'stars') bit(L, { glow: true, x: ri(2, 98), y: ri(0, H * 0.6), s: ri(0.2, 0.5), c: '#ffffff', pulse: ri(1, 3), life: ri(2, 5) }), wait += 0.2 / rate;
      else if (kind === 'confetti') bit(L, { k: 'paper', x: x, y: top, vy: ri(16, 30), sway: 2, sw: 8, s: ri(1.4, 2.4), c: one(c || PAL.party), va: ri(-4, 4), life: H / 20 }), wait += 0.1 / rate;
      else bit(L, { x: x, y: ri(0, H), vx: ri(-3, 3), vy: ri(-4, 1), s: ri(0.2, 0.55), c: 'rgba(255,255,255,.6)', pulse: 1, life: ri(3, 6) }), wait += 0.25 / rate; } };
    L.go();
  }
  // fly(stage, e, from, to, o): a picture, or your own svg or html in o.html, arcs from [x, y] to [x, y]; o.then runs when it lands. o: size, high, ms, spin
  function fly(stage, e, from, to, o) {
    o = o || {}; var s = o.size || 8, done = o.then || function () {}; if (calm || !stage.el || !stage.el.animate) { done(); return; }
    var el = doc.createElement('div'); el.style.cssText = 'left:0;top:0;width:' + s + 'cqw;height:' + s + 'cqw;margin:' + (-s / 2) + 'cqw 0 0 ' + (-s / 2) + 'cqw;z-index:39;pointer-events:none;font-size:' + s * 0.86 + 'cqw;line-height:1.1;display:grid;place-items:center'; if (o.html) el.innerHTML = o.html; else el.textContent = e; stage.el.appendChild(el);
    var u = stage.el.getBoundingClientRect().width / 100, kf = [], i, k, hi = o.high == null ? 18 : o.high; for (i = 0; i <= 12; i++) { k = i / 12; kf.push({ transform: 'translate(' + f((from[0] + (to[0] - from[0]) * k) * u) + 'px,' + f((from[1] + (to[1] - from[1]) * k - Math.sin(k * Math.PI) * hi) * u) + 'px) rotate(' + f((o.spin || 0) * k) + 'deg) scale(' + f(1 + Math.sin(k * Math.PI) * 0.25) + ')' }); }
    var an = el.animate(kf, { duration: o.ms || 520, easing: 'cubic-bezier(.35,.1,.5,1)', fill: 'forwards' }); an.onfinish = function () { el.remove(); done(); };
  }
  // shake(stage, power): the whole stage jolts.  punch(stage, x, y): a quick zoom toward a point.  flash(stage, color)
  function shake(stage, p) { if (calm || !stage.el.animate) return; p = p || 1; var k = [0, -1.1, 1, -0.7, 0.5, 0].map(function (v, i) { return { transform: 'translate(' + v * p + 'cqw,' + (i % 2 ? 0.5 : -0.4) * v * p + 'cqw)' }; }); stage.el.animate(k, { duration: 320 }); }
  function punch(stage, x, y, z) { if (calm || !stage.el.animate) return; stage.el.style.transformOrigin = x + 'cqw ' + y + 'cqw'; stage.el.animate([{ transform: 'scale(1)' }, { transform: 'scale(' + (z || 1.07) + ')' }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(.3,1.4,.5,1)' }); }
  function flash(stage, c) { if (calm || !stage.el.animate) return; var el = doc.createElement('div'); el.style.cssText = 'inset:0;z-index:38;pointer-events:none;background:' + (c || '#fff'); stage.el.appendChild(el); el.animate([{ opacity: 0.75 }, { opacity: 0 }], { duration: 380 }).onfinish = function () { el.remove(); }; }
  // note(stage, x, y, text, color): a small number or word that floats up and fades, such as "+1"
  function note(stage, x, y, t, c) { if (calm || !stage.el.animate) return; var el = doc.createElement('div'); el.textContent = t; el.style.cssText = 'left:' + x + 'cqw;top:' + y + 'cqw;z-index:41;pointer-events:none;transform:translate(-50%,-50%);font:700 6cqw/1 Lexend,Fredoka,sans-serif;color:' + (c || '#fff') + ';-webkit-text-stroke:1.1cqw rgba(30,15,45,.78);paint-order:stroke fill;white-space:nowrap'; stage.el.appendChild(el); el.animate([{ transform: 'translate(-50%,-20%) scale(.5)', opacity: 0 }, { transform: 'translate(-50%,-70%) scale(1.12)', opacity: 1, offset: 0.25 }, { transform: 'translate(-50%,-230%) scale(1)', opacity: 0 }], { duration: 900, easing: 'ease-out' }).onfinish = function () { el.remove(); }; }
  // sparkle under the finger on every new world; turn it off with K.fx.trail = null
  var api = { boom: boom, weather: weather, fly: fly, shake: shake, punch: punch, flash: flash, note: note, calm: calm, PAL: PAL };
  // finale(stage, H): a big ending. Three volleys of fireworks and confetti
  api.finale = function (X, colors) { var st = X.stage; [0, 420, 860].forEach(function (ms, i) { X.sk.after(ms + 20, function () { boom(st, 'firework', [26, 74, 50][i], [44, 38, 56][i], { size: 1.15, colors: colors }); boom(st, 'confetti', [12, 88, 50][i], 100, { n: 34 }); }); }); };
  K.fx = api;

  /* ------------------------------------------------------------ painted things. Shaded with gradients that carry their own ids */
  var G = function (stops, kind) { var id = 'pc' + (n0 += 1); return { url: 'url(#' + id + ')', def: '<defs>' + (kind === 'ball' ? '<radialGradient id="' + id + '" cx=".36" cy=".28" r=".85">' : '<linearGradient id="' + id + '" x1="0" y1="0" x2="' + (kind === 'flat' ? 1 : 0) + '" y2="' + (kind === 'flat' ? 0 : 1) + '">') + stops.map(function (c, i) { return '<stop offset="' + f(i / (stops.length - 1)) + '" stop-color="' + c + '"/>'; }).join('') + (kind === 'ball' ? '</radialGradient>' : '</linearGradient>') + '</defs>' }; };
  var ball = function (c) { return G([lt(c, 0.55), c, dk(c, 0.22)], 'ball'); }, down = function (c) { return G([lt(c, 0.28), c, dk(c, 0.18)]); }, side = function (c) { return G([dk(c, 0.12), lt(c, 0.3), c, dk(c, 0.22)], 'flat'); };
  var at = function (x, y, s, body, more) { return '<g transform="translate(' + f(x) + ' ' + f(y) + ')' + (s === 1 || s == null ? '' : ' scale(' + f(s) + ')') + '" ' + (more || '') + '>' + body + '</g>'; }, shade = function (rx, ry, y) { return D.oval(0, y || 0, rx, ry || rx * 0.18, 'rgba(20,10,35,.22)'); };
  var P = {
    mix: mix, dark: dk, light: lt, grad: G, at: at,
    // nature
    tree: function (x, y, s, c) { c = c || '#5fb04f'; var a = ball(c), b = ball(lt(c, 0.12)), t = side('#9a6238'); return at(x, y, s, a.def + b.def + t.def + shade(6, 1.2) + '<path d="M-1.4 0C-1 -4 -1 -6 -1.8 -9h3.6C1 -6 1 -4 1.5 0z" fill="' + t.url + '"/><circle cx="-4" cy="-10.5" r="4.6" fill="' + a.url + '"/><circle cx="4.2" cy="-10" r="4.3" fill="' + a.url + '"/><circle cx="0" cy="-14" r="5.8" fill="' + b.url + '"/><g fill="#fff" opacity=".28"><circle cx="-2.2" cy="-16" r="1.3"/><circle cx="-5.4" cy="-12" r=".9"/></g>'); },
    pine: function (x, y, s, c) { c = c || '#2f8f6b'; var a = side(c); return at(x, y, s, a.def + shade(4.4, 0.9) + '<rect x="-.9" y="-2.6" width="1.8" height="2.8" rx=".4" fill="#7a4a2a"/><path d="M0 -17l4 6h-2l3.2 4.4h-2.2L6 -2H-6l3 -4.6h-2.2L-2 -11h-2z" fill="' + a.url + '" stroke="' + a.url + '" stroke-width=".8" stroke-linejoin="round"/>'); },
    bush: function (x, y, s, c) { var a = ball(c || '#6cc05a'); return at(x, y, s, a.def + shade(6, 0.9) + '<path d="M-6 0a3.4 3.4 0 0 1 1.6 -5 4 4 0 0 1 7 -1.6 3.8 3.8 0 0 1 4 6.6z" fill="' + a.url + '"/>'); },
    flower: function (x, y, s, c) { c = c || '#ff7aa2'; var i, o = '<path d="M0 0q-.6 -3 0 -6" stroke="#4d9a4a" stroke-width=".7" fill="none"/><path d="M0 -2q2 -1.8 2.8 -.4 -1.2 1.2 -2.8 .4z" fill="#6cbf5e"/>'; for (i = 0; i < 6; i++) o += '<ellipse cx="0" cy="-8.3" rx="1.15" ry="1.9" fill="' + (i % 2 ? c : lt(c, 0.25)) + '" transform="rotate(' + i * 60 + ' 0 -6.4)"/>'; return at(x, y, s, o + D.circ(0, -6.4, 1.1, '#ffd23f')); },
    grass: function (x, y, w, c, n) { var i, o = '', r = 7; for (i = 0; i < (n || Math.round(w / 2.4)); i++) { r = (r * 73 + 41) % 101; var px = x + w * (i + 0.5) / (n || Math.round(w / 2.4)), h = 1.6 + r / 60; o += 'M' + f(px - 0.5) + ' ' + y + 'q' + f(r / 100 - 0.5) + ' ' + f(-h) + ' ' + f(r / 70 - 0.4) + ' ' + f(-h * 1.5) + 'q.2 ' + f(h * 0.8) + ' .6 ' + f(h * 1.5) + 'z'; } return D.path(o, c || '#58a648'); },
    mountain: function (x, y, w, h, c, snow) { c = c || '#7a86b8'; var a = down(lt(c, 0.12)); return a.def + D.poly([[x - w / 2, y], [x - w * 0.12, y - h * 0.82], [x, y - h], [x + w * 0.16, y - h * 0.7], [x + w / 2, y]], a.url) + D.poly([[x, y - h], [x + w * 0.16, y - h * 0.7], [x + w / 2, y], [x + w * 0.08, y]], dk(c, 0.2), 'opacity=".55"') + (snow === false ? '' : D.poly([[x, y - h], [x + w * 0.1, y - h * 0.81], [x + w * 0.05, y - h * 0.76], [x + w * 0.01, y - h * 0.8], [x - w * 0.04, y - h * 0.72], [x - w * 0.085, y - h * 0.8]], '#ffffff')); },
    cloud: function (x, y, s, c, more) { c = c || '#ffffff'; return at(x, y, s, '<g fill="' + dk(c, 0.1) + '" opacity=".5"><ellipse cx="0" cy="1" rx="8" ry="2.4"/></g><g fill="' + c + '"><ellipse cx="0" cy="0" rx="8" ry="2.6"/><circle cx="-3" cy="-1.8" r="3"/><circle cx="1.6" cy="-2.8" r="3.8"/><circle cx="4.8" cy="-1" r="2.2"/></g>', more); },
    sun: function (x, y, r, c) { c = c || '#ffd23f'; var a = ball(c), i, o = ''; for (i = 0; i < 12; i++) o += '<path d="M-1 ' + f(-r * 1.2) + 'L0 ' + f(-r * 1.55) + 'L1 ' + f(-r * 1.2) + 'z" fill="' + c + '" transform="rotate(' + i * 30 + ')"/>'; return at(x, y, 1, a.def + D.circ(0, 0, r * 1.9, c, 'opacity=".16"') + '<g class="k-spin" style="animation-duration:40s">' + o + D.circ(0, 0, r * 1.5, 'none') + '</g>' + D.circ(0, 0, r, a.url)); },
    moon: function (x, y, r) { var a = ball('#fff1c1'); return a.def + D.circ(x, y, r * 1.7, '#fff6d8', 'opacity=".12"') + D.circ(x, y, r, a.url) + D.circ(x - r * 0.3, y - r * 0.1, r * 0.2, '#e9d49a', 'opacity=".7"') + D.circ(x + r * 0.35, y + r * 0.3, r * 0.14, '#e9d49a', 'opacity=".7"') + D.circ(x + r * 0.1, y - r * 0.5, r * 0.1, '#e9d49a', 'opacity=".7"'); },
    water: function (x, y, w, h, c) { c = c || '#3fa9dc'; var a = down(c), i, d = 'M' + x + ' ' + y, d2 = 'M' + x + ' ' + (y + 1.6), n = Math.ceil(w / 5); for (i = 0; i < n; i++) { d += ' q1.25 -1.1 2.5 0 t2.5 0'; d2 += ' q1.25 -1 2.5 0 t2.5 0'; } var id = 'pw' + (n0 += 1); return a.def + '<clipPath id="' + id + '"><rect x="' + f(x) + '" y="' + f(y - 2) + '" width="' + f(w) + '" height="' + f(h + 2) + '"/></clipPath><g clip-path="url(#' + id + ')"><path d="' + d + 'V' + f(y + h) + 'H' + x + 'Z" fill="' + a.url + '"/><path d="' + d + '" fill="none" stroke="#fff" stroke-width=".6" opacity=".8"/><path d="' + d2 + '" fill="none" stroke="#fff" stroke-width=".4" opacity=".4"/></g>'; },
    // buildings and town
    house: function (x, y, s, wall, roof, lit) { wall = wall || '#ffe3b8'; roof = roof || '#e4572e'; var a = down(wall), b = down(roof), w = lit ? '#ffe27a' : '#a9dcf5'; return at(x, y, s, a.def + b.def + shade(8, 1.1) + '<rect x="-6" y="-9" width="12" height="9" fill="' + a.url + '"/><rect x="2.6" y="-16" width="2" height="4.5" fill="' + dk(roof, 0.3) + '"/><path d="M-7.6 -8.6L0 -15.6 7.6 -8.6z" fill="' + b.url + '" stroke="' + b.url + '" stroke-width="1" stroke-linejoin="round"/><rect x="-1.5" y="-5.2" width="3.2" height="5.2" rx="1.5" fill="' + dk(roof, 0.35) + '"/><g fill="' + w + '" stroke="#fff" stroke-width=".5"><rect x="-5" y="-6.4" width="2.6" height="2.8" rx=".4"/><rect x="2.8" y="-6.4" width="2.6" height="2.8" rx=".4"/></g>'); },
    tower: function (x, y, w, h, c, lit, seed) { c = c || '#6f7fb8'; var a = side(c), o = a.def + D.rect(x - w / 2, y - h, w, h, a.url, 0.6), i, j, r = seed || 5, cols = Math.max(1, Math.floor(w / 3)), rows = Math.floor(h / 4); for (j = 0; j < rows; j++) for (i = 0; i < cols; i++) { r = (r * 37 + 11) % 97; o += D.rect(x - w / 2 + (i + 0.5) * w / cols - 0.8, y - h + 1.6 + j * 4, 1.6, 2.1, r % 100 < (lit == null ? 60 : lit * 100) ? '#ffe27a' : dk(c, 0.35), 0.25, 'opacity=".9"'); } return o; },
    lamp: function (x, y, s, on) { return at(x, y, s, (on === false ? '' : D.circ(0, -15.5, 6, '#ffe27a', 'opacity=".28"')) + '<path d="M-1.8 0h3.6l-.8 -1.6h-2zM-.5 -1.4h1v-12h-1z" fill="#3a3f5c"/><path d="M-2 -13.4h4l1 -4h-6z" fill="' + (on === false ? '#8d93b5' : '#fff0a8') + '"/><path d="M-3.4 -17.4h6.8l-1.6 -1.8h-3.6z" fill="#3a3f5c"/>'); },
    tent: function (x, y, s, c) { c = c || '#e63946'; var i, o = '', w = 16; for (i = 0; i < 6; i++) o += '<path d="M' + f(-w / 2 + i * w / 6) + ' -7L0 -14 ' + f(-w / 2 + (i + 1) * w / 6) + ' -7z" fill="' + (i % 2 ? '#fff6e6' : c) + '"/><rect x="' + f(-w / 2 + i * w / 6) + '" y="-7" width="' + f(w / 6 + 0.1) + '" height="7" fill="' + (i % 2 ? '#f6e7cf' : dk(c, 0.1)) + '"/><path d="M' + f(-w / 2 + i * w / 6) + ' -7.2a' + f(w / 12) + ' 1.3 0 0 0 ' + f(w / 6) + ' 0z" fill="' + (i % 2 ? c : '#ffffff') + '"/>'; return at(x, y, s, shade(9, 1.1) + o + '<path d="M-2 0q0 -5 2 -6 2 1 2 6z" fill="' + dk(c, 0.45) + '"/><path d="M0 -14v-4l3.4 1.3 -3.4 1.3" fill="#ffd23f" stroke="#7a4a2a" stroke-width=".3"/>'); },
    flag: function (x, y, s, c) { return at(x, y, s, '<path d="M0 0v-14" stroke="#8a6a4a" stroke-width=".9" stroke-linecap="round"/><path d="M.4 -13.8q3 -1.4 5 0t4.6 0v6q-2.6 1.2 -4.6 0t-5 0z" fill="' + (c || '#ff5d73') + '"/><path d="M.4 -13.8q3 -1.4 5 0t4.6 0v1.6q-2.6 1.2 -4.6 0t-5 0z" fill="#fff" opacity=".3"/>'); },
    // things to hold and stack
    jar: function (x, y, w, h, k, c, lid) { c = c || '#ffb703'; var a = down(c), t = y - h, lv = Math.max(0, Math.min(1, k || 0)) * (h - 2), id = 'pj' + (n0 += 1); return a.def + D.oval(x, y + 0.4, w * 0.5, 1, 'rgba(20,10,35,.22)') + '<clipPath id="' + id + '"><rect x="' + f(x - w / 2 + 0.7) + '" y="' + f(t) + '" width="' + f(w - 1.4) + '" height="' + f(h - 0.7) + '" rx="2.2"/></clipPath>' + D.rect(x - w / 2, t, w, h, 'rgba(255,255,255,.34)', 2.8, 'stroke="#ffffff" stroke-width=".7"') + '<g clip-path="url(#' + id + ')">' + (lv > 0 ? D.rect(x - w / 2, y - lv, w, lv, a.url) + D.oval(x, y - lv, w / 2, 0.8, lt(c, 0.35)) : '') + '</g>' + D.rect(x - w / 2 + 1.2, t + 1.6, 0.9, h - 4, '#ffffff', 0.45, 'opacity=".6"') + (lid === false ? '' : D.rect(x - w / 2 + 0.6, t - 2, w - 1.2, 2.4, lid || '#c98a52', 0.8)); },
    crate: function (x, y, w, h, c) { c = c || '#d29a5c'; var a = down(c), e = dk(c, 0.3); return a.def + D.oval(x, y + 0.3, w * 0.52, 0.9, 'rgba(20,10,35,.22)') + D.rect(x - w / 2, y - h, w, h, a.url, 0.8, 'stroke="' + e + '" stroke-width=".6"') + D.line(x - w / 2 + 0.6, y - h * 0.66, x + w / 2 - 0.6, y - h * 0.66, e, 0.35) + D.line(x - w / 2 + 0.6, y - h * 0.33, x + w / 2 - 0.6, y - h * 0.33, e, 0.35) + D.rect(x - w / 2, y - h, w * 0.13, h, lt(c, 0.16), 0.5) + D.rect(x + w / 2 - w * 0.13, y - h, w * 0.13, h, dk(c, 0.1), 0.5); },
    barrel: function (x, y, s, c) { c = c || '#b5703c'; var a = side(c); return at(x, y, s, a.def + shade(4.6, 0.9) + '<path d="M-3.6 0q-1.8 -5 0 -10h7.2q1.8 5 0 10z" fill="' + a.url + '"/><path d="M-4.3 -2.6h8.6M-4.3 -7.4h8.6" stroke="#6b7487" stroke-width="1"/><ellipse cx="0" cy="-10" rx="3.6" ry=".9" fill="' + lt(c, 0.25) + '"/>'); },
    chest: function (x, y, s, open) { var a = down('#b5703c'), g = down('#ffd23f'); return at(x, y, s, a.def + g.def + shade(8, 1.1) + (open ? '<path d="M-7 -6.4l1.4 -5.6h11.2l1.4 5.6z" fill="#7a4522"/><path d="M-5 -6.4q5 -4.6 10 0z" fill="' + g.url + '"/><g fill="#fff3b0"><circle cx="-2" cy="-7.6" r=".9"/><circle cx="1.6" cy="-8.2" r="1"/></g>' : '<path d="M-7 -6q0 -5.6 5 -5.6h4q5 0 5 5.6z" fill="' + a.url + '"/><path d="M-1.2 -11.6h2.4v5.6h-2.4z" fill="' + g.url + '"/>') + '<rect x="-7" y="-6.4" width="14" height="6.4" rx=".7" fill="' + a.url + '"/><rect x="-7" y="-6.4" width="14" height="1.2" fill="' + g.url + '"/><rect x="-1.3" y="-6.8" width="2.6" height="3.2" rx=".6" fill="' + g.url + '"/><circle cx="0" cy="-5.2" r=".5" fill="#6b3f1a"/>'); },
    coin: function (x, y, r, t, c) { c = c || '#ffc93c'; var a = ball(c); return a.def + D.circ(x, y + r * 0.14, r, dk(c, 0.35)) + D.circ(x, y, r, a.url) + D.circ(x, y, r * 0.78, 'none', 'stroke="' + dk(c, 0.22) + '" stroke-width="' + f(r * 0.09) + '"') + (t == null ? '' : K.txt(x, y + r * 0.34, t, r * (String(t).length > 2 ? 0.66 : 0.95), dk(c, 0.62))); },
    gem: function (x, y, r, c) { c = c || '#4cc9f0'; return at(x, y, r / 5, '<path d="M-5 -1.6L-2.6 -4.6h5.2L5 -1.6 0 5z" fill="' + c + '"/><path d="M-5 -1.6h3L0 5z" fill="' + dk(c, 0.2) + '"/><path d="M5 -1.6h-3L0 5z" fill="' + dk(c, 0.32) + '"/><path d="M-2.6 -4.6l.6 3h4l.6 -3z" fill="' + lt(c, 0.6) + '"/><path d="M-5 -1.6l2.4 -3 .6 3z" fill="' + lt(c, 0.3) + '"/>'); },
    block: function (x, y, w, h, c, r) { c = c || '#ff9f43'; var a = down(c); return a.def + D.rect(x, y + 0.7, w, h, dk(c, 0.35), r == null ? 1 : r) + D.rect(x, y, w, h, a.url, r == null ? 1 : r) + D.rect(x + w * 0.1, y + h * 0.1, w * 0.8, Math.min(1.1, h * 0.16), '#ffffff', 0.5, 'opacity=".4"'); },
    cube: function (x, y, s, c) { c = c || '#4cc9f0'; var d = s * 0.32; return D.poly([[x, y], [x + s, y], [x + s, y + s], [x, y + s]], c) + D.poly([[x, y], [x + d, y - d], [x + s + d, y - d], [x + s, y]], lt(c, 0.4)) + D.poly([[x + s, y], [x + s + d, y - d], [x + s + d, y + s - d], [x + s, y + s]], dk(c, 0.24)) + D.rect(x, y, s, s, 'none', 0, 'stroke="' + dk(c, 0.4) + '" stroke-width=".25"'); },
    balloon: function (x, y, s, c, t) { c = c || '#ff5d73'; var a = ball(c); return at(x, y, s, a.def + '<path d="M0 0q-1.6 5 .6 10" fill="none" stroke="#8d7b9b" stroke-width=".35"/><path d="M0 1.2l-1.1 1.3h2.2z" fill="' + dk(c, 0.2) + '"/><path d="M0 1.4C-4 -.6 -5.2 -4 -5.2 -6.2A5.2 5.6 0 0 1 5.2 -6.2C5.2 -4 4 -.6 0 1.4z" fill="' + a.url + '"/><ellipse cx="-2" cy="-8.4" rx="1.1" ry="1.8" fill="#fff" opacity=".55" transform="rotate(24 -2 -8.4)"/>' + (t == null ? '' : K.txt(0, -3.8, t, 4.4, '#ffffff')), 'class="k-bob"'); },
    // machines
    gear: function (x, y, r, c, more) { c = c || '#8f9bb8'; var i, o = '', a = ball(c); for (i = 0; i < 9; i++) o += '<rect x="' + f(-r * 0.16) + '" y="' + f(-r) + '" width="' + f(r * 0.32) + '" height="' + f(r * 0.4) + '" rx="' + f(r * 0.06) + '" fill="' + c + '" transform="rotate(' + i * 40 + ')"/>'; return at(x, y, 1, a.def + '<g ' + (more || '') + '>' + D.circ(0, 0, r, 'none') + o + D.circ(0, 0, r * 0.76, a.url) + D.circ(0, 0, r * 0.28, dk(c, 0.45)) + '</g>'); },
    belt: function (x, y, w, off, c) { var i, o = D.rect(x, y, w, 4.4, '#3a3f5c', 2.2) + D.rect(x, y, w, 1.3, '#59608a', 0.65), n = Math.floor(w / 7); for (i = 0; i <= n; i++) { var px = x + ((i * 7 + (off || 0)) % (n * 7 + 7)); if (px > x + 1.5 && px < x + w - 1.5) o += D.line(px, y + 0.2, px - 0.8, y + 1.2, '#8088b5', 0.5); } for (i = 0; i < Math.round(w / 12); i++) o += D.circ(x + 4 + i * (w - 8) / Math.max(1, Math.round(w / 12) - 1), y + 2.8, 1.2, c || '#aab2d5') + D.circ(x + 4 + i * (w - 8) / Math.max(1, Math.round(w / 12) - 1), y + 2.8, 0.4, '#3a3f5c'); return o; },
    rocket: function (x, y, s, c, fire) { c = c || '#ff5d73'; var a = side('#f3f5fb'), b = side(c); return at(x, y, s, a.def + b.def + (fire ? '<path class="k-glow" d="M-2.2 0q2.2 9 2.2 9t2.2 -9z" fill="#ffb02e"/><path d="M-1.1 0q1.1 5 1.1 5t1.1 -5z" fill="#fff3b0"/>' : '') + '<path d="M-3 -4l-3 5h3.6zM3 -4l3 5H2.4z" fill="' + b.url + '"/><path d="M-3.4 0q-1.6 -9 3.4 -17 5 8 3.4 17z" fill="' + a.url + '"/><path d="M0 -17q2.1 3.2 3 6.6h-6q.9 -3.4 3 -6.6z" fill="' + b.url + '"/><circle cx="0" cy="-7.2" r="1.7" fill="#4cc9f0" stroke="#5b6488" stroke-width=".7"/><circle cx="-.5" cy="-7.7" r=".5" fill="#fff"/>'); },
    car: function (x, y, s, c) { c = c || '#4d9de0'; var a = down(c); return at(x, y, s, a.def + shade(9, 1) + '<path d="M-8.6 -1.8q-.4 -3.6 2.8 -4 1.6 -3.8 4.4 -3.8h3.2q2.4 0 4.4 3.6 2.8 .3 2.6 4.2z" fill="' + a.url + '"/><path d="M-4 -6l1.6 -2.2h2v2.2zM.6 -8.2h1.6q1 0 2.2 2.2h-3.8z" fill="#d8f3ff"/><g fill="#2b2d42"><circle cx="-4.6" cy="-1.6" r="2"/><circle cx="5" cy="-1.6" r="2"/></g><g fill="#c9d0e4"><circle cx="-4.6" cy="-1.6" r=".9"/><circle cx="5" cy="-1.6" r=".9"/></g><circle cx="8" cy="-4" r=".6" fill="#fff3b0"/>'); },
    boat: function (x, y, s, c) { c = c || '#e4572e'; var a = down(c); return at(x, y, s, a.def + '<path d="M-8 -3h16q-1.6 4.6 -4 4.6h-8.4q-2.6 0 -3.6 -4.6z" fill="' + a.url + '"/><path d="M-8 -3h16l-.5 1.2h-15z" fill="#fff"/><path d="M0 -3.2v-12" stroke="#7a4a2a" stroke-width=".7"/><path d="M.8 -14.6q6 4.6 5.6 10.2h-5.6z" fill="#fffaf0"/><path d="M-.8 -12.6q-4.4 3.6 -4.6 8.2h4.6z" fill="' + lt(c, 0.5) + '"/>'); },
    robot: function (x, y, s, c, mood) { c = c || '#4cc9f0'; var a = down(c); return at(x, y, s, a.def + shade(5, 0.9) + '<path d="M0 -17v-2.4" stroke="#6b7487" stroke-width=".7"/><circle class="k-glow" cx="0" cy="-20" r="1.1" fill="#ff5d73"/><rect x="-4.6" y="-7" width="9.2" height="6" rx="1.6" fill="' + a.url + '"/><rect x="-6.8" y="-6.6" width="2" height="4.6" rx="1" fill="' + dk(c, 0.2) + '"/><rect x="4.8" y="-6.6" width="2" height="4.6" rx="1" fill="' + dk(c, 0.2) + '"/><rect x="-3.4" y="-1.4" width="2.4" height="1.6" rx=".6" fill="#4b5270"/><rect x="1" y="-1.4" width="2.4" height="1.6" rx=".6" fill="#4b5270"/><rect x="-5.8" y="-17" width="11.6" height="9.4" rx="2.8" fill="' + a.url + '"/><rect x="-4.4" y="-15.4" width="8.8" height="6" rx="1.9" fill="#1f2440"/>' + face(0, -12.5, 0.62, mood, '#7dffcf')); },
    // a friendly monster. mood: happy, wow, sad, chew, sleep. kind 0 to 3: round, tall, spiky, blob
    monster: function (x, y, s, c, mood, kind) { c = c || '#9b5de5'; kind = kind || 0; var a = ball(c), body = ['M-7 0q-2.4 -15 7 -15t7 15q-1.7 1.4 -3.5 0t-3.5 0 -3.5 0 -3.5 0z', 'M-5.2 0q-1.6 -20 5.2 -20t5.2 20q-1.3 1.2 -2.6 0t-2.6 0 -2.6 0 -2.6 0z', 'M-7 0q-1.8 -9 -.8 -11.6l2 1.6 .8 -4.4 2.6 2.4 2.4 -3.8 2.4 3.8 2.6 -2.4 .8 4.4 2 -1.6q1 2.6 -.8 11.6z', 'M-8 0q-1.6 -8 2.4 -9.6 1.6 -4.6 5.6 -4.6t5.6 4.6q4 1.6 2.4 9.6z'][kind % 4], top = [-15, -20, -14.4, -14.2][kind % 4]; return at(x, y, s, a.def + shade(7.4, 1.1) + (kind % 4 === 2 ? '' : '<path d="M-3 ' + (top + 1) + 'q-1.6 -3.6 -3.4 -3.6M3 ' + (top + 1) + 'q1.6 -3.6 3.4 -3.6" fill="none" stroke="' + dk(c, 0.15) + '" stroke-width="1.1" stroke-linecap="round"/><circle cx="-6.6" cy="' + (top - 2.8) + '" r="1.2" fill="' + lt(c, 0.5) + '"/><circle cx="6.6" cy="' + (top - 2.8) + '" r="1.2" fill="' + lt(c, 0.5) + '"/>') + '<path d="' + body + '" fill="' + a.url + '"/><ellipse cx="0" cy="-3.4" rx="3.8" ry="2.6" fill="' + lt(c, 0.5) + '" opacity=".65"/>' + face(0, top + 6, 1, mood) + '<ellipse cx="-4.6" cy="' + (top + 8.4) + '" rx="1.1" ry=".7" fill="#ff7aa2" opacity=".6"/><ellipse cx="4.6" cy="' + (top + 8.4) + '" rx="1.1" ry=".7" fill="#ff7aa2" opacity=".6"/>'); },
    fish: function (x, y, s, c, left) { c = c || '#ff9f43'; var a = down(c); return at(x, y, 1, '<g transform="scale(' + (left ? -(s || 1) : s || 1) + ' ' + (s || 1) + ')">' + a.def + '<path d="M-4.6 0l-4.4 -3.4q1.4 3.4 0 6.8z" fill="' + dk(c, 0.12) + '"/><path d="M-5 0q4.4 -5.4 10.6 0 -6.2 5.4 -10.6 0z" fill="' + a.url + '"/><path d="M-.6 -2.9q1.6 -2.6 3.6 -2 -.8 1.2 -1.2 2.3z" fill="' + dk(c, 0.12) + '"/><path d="M-1 -2q1.2 2 0 4M1 -2.3q1.2 2.3 0 4.6" stroke="#fff" stroke-width=".5" fill="none" opacity=".6"/><circle cx="3.6" cy="-.8" r=".8" fill="#fff"/><circle cx="3.8" cy="-.8" r=".42" fill="#1f2440"/></g>', 'class="k-bob"'); },
    // people in the stands: n heads across w
    crowd: function (x, y, w, n, up, seed) { var i, o = '', r = seed || 9, skin = ['#8d5a3b', '#f0c3a0', '#c68a5e', '#5e3a26', '#e2ab82'], sh = ['#ff5d73', '#ffd23f', '#3bceac', '#4d9de0', '#b388eb', '#ff9f43']; for (i = 0; i < n; i++) { r = (r * 57 + 23) % 211; var px = x + w * (i + 0.5) / n, k = Math.min(1.2, w / n / 5), dy = up ? -(r % 3) : 0; o += at(px, y + dy, k, '<path d="M-2.6 3q0 -3.4 2.6 -3.4t2.6 3.4z" fill="' + sh[r % 6] + '"/>' + (up ? '<path d="M-2.2 1.4l-1.2 -4.6M2.2 1.4l1.2 -4.6" stroke="' + skin[r % 5] + '" stroke-width="1" stroke-linecap="round"/>' : '') + '<circle cx="0" cy="-2.4" r="1.9" fill="' + skin[r % 5] + '"/><path d="M-1.9 -2.6a1.9 1.9 0 0 1 3.8 0q-1.9 -1.3 -3.8 0z" fill="' + ['#1d1a22', '#3b2419', '#7a3b1b'][r % 3] + '"/>'); } return o; },
    // light, screens and signs
    beam: function (x, y, tx, ty, w, c) { var a = Math.atan2(ty - y, tx - x) + Math.PI / 2, id = 'pb' + (n0 += 1); return '<defs><linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="' + f(x) + '" y1="' + f(y) + '" x2="' + f(tx) + '" y2="' + f(ty) + '"><stop offset="0" stop-color="' + (c || '#fff6c9') + '" stop-opacity=".75"/><stop offset="1" stop-color="' + (c || '#fff6c9') + '" stop-opacity=".05"/></linearGradient></defs>' + D.poly([[x, y], [tx + Math.cos(a) * w / 2, ty + Math.sin(a) * w / 2], [tx - Math.cos(a) * w / 2, ty - Math.sin(a) * w / 2]], 'url(#' + id + ')'); },
    glow: function (x, y, r, c, k) { var id = 'pg' + (n0 += 1); return '<defs><radialGradient id="' + id + '"><stop offset="0" stop-color="' + (c || '#fff6c9') + '" stop-opacity="' + (k || 0.7) + '"/><stop offset="1" stop-color="' + (c || '#fff6c9') + '" stop-opacity="0"/></radialGradient></defs>' + D.circ(x, y, r, 'url(#' + id + ')'); },
    screen: function (x, y, w, h, c) { return D.rect(x, y, w, h, '#20243f', 2.2) + D.rect(x + 1, y + 1, w - 2, h - 2, c || '#101531', 1.5) + D.poly([[x + w * 0.62, y + 1], [x + w * 0.8, y + 1], [x + w * 0.42, y + h - 1], [x + w * 0.24, y + h - 1]], '#ffffff', 'opacity=".05"'); },
    plank: function (x, y, w, h, t, size) { var a = down('#d29a5c'); return a.def + D.rect(x - w / 2, y - h / 2 + 0.7, w, h, '#7a4a2a', 1.4) + D.rect(x - w / 2, y - h / 2, w, h, a.url, 1.4) + D.circ(x - w / 2 + 1.4, y, 0.45, '#7a4a2a') + D.circ(x + w / 2 - 1.4, y, 0.45, '#7a4a2a') + (t == null ? '' : K.txt(x, y + (size || 4) * 0.36, t, size || 4, '#4a2408')); },
    ribbon: function (x, y, w, t, c, size) { c = c || '#ff5d73'; return D.poly([[x - w / 2 - 4, y - 2], [x - w / 2 + 2, y - 2], [x - w / 2 + 2, y + 5], [x - w / 2 - 4, y + 5], [x - w / 2 - 1.8, y + 1.5]], dk(c, 0.3)) + D.poly([[x + w / 2 + 4, y - 2], [x + w / 2 - 2, y - 2], [x + w / 2 - 2, y + 5], [x + w / 2 + 4, y + 5], [x + w / 2 + 1.8, y + 1.5]], dk(c, 0.3)) + D.rect(x - w / 2, y - 3.6, w, 7.2, c, 0.8) + D.rect(x - w / 2, y - 3.6, w, 1.6, '#ffffff', 0.8, 'opacity=".25"') + (t == null ? '' : K.txt(x, y + (size || 4.4) * 0.36, t, size || 4.4, '#ffffff')); },
    bunting: function (x, y, w, n, colors) { var i, o = '', c = colors || PAL.party; for (i = 0; i < n; i++) { var a = i / n, b = (i + 1) / n, q = function (k) { return y + Math.sin(k * Math.PI) * w * 0.07; }; o += D.line(x + w * a, q(a), x + w * b, q(b), '#8a6a4a', 0.3) + D.poly([[x + w * a + 0.4, q(a)], [x + w * b - 0.4, q(b)], [x + w * (a + b) / 2, (q(a) + q(b)) / 2 + w / n * 0.95]], c[i % c.length]); } return o; }
  };
  // two eyes and a mouth. mood: happy, wow, sad, chew, sleep
  function face(x, y, s, mood, c) {
    var ink = c || '#241a33', w = c ? '' : D.circ(-2.3, 0, 1.9, '#fff') + D.circ(2.3, 0, 1.9, '#fff'), e = mood === 'sleep' ? '<path d="M-3.4 0q1.1 1.2 2.2 0M1.2 0q1.1 1.2 2.2 0" fill="none" stroke="' + ink + '" stroke-width=".7" stroke-linecap="round"/>' : (mood === 'happy' && c) ? '<path d="M-3.4 .4q1.1 -1.8 2.2 0M1.2 .4q1.1 -1.8 2.2 0" fill="none" stroke="' + ink + '" stroke-width=".8" stroke-linecap="round"/>' : w + D.circ(-2.1, 0.1, c ? 0.9 : 1.05, ink) + D.circ(2.1, 0.1, c ? 0.9 : 1.05, ink) + (c ? '' : D.circ(-1.7, -0.4, 0.38, '#fff') + D.circ(2.5, -0.4, 0.38, '#fff'));
    var m = mood === 'wow' ? '<ellipse cx="0" cy="3.9" rx="1.1" ry="1.4" fill="' + ink + '"/>' : mood === 'sad' ? '<path d="M-1.6 4.2q1.6 -1.5 3.2 0" fill="none" stroke="' + ink + '" stroke-width=".7" stroke-linecap="round"/>' : mood === 'chew' ? '<path d="M-1.8 3.6q.9 1 1.8 0t1.8 0" fill="none" stroke="' + ink + '" stroke-width=".7" stroke-linecap="round"/>' : mood === 'sleep' ? D.circ(0, 3.6, 0.6, ink) : c ? '<path d="M-1.6 2.9q1.6 1.5 3.2 0" fill="none" stroke="' + ink + '" stroke-width=".7" stroke-linecap="round"/>' : '<path d="M-2.2 2.9q2.2 .7 4.4 0 -.3 2.9 -2.2 2.9t-2.2 -2.9z" fill="' + ink + '"/><path d="M-1 5.2q1 -.9 2 0 -1 .8 -2 0z" fill="#ff7aa2"/>';
    return at(x, y, s, e + m);
  }
  P.face = face; K.P = P;
})();
