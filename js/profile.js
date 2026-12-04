// Per-book profile: which conventions does THIS book use?
// Everything here is plain counting. No AI, no network.

export const QUOTE_STYLES = {
  de_low: { open: '„', close: '“”‟"' },
  de_guil: { open: '»', close: '«' },
  fr_guil: { open: '«', close: '»' },
  en_curly: { open: '“', close: '”' },
  en_single: { open: '‘', close: '’' },
  straight: { toggle: '"' },
  dash: { dash: true },
  none: {},
};

const DASH_START = /^\s*[–—―‒]\s?\S|^\s*-\s\S/;

export function paraText(block) {
  if (block.t === 'v') return block.lines.map(runsText).join('\n');
  return runsText(block.runs || []);
}

export function runsText(runs) {
  let s = '';
  for (const r of runs) s += r.s;
  return s;
}

export function isAllItalic(block) {
  if (block.t !== 'p') return false;
  let any = false;
  for (const r of block.runs) {
    if (!r.s.trim()) continue;
    if (!r.i) return false;
    any = true;
  }
  return any;
}

function countChar(text, ch) {
  let n = 0;
  for (let i = 0; i < text.length; i++) if (text[i] === ch) n++;
  return n;
}

// Count how often each speech convention occurs in the book.
export function countQuoteStyles(blocks) {
  const c = { de_low: 0, de_guil: 0, fr_guil: 0, en_curly: 0, en_single: 0, straight: 0, dash: 0 };
  for (const b of blocks) {
    if (b.t !== 'p') continue;
    const t = paraText(b);
    const low = countChar(t, '„');
    c.de_low += low;
    if (!low) c.en_curly += countChar(t, '“');
    const a = t.indexOf('»');
    const z = t.indexOf('«');
    if (a >= 0 && (z < 0 || a < z)) c.de_guil += countChar(t, '»');
    else if (z >= 0) c.fr_guil += countChar(t, '«');
    c.straight += Math.floor(countChar(t, '"') / 2);
    // Opening single quote at a word start: ‘Hello
    const m = t.match(/(^|[\s(])‘(?=\p{L})/gu);
    if (m) c.en_single += m.length;
    if (DASH_START.test(t)) c.dash += 1;
  }
  return c;
}

export function rankQuoteStyles(counts) {
  return Object.keys(counts)
    .filter((k) => counts[k] > 0)
    .sort((a, b) => counts[b] - counts[a]);
}

const STOP = {
  de: ' der die das und nicht ist ein eine sich mit auf dem den war auch aber wie noch nur ich sie er wir ihr zu von es so als ',
  en: ' the and was that with his her for not you had but she him they this have from what were said there when ',
  hu: ' és hogy nem egy az is volt meg de csak már még mint ezt azt van aki ami ha én te ő mi ki ',
  fr: ' le la les et que qui dans pour pas une des est elle il avec mais sur plus tout comme nous vous ',
  es: ' el la los las que y en un una no se con por para su más pero como está muy todo ',
  it: ' il la che di e un una non per con sono ma come più anche gli le del della era ',
  nl: ' de het een en van dat niet met voor zijn maar ook als nog wel naar haar hij ze ',
};

// Guess the language from very common words. Used for hyphenation only.
export function guessLang(blocks) {
  const score = {};
  let seen = 0;
  for (const b of blocks) {
    if (b.t !== 'p') continue;
    const words = paraText(b).toLowerCase().split(/[^\p{L}]+/u);
    for (const w of words) {
      if (!w) continue;
      const k = ' ' + w + ' ';
      for (const lang in STOP) if (STOP[lang].includes(k)) score[lang] = (score[lang] || 0) + 1;
    }
    seen += words.length;
    if (seen > 4000) break;
  }
  let best = '';
  let n = 0;
  for (const lang in score) if (score[lang] > n) { best = lang; n = score[lang]; }
  return n >= 5 ? best : '';
}

export function detectProfile(book) {
  const blocks = book.blocks;
  const counts = countQuoteStyles(blocks);
  const ranked = rankQuoteStyles(counts);
  let paras = 0;
  let italicParas = 0;
  let verseBlocks = 0;
  for (const b of blocks) {
    if (b.t === 'p') { paras++; if (isAllItalic(b)) italicParas++; }
    if (b.t === 'v') verseBlocks++;
  }
  // A convention must show up more than once to count, unless the text is tiny.
  const min = paras > 40 ? 3 : 1;
  const quote = ranked.length && counts[ranked[0]] >= min ? ranked[0] : 'none';
  return {
    v: 1,
    quote,
    candidates: ranked,
    counts,
    italic: 'thought', // meaning of whole-italic paragraphs: 'verse' | 'thought' | 'plain'
    verse: true, // treat line-broken blocks as song or poem
    lang: (book.lang || '').slice(0, 2).toLowerCase() || guessLang(blocks) || '',
    stats: { paras, italicParas, verseBlocks },
    checked: false,
  };
}

// Pick short, typical samples for the one-time check after import.
export function pickSamples(book, profile) {
  const out = { speech: -1, italic: -1, verse: -1 };
  const blocks = book.blocks;
  const style = QUOTE_STYLES[profile.quote] || {};
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.t === 'p') {
      const t = paraText(b);
      if (out.speech < 0 && t.length > 30 && t.length < 260) {
        const hit = style.dash ? DASH_START.test(t)
          : style.toggle ? countChar(t, '"') >= 2
            : style.open ? t.includes(style.open) : false;
        // Prefer a paragraph that also has narration next to the speech.
        if (hit && /[\p{L}]{3,}/u.test(t)) out.speech = i;
      }
      if (out.italic < 0 && isAllItalic(b) && t.length > 15 && t.length < 260) out.italic = i;
    } else if (b.t === 'v' && out.verse < 0 && b.lines.length >= 2) {
      out.verse = i;
    }
    if (out.speech >= 0 && out.italic >= 0 && out.verse >= 0) break;
  }
  return out;
}
