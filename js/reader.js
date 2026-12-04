// The reading screen: fills the screen with as many phrase units as fit at
// the chosen text size, never shrinks text, and shows what comes next.

import { buildContext, unitsForBlock, splitUnitAt } from './marks.js';
import { t } from './i18n.js';

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

// One phrase unit as DOM. Shared by the reader, the check dialog and the legend.
export function renderUnit(u, opts) {
  opts = opts || {};
  const box = el('div', 'u k-' + u.kind);
  if (u.kind === 'speech') box.classList.add(u.voice === 1 ? 'v1' : 'v0');
  if (u.thought) box.classList.add('thought');
  if (u.kind === 'break') {
    box.append(el('div', 'ln', '✻ ✻ ✻'));
    return box;
  }
  if (u.kind === 'cue') {
    // the "who speaks and how" line on a screen of its own (very large text)
    box.classList.add(u.voice === 1 ? 'v1' : 'v0');
    const cue = el('div', 'cue');
    cue.append(el('span', 'cue-arrow', '↪ '), document.createTextNode(u.text));
    box.append(cue);
    return box;
  }
  if (u.cont) box.classList.add('cont');
  if (u.cue) {
    const cue = el('div', 'cue');
    cue.append(el('span', 'cue-arrow', '↪ '), document.createTextNode(u.cue));
    box.append(cue);
  }
  const line = el('div', 'ln');
  if (u.first && u.kind !== 'heading' && opts.para !== false) line.append(el('span', 'para', '¶'));
  if (u.kind === 'verse' && u.lineStart !== false) line.append(el('span', 'note', '♪'));
  if (u.term) line.append(el('span', 'term', u.term));
  const text = u.text;
  const em = (u.em || []).slice().sort((a, b) => a[0] - b[0]);
  let pos = 0;
  for (const [s, e, type] of em) {
    if (s > pos) line.append(document.createTextNode(text.slice(pos, s)));
    line.append(el(type === 'b' ? 'strong' : 'em', '', text.slice(s, e)));
    pos = e;
  }
  if (pos < text.length) line.append(document.createTextNode(text.slice(pos)));
  box.append(line);
  return box;
}

export class Reader {
  constructor(root, callbacks) {
    this.root = root;
    this.cb = callbacks || {};
    this.stage = root.querySelector('.stage');
    this.inner = root.querySelector('.stage-inner');
    this.nextStrip = root.querySelector('.next-strip');
    this.progressEl = root.querySelector('.progress-fill');
    this.percentEl = root.querySelector('.percent');
    this.cache = new Map();
    this.history = [];
    this.book = null;
    this.onKey = this.onKey.bind(this);
    this.onResize = this.onResize.bind(this);
    this.bind();
  }

  bind() {
    let touch = null;
    this.stage.addEventListener('touchstart', (e) => {
      const p = e.changedTouches[0];
      touch = { x: p.clientX, y: p.clientY, time: Date.now() };
    }, { passive: true });
    this.stage.addEventListener('touchend', (e) => {
      if (!touch) return;
      const p = e.changedTouches[0];
      const dx = p.clientX - touch.x;
      const dy = p.clientY - touch.y;
      touch = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        this.swiped = Date.now();
        if (dx < 0) this.next(); else this.back();
      }
    }, { passive: true });
    this.stage.addEventListener('click', (e) => {
      if (this.swiped && Date.now() - this.swiped < 400) return;
      const rect = this.stage.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      const backZone = this.settings.backSide === 'right' ? x > 0.72 : x < 0.28;
      if (backZone) this.back(); else this.next();
    });
  }

  onKey(e) {
    if (this.root.hidden || document.querySelector('.sheet:not([hidden])')) return;
    const k = e.key;
    if (k === ' ' || k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || k === 'Enter') { e.preventDefault(); this.next(); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || k === 'Backspace') { e.preventDefault(); this.back(); }
  }

  onResize() {
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => { if (this.book && !this.root.hidden) this.relayout(); }, 150);
  }

  open(book, settings, pos) {
    this.book = book;
    this.settings = settings;
    this.profile = this.effectiveProfile();
    this.ctx = buildContext(book, this.profile);
    this.cache.clear();
    this.history = [];
    this.ended = false;
    // cumulative characters per block, for the progress display
    this.sizes = [];
    let total = 0;
    for (const b of book.blocks) {
      this.sizes.push(total);
      if (b.runs) for (const r of b.runs) total += r.s.length;
      if (b.lines) for (const l of b.lines) for (const r of l) total += r.s.length + 1;
      total += 1;
    }
    this.total = total;
    this.stage.lang = this.profile.lang || '';
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('resize', this.onResize);
    this.pos = pos && pos.b < book.blocks.length ? { b: pos.b, o: pos.o || 0 } : { b: 0, o: 0 };
    this.relayout();
  }

  close() {
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
    this.book = null;
  }

  effectiveProfile() {
    const m = this.settings.marks;
    return { ...this.book.profile, marks: { speech: m.speech, cue: m.cue, term: m.term, em: m.em } };
  }

  // Settings or profile changed: rebuild everything from the same place in the text.
  refresh() {
    if (!this.book) return;
    this.profile = this.effectiveProfile();
    this.ctx = buildContext(this.book, this.profile);
    this.stage.lang = this.profile.lang || '';
    this.relayout();
  }

  relayout() {
    this.gen = (this.gen || 0) + 1; // unit numbers from before are no longer valid
    this.cache.clear();
    this.maxChars = this.estimateCapacity();
    const ref = this.refAt(this.pos);
    this.show(ref);
  }

  // How many characters fit on the screen at the current size?
  estimateCapacity() {
    const probe = el('span', 'probe', 'nnnnnnnnnnnnnnnnnnnn');
    this.inner.replaceChildren(probe);
    const charW = probe.getBoundingClientRect().width / 20 || 10;
    const lineH = probe.getBoundingClientRect().height || 20;
    this.inner.replaceChildren();
    const cs = getComputedStyle(this.inner);
    const width = this.inner.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - lineH * 0.6;
    const height = this.stage.clientHeight;
    const perLine = Math.max(4, Math.floor(width / charW));
    const lines = Math.max(1, Math.floor(height / lineH));
    return Math.max(12, Math.min(84, Math.floor(perLine * lines * 0.7)));
  }

  units(b) {
    let u = this.cache.get(b);
    if (!u) {
      u = unitsForBlock(this.book, this.profile, this.ctx, b, this.maxChars);
      this.cache.set(b, u);
    }
    return u;
  }

  refAt(pos) {
    let b = Math.max(0, Math.min(pos.b, this.book.blocks.length - 1));
    // skip blocks without units
    while (b < this.book.blocks.length && !this.units(b).length) b++;
    if (b >= this.book.blocks.length) return null;
    const units = this.units(b);
    let k = 0;
    // the first unit that starts at or before the saved offset
    if (b === pos.b) for (let i = 1; i < units.length; i++) if (units[i].s <= pos.o && units[i].s > units[k].s) k = i;
    return { b, k };
  }

  nextRef(ref) {
    if (ref.k + 1 < this.units(ref.b).length) return { b: ref.b, k: ref.k + 1 };
    for (let b = ref.b + 1; b < this.book.blocks.length; b++) if (this.units(b).length) return { b, k: 0 };
    return null;
  }

  prevRef(ref) {
    if (ref.k > 0) return { b: ref.b, k: ref.k - 1 };
    for (let b = ref.b - 1; b >= 0; b--) { const n = this.units(b).length; if (n) return { b, k: n - 1 }; }
    return null;
  }

  unit(ref) { return this.units(ref.b)[ref.k]; }

  overflows() {
    return this.inner.scrollHeight > this.stage.clientHeight + 1;
  }

  // The unit alone is taller than the screen: cut it at the last word that fits.
  fitSingle(ref) {
    const list = this.units(ref.b);
    let u = this.unit(ref);
    const fits = (unit) => { this.inner.replaceChildren(renderUnit(unit)); return !this.overflows(); };
    // 1. cut at the last word that still fits
    const words = u.text.split(/\s+/).length;
    if (words > 1) {
      let lo = 1;
      let hi = words - 1;
      let best = 0;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const parts = splitUnitAt(u, mid);
        if (!parts) break;
        if (fits(parts[0])) { best = mid; lo = mid + 1; } else hi = mid - 1;
      }
      const parts = splitUnitAt(u, Math.max(1, best));
      if (parts) {
        list.splice(ref.k, 1, parts[0], parts[1]);
        u = parts[0];
        if (best && fits(u)) return;
      }
    }
    // 2. at very large sizes the "who speaks" line gets a screen of its own
    if (u.cue) {
      const cue = { b: u.b, s: u.s, e: u.s, text: u.cue, kind: 'cue', voice: u.voice, first: u.first };
      const rest = { ...u, cue: '', first: false };
      // shorten the line word by word until it fits
      let cueWords = u.cue.replace(/\s*…$/, '').split(/\s+/);
      while (!fits(cue) && cueWords.length > 2) {
        cueWords = cueWords.slice(0, -1);
        cue.text = cueWords.join(' ') + ' …';
      }
      list.splice(ref.k, 1, cue, rest);
      this.inner.replaceChildren(renderUnit(cue));
      return;
    }
    // 3. one word taller than the screen: cut the word itself
    if (!fits(u) && u.text.length > 3) {
      let lo = 2;
      let hi = u.text.length - 2;
      let best = 2;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (fits({ ...u, text: u.text.slice(0, mid), em: [], cont: true })) { best = mid; lo = mid + 1; } else hi = mid - 1;
      }
      const left = { ...u, text: u.text.slice(0, best), e: u.s + best, em: [], cont: true };
      const right = { ...u, text: u.text.slice(best), s: u.s + best, em: [], first: false, lineStart: false, cue: '' };
      list.splice(ref.k, 1, left, right);
      this.inner.replaceChildren(renderUnit(left));
    }
  }

  // Fill the screen starting at ref.
  show(ref) {
    this.ended = false;
    this.inner.replaceChildren();
    this.root.classList.remove('ended');
    if (!ref) { this.showEnd(); return; }
    this.first = ref;
    let cur = ref;
    let last = null;
    let count = 0;
    while (cur) {
      const u = this.unit(cur);
      const starter = u.kind === 'break' || u.kind === 'heading';
      if (count && (starter || this.unit(last).kind === 'break')) break;
      const node = renderUnit(u);
      this.inner.append(node);
      if (this.overflows()) {
        if (count) { node.remove(); break; }
        this.fitSingle(cur);
        last = cur;
        count = 1;
        break;
      }
      last = cur;
      count++;
      cur = this.nextRef(cur);
    }
    this.last = last;
    const u0 = this.unit(ref);
    this.pos = { b: ref.b, o: u0.s };
    this.updateChrome();
    if (this.cb.onPosition) this.cb.onPosition(this.pos, this.fraction());
  }

  showEnd() {
    this.ended = true;
    this.root.classList.add('ended');
    const box = el('div', 'u k-heading end');
    box.append(el('div', 'ln', t('end')), el('div', 'cue', t('endHint')));
    this.inner.replaceChildren(box);
    this.nextStrip.replaceChildren();
    this.progressEl.style.width = '100%';
    this.percentEl.textContent = '100 %';
  }

  fraction() {
    if (!this.total) return 0;
    return Math.min(1, (this.sizes[this.pos.b] + this.pos.o) / this.total);
  }

  updateChrome() {
    const f = this.fraction();
    this.progressEl.style.width = (f * 100).toFixed(1) + '%';
    this.percentEl.textContent = Math.round(f * 100) + ' %';
    // What comes next: symbols only, so the voice can be prepared.
    this.nextStrip.replaceChildren();
    if (this.settings.marks.next === false) return;
    const nx = this.last && this.nextRef(this.last);
    if (!nx) { this.nextStrip.append(el('span', 'nx nx-end', '■')); return; }
    const u = this.unit(nx);
    if (u.first && u.kind !== 'break' && u.kind !== 'heading') this.nextStrip.append(el('span', 'nx nx-para', '¶'));
    if (u.kind === 'speech') this.nextStrip.append(el('span', 'nx nx-speech ' + (u.voice === 1 ? 'v1' : 'v0')));
    else if (u.kind === 'verse') this.nextStrip.append(el('span', 'nx nx-verse', '♪'));
    else if (u.kind === 'break') this.nextStrip.append(el('span', 'nx', '✻'));
    else if (u.kind === 'heading') this.nextStrip.append(el('span', 'nx nx-head', '▬'));
    else this.nextStrip.append(el('span', 'nx nx-narr', '–'));
    if (u.term) this.nextStrip.append(el('span', 'nx term', u.term));
  }

  remember() {
    this.history.push({ ...this.pos, k: this.first.k, gen: this.gen });
    if (this.history.length > 400) this.history.shift();
  }

  // Where a remembered screen started. Unit numbers are exact within one layout.
  recall(h) {
    return h.gen === this.gen ? { b: h.b, k: h.k } : this.refAt(h);
  }

  next() {
    if (!this.book) return;
    if (this.ended) { if (this.cb.onEnd) this.cb.onEnd(); return; }
    const nx = this.last && this.nextRef(this.last);
    this.remember();
    this.show(nx);
  }

  back() {
    if (!this.book) return;
    if (this.ended) {
      const h = this.history.pop();
      this.show(h ? this.recall(h) : this.refAt({ b: this.book.blocks.length - 1, o: 0 }));
      return;
    }
    const h = this.history.pop();
    if (h) { this.show(this.recall(h)); return; }
    // No history (the book was reopened here): lay the previous screen out backwards.
    let cur = this.prevRef(this.first);
    if (!cur) return;
    let start = cur;
    this.inner.replaceChildren();
    let count = 0;
    while (cur) {
      const u = this.unit(cur);
      if (count && (u.kind === 'break' || this.unit(start).kind === 'heading' || this.unit(start).kind === 'break')) break;
      this.inner.prepend(renderUnit(u));
      if (this.overflows()) { if (!count) start = cur; break; }
      start = cur;
      count++;
      cur = this.prevRef(cur);
    }
    this.show(start);
  }

  goTo(pos) {
    if (this.first && !this.ended) this.remember();
    this.show(this.refAt(pos));
  }
}
