// Rule engine: normalized blocks + book profile -> reading units with marks.
// A unit is one phrase the reader says in one breath. Every mark comes from
// the book's own punctuation and formatting.

import { QUOTE_STYLES, paraText, runsText, isAllItalic } from './profile.js';

const CLOSERS = '“”‟"«»’‘)]›‹';
const TERMINATORS = '.!?…';
const ABBREV = new Set(('dr mr mrs ms st prof nr bzw usw ca vgl etc evtl ggf inkl sog hr fr jr sr vs no ' +
  'bzgl zzgl tel str mio mrd jh chr geb gest hrsg aufl bd nb ps approx dept fig vol').split(' '));
// Words a long clause may be split in front of.
const SOFT_BREAK = new Set(('und oder aber denn dass daß weil wenn als ob wie bis damit obwohl während sondern ' +
  'der die das dem den mit von vor für auf aus bei nach über unter zwischen durch gegen ohne um in im an am zu zur zum ' +
  'and or but that because when while with from into onto over under through before after until which who where for to of in on at by ' +
  'és vagy de hogy mert amikor mint aki ami ha meg').split(' '));

const isLetter = (ch) => !!ch && ch.toLowerCase() !== ch.toUpperCase();
const isLower = (ch) => isLetter(ch) && ch === ch.toLowerCase();
const isUpper = (ch) => isLetter(ch) && ch === ch.toUpperCase();

// ---------------------------------------------------------------- speech

// Returns { spans: [[start, end]], openAtEnd } for one paragraph.
export function speechSpans(text, styleName, startInSpeech) {
  const style = QUOTE_STYLES[styleName] || {};
  const spans = [];
  let openAtEnd = false;
  if (style.dash) {
    const m = text.match(/^\s*[–—―‒-]\s?/);
    if (!m) return { spans, openAtEnd };
    // "– Speech. – said he. – More speech."  ->  speech / tag / speech
    const re = /\s[–—―‒]\s/g;
    let pos = 0;
    let speech = true;
    let hit;
    while ((hit = re.exec(text))) {
      if (speech) spans.push([pos, hit.index]);
      pos = hit.index + 1;
      speech = !speech;
    }
    if (speech) spans.push([pos, text.length]);
    return { spans, openAtEnd };
  }
  if (!style.open && !style.toggle) return { spans, openAtEnd };
  let inSpeech = !!startInSpeech;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (style.toggle) {
      if (ch !== style.toggle) continue;
      if (!inSpeech) { inSpeech = true; start = i; } else { inSpeech = false; spans.push([start, i + 1]); }
      continue;
    }
    if (!inSpeech) {
      if (ch === style.open) {
        // ‘ only opens at a word start
        if (styleName === 'en_single' && i > 0 && isLetter(text[i - 1])) continue;
        inSpeech = true;
        start = i;
      }
    } else if (style.close.includes(ch)) {
      if (styleName === 'en_single') {
        // ’ inside a word is an apostrophe (don’t), not a closing mark
        if (isLetter(text[i + 1]) || /\s/.test(text[i - 1] || ' ')) continue;
      }
      inSpeech = false;
      spans.push([start, i + 1]);
    } else if (ch === style.open && styleName !== 'en_single') {
      // A second opening mark without a close: restart, the first was a typo.
      start = i;
    }
  }
  if (inSpeech) { spans.push([start, text.length]); openAtEnd = true; }
  // Pull punctuation that directly follows the closing mark into the speech: “…!”, said
  for (const sp of spans) {
    while (sp[1] < text.length && ',.;:'.includes(text[sp[1]])) sp[1]++;
  }
  return { spans, openAtEnd };
}

// The book's own words after the speech ("growled the bear"), shown before it.
export function cueFor(text, span, nextStart, dashStyle) {
  const gap = text.slice(span[1], nextStart);
  const t = gap.trim().replace(/^[–—―‒-]\s*/, '');
  if (t.length < 3) return '';
  const spanText = text.slice(span[0], span[1]);
  const inner = spanText.replace(/[\s“”‟"«»’‘,.;:–—―‒-]+/gu, '');
  // “Come,” Peter said.  /  „Komm“, sagte Peter.  -> the speech ends in a comma
  const attached = !dashStyle && /,[\s“”‟"«»’‘]*$/u.test(spanText);
  const first = t[0];
  const ok = isLower(first) || (attached && isLetter(first));
  if (!ok || !inner) return '';
  let cue = t.split(/[.!?…:;]/)[0].trim();
  if (cue.length < 3) return '';
  if (cue.length > 48) {
    cue = cue.slice(0, 48);
    cue = cue.slice(0, cue.lastIndexOf(' ')).replace(/[,\s]+$/, '') + ' …';
  }
  return cue;
}

// ---------------------------------------------------------------- sentences

function terminatorOf(s) {
  let i = s.length - 1;
  while (i >= 0 && (CLOSERS.includes(s[i]) || s[i] === ',' || s[i] === ';' || s[i] === ':' || /\s/.test(s[i]))) i--;
  if (i < 0) return '';
  const ch = s[i];
  if (ch === '?') return '?';
  if (ch === '!') return s[i - 1] === '?' ? '?' : '!';
  if (ch === '…') return '…';
  if (ch === '.' && s[i - 1] === '.' && s[i - 2] === '.') return '…';
  return '';
}

// Split text[s..e) into sentences. Returns [[start, end]].
export function splitSentences(text, s, e) {
  const out = [];
  let start = s;
  let i = s;
  while (i < e) {
    const ch = text[i];
    if (!TERMINATORS.includes(ch)) { i++; continue; }
    let j = i;
    while (j < e && TERMINATORS.includes(text[j])) j++;
    while (j < e && CLOSERS.includes(text[j])) j++;
    while (j < e && ',;:'.includes(text[j])) j++;
    if (j >= e) break;
    let k = j;
    while (k < e && /\s/.test(text[k])) k++;
    if (k === j || k >= e) { i = j; continue; } // no space after: 3.5 or U.S.A
    const next = text[k];
    const startsNew = isUpper(next) || /[0-9]/.test(next) || '„“»«‘"–—―'.includes(next);
    let boundary = startsNew && !',;:'.includes(text[j - 1]);
    if (boundary && ch === '.' && text[i + 1] !== '.') {
      // abbreviation, initial or ordinal number?
      let w = i - 1;
      while (w >= s && (isLetter(text[w]) || /[0-9]/.test(text[w]))) w--;
      const word = text.slice(w + 1, i);
      if (word.length === 1 && isLetter(word)) boundary = false;
      else if (ABBREV.has(word.toLowerCase())) boundary = false;
      else if (/^[0-9]+$/.test(word)) boundary = false;
    }
    if (boundary) { out.push([start, k]); start = k; }
    i = k;
  }
  if (start < e) out.push([start, e]);
  return out;
}

// ---------------------------------------------------------------- clauses

function splitLong(text, s, e, maxChars, out) {
  const len = e - s;
  if (len <= maxChars) { out.push([s, e]); return; }
  // candidate split points: word starts
  const mid = s + len / 2;
  let best = -1;
  let bestScore = Infinity;
  const re = /\s+/g;
  re.lastIndex = s;
  let m;
  while ((m = re.exec(text)) && m.index < e) {
    const at = m.index + m[0].length;
    if (at <= s + 3 || at >= e - 3) continue;
    const word = text.slice(at, at + 12).toLowerCase().match(/^[\p{L}]+/u);
    const soft = word && SOFT_BREAK.has(word[0]);
    const score = Math.abs(at - mid) - (soft ? len * 0.18 : 0);
    if (score < bestScore) { bestScore = score; best = at; }
  }
  if (best < 0) { out.push([s, e]); return; }
  splitLong(text, s, best, maxChars, out);
  splitLong(text, best, e, maxChars, out);
}

// Split one sentence into phrase units at clause punctuation.
export function splitClauses(text, s, e, maxChars) {
  const parts = [];
  let start = s;
  for (let i = s; i < e; i++) {
    const ch = text[i];
    if (',;:'.includes(ch)) {
      let j = i + 1;
      while (j < e && CLOSERS.includes(text[j])) j++;
      if (j < e && /\s/.test(text[j]) && !/[0-9]/.test(text[i - 1] || '') ) {
        while (j < e && /\s/.test(text[j])) j++;
        if (j < e) { parts.push([start, j]); start = j; }
        i = j - 1;
      }
    } else if ('–—―'.includes(ch) && /\s/.test(text[i - 1] || '') && /\s/.test(text[i + 1] || '') && i > start + 1) {
      parts.push([start, i]);
      start = i;
    }
  }
  if (start < e) parts.push([start, e]);
  // merge very short clauses ("So, so,") with a neighbour when it still fits
  const MIN = 14;
  const merged = [];
  for (const p of parts) {
    const last = merged[merged.length - 1];
    if (last && (last[1] - last[0] < MIN || p[1] - p[0] < MIN) && p[1] - last[0] <= maxChars) last[1] = p[1];
    else merged.push([p[0], p[1]]);
  }
  const out = [];
  for (const p of merged) splitLong(text, p[0], p[1], maxChars, out);
  return out;
}

// ---------------------------------------------------------------- book context

// One linear pass over the whole book: speech spans, voice changes, cues.
// Cheap, and it gives every paragraph the state it needs from the ones before.
export function buildContext(book, profile) {
  const ctx = new Array(book.blocks.length);
  const dash = profile.quote === 'dash';
  let voice = 1;
  let carry = false;
  const style = QUOTE_STYLES[profile.quote] || {};
  const opener = style.open || style.toggle;
  for (let b = 0; b < book.blocks.length; b++) {
    const block = book.blocks[b];
    if (block.t !== 'p') { ctx[b] = null; carry = false; continue; }
    const text = paraText(block);
    // A quotation left open only counts as "same speaker goes on" if the next
    // paragraph starts with a fresh opening mark (the usual convention). A
    // missing closing mark therefore never turns the rest of the book into speech.
    const continued = carry && !!opener && text.trimStart()[0] === opener;
    const { spans, openAtEnd } = speechSpans(text, profile.quote, false);
    carry = openAtEnd;
    let v = -1;
    const cues = [];
    if (spans.length) {
      if (!continued) voice = voice ? 0 : 1;
      v = voice;
      for (let k = 0; k < spans.length; k++) {
        const nextStart = k + 1 < spans.length ? spans[k + 1][0] : text.length;
        cues.push(profile.cues === false ? '' : cueFor(text, spans[k], nextStart, dash));
      }
    }
    ctx[b] = { spans, voice: v, cues };
  }
  return ctx;
}

// ---------------------------------------------------------------- units

function emphasisRanges(runs) {
  const out = [];
  let pos = 0;
  for (const r of runs) {
    const end = pos + r.s.length;
    if ((r.i || r.b) && r.s.trim()) out.push([pos, end, r.b ? 'b' : 'i']);
    pos = end;
  }
  return out;
}

function clip(ranges, s, e) {
  const out = [];
  for (const r of ranges) {
    const a = Math.max(r[0], s);
    const z = Math.min(r[1], e);
    if (a < z) out.push([a - s, z - s, r[2]]);
  }
  return out;
}

function trimRange(text, s, e) {
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  return [s, e];
}

// All units of one block. maxChars is how much fits on the screen right now.
export function unitsForBlock(book, profile, ctx, b, maxChars) {
  const block = book.blocks[b];
  const units = [];
  const marks = profile.marks || {};
  if (block.t === 'br') {
    units.push({ b, s: 0, e: 0, text: '', kind: 'break', first: true });
    return units;
  }
  if (block.t === 'h') {
    const text = runsText(block.runs).trim();
    const parts = [];
    splitLong(text, 0, text.length, maxChars, parts);
    parts.forEach((p, n) => units.push({ b, s: p[0], e: p[1], text: text.slice(p[0], p[1]).trim(), kind: 'heading', first: n === 0 }));
    return units;
  }
  if (block.t === 'v') {
    const asVerse = profile.verse !== false;
    let pos = 0;
    block.lines.forEach((line, n) => {
      const text = runsText(line);
      const em = emphasisRanges(line);
      const parts = [];
      const [ts, te] = trimRange(text, 0, text.length);
      splitLong(text, ts, te, maxChars, parts);
      parts.forEach((p, m) => {
        units.push({
          b, s: pos + p[0], e: pos + p[1], text: text.slice(p[0], p[1]).trim(),
          kind: asVerse ? 'verse' : 'narr', first: n === 0 && m === 0, lineStart: m === 0,
          term: marks.term === false ? '' : terminatorOf(text.slice(p[0], p[1])),
          em: clip(em, p[0], p[1]),
        });
      });
      pos += text.length + 1;
    });
    return units;
  }
  // paragraph
  const text = paraText(block);
  const allItalic = isAllItalic(block);
  const italicMode = allItalic ? (profile.italic || 'thought') : '';
  const em = allItalic ? [] : emphasisRanges(block.runs);
  const c = ctx[b] || { spans: [], voice: -1, cues: [] };
  // pieces: alternating narration and speech
  const pieces = [];
  let pos = 0;
  c.spans.forEach((sp, k) => {
    if (sp[0] > pos) pieces.push({ s: pos, e: sp[0], kind: 'narr' });
    pieces.push({ s: sp[0], e: sp[1], kind: 'speech', cue: c.cues[k] });
    pos = sp[1];
  });
  if (pos < text.length) pieces.push({ s: pos, e: text.length, kind: 'narr' });
  let first = true;
  for (const piece of pieces) {
    const [ps, pe] = trimRange(text, piece.s, piece.e);
    if (ps >= pe) continue;
    let cue = piece.cue || '';
    for (const sent of splitSentences(text, ps, pe)) {
      const [ss, se] = trimRange(text, sent[0], sent[1]);
      if (ss >= se) continue;
      const term = marks.term === false ? '' : terminatorOf(text.slice(ss, se));
      for (const cl of splitClauses(text, ss, se, maxChars)) {
        const [us, ue] = trimRange(text, cl[0], cl[1]);
        if (us >= ue) continue;
        let kind = piece.kind;
        if (kind === 'speech' && marks.speech === false) kind = 'narr';
        if (italicMode === 'verse') kind = 'verse';
        units.push({
          b, s: us, e: ue, text: text.slice(us, ue), kind,
          voice: kind === 'speech' ? c.voice : -1,
          term, cue: kind === 'speech' && marks.cue !== false ? cue : '',
          first, thought: italicMode === 'thought',
          em: marks.em === false ? [] : clip(em, us, ue),
        });
        cue = '';
        first = false;
      }
    }
  }
  return units;
}

// Split one unit in two at a word boundary (used when it does not fit the screen).
export function splitUnitAt(unit, wordCount) {
  const words = unit.text.split(/(\s+)/);
  let cut = 0;
  let seen = 0;
  for (let i = 0; i < words.length; i++) {
    if (i % 2 === 0) seen++;
    cut += words[i].length;
    if (seen >= wordCount) break;
  }
  if (cut <= 0 || cut >= unit.text.length) return null;
  const leftText = unit.text.slice(0, cut).trimEnd();
  const rightStart = unit.text.length - unit.text.slice(cut).trimStart().length;
  const left = { ...unit, text: leftText, e: unit.s + leftText.length, em: clip(unit.em || [], 0, leftText.length) };
  const right = {
    ...unit, text: unit.text.slice(rightStart), s: unit.s + rightStart, cue: '', first: false, lineStart: false,
    em: clip(unit.em || [], rightStart, unit.text.length),
  };
  return [left, right];
}
