// HTML / XHTML DOM -> normalized blocks.
// Books express the same thing in many ways (<i>, <em>, <span class="it">,
// style="font-style:italic"), so styling is resolved from tags, inline
// styles and the book's stylesheet classes.

const BLOCK_TAGS = new Set(('p div section article main header footer aside blockquote li ul ol dl dt dd ' +
  'h1 h2 h3 h4 h5 h6 pre table tr td th tbody thead figure figcaption body address center hr').split(' '));
const SKIP_TAGS = new Set('script style head nav svg math img image video audio iframe object template noscript rt rp'.split(' '));
const ITALIC_TAGS = new Set('i em cite dfn var'.split(' '));
const BOLD_TAGS = new Set('b strong'.split(' '));
const VERSE_HINT = /(^|[\s_-])(poem|poetry|verse|vers|stanza|strophe|song|lied|gedicht|lyrics?|rhyme|reim)([\s_-]|\d|$)/i;
const BREAK_HINT = /(^|[\s_-])(scene-?break|section-?break|sep(arator)?|ornament|asterism|dinkus|break)([\s_-]|\d|$)/i;
const BREAK_TEXT = /^\s*([*⁂✻❦•·~#]\s*){1,7}$|^\s*(-\s*){3,}$|^\s*(–\s*){3,}$/;

// Pull class -> style facts out of the book's CSS.
export function parseCss(css, info) {
  info = info || { italic: new Set(), bold: new Set(), upright: new Set(), italicTags: new Set(), boldTags: new Set() };
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(text))) {
    const decl = m[2].toLowerCase();
    const italic = /font-style\s*:\s*(italic|oblique)/.test(decl);
    const upright = /font-style\s*:\s*normal/.test(decl);
    const bold = /font-weight\s*:\s*(bold|bolder|[6-9]00)/.test(decl);
    if (!italic && !bold && !upright) continue;
    for (let sel of m[1].split(',')) {
      sel = sel.trim().split(/[\s>+~]+/).pop() || '';
      sel = sel.replace(/:{1,2}[\w-]+(\([^)]*\))?/g, '');
      const classes = sel.match(/\.[\w-]+/g);
      const tag = (sel.match(/^[a-zA-Z][\w-]*/) || [''])[0].toLowerCase();
      if (classes) {
        const c = classes[classes.length - 1].slice(1);
        if (italic) info.italic.add(c);
        if (upright) info.upright.add(c);
        if (bold) info.bold.add(c);
      } else if (tag && !sel.includes('#') && !sel.includes('[')) {
        if (italic) info.italicTags.add(tag);
        if (bold && !/^h[1-6]$/.test(tag)) info.boldTags.add(tag);
      }
    }
  }
  return info;
}

function classList(el) {
  const c = el.getAttribute && el.getAttribute('class');
  return c ? c.trim().split(/\s+/) : [];
}

function styleOf(el, tag, css, cur) {
  let i = cur.i;
  let b = cur.b;
  if (ITALIC_TAGS.has(tag) || css.italicTags.has(tag)) i = 1;
  if (BOLD_TAGS.has(tag) || css.boldTags.has(tag)) b = 1;
  for (const c of classList(el)) {
    if (css.italic.has(c)) i = 1;
    if (css.upright.has(c)) i = 0;
    if (css.bold.has(c)) b = 1;
  }
  const st = (el.getAttribute && el.getAttribute('style')) || '';
  if (st) {
    const s = st.toLowerCase();
    if (/font-style\s*:\s*(italic|oblique)/.test(s)) i = 1;
    if (/font-style\s*:\s*normal/.test(s)) i = 0;
    if (/font-weight\s*:\s*(bold|[6-9]00)/.test(s)) b = 1;
    if (/font-weight\s*:\s*(normal|400)/.test(s)) b = 0;
  }
  return { i, b };
}

function hidden(el) {
  if (!el.getAttribute) return false;
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return true;
  const type = el.getAttribute('epub:type') || el.getAttribute('role') || '';
  if (/pagebreak|doc-pagebreak|footnote|endnote|noteref|doc-noteref|rearnote/.test(type)) return true;
  const st = el.getAttribute('style') || '';
  return /display\s*:\s*none|visibility\s*:\s*hidden/.test(st);
}

function pushRun(runs, s, st) {
  if (!s) return;
  const last = runs[runs.length - 1];
  if (last && !last.br && !!last.i === !!st.i && !!last.b === !!st.b) { last.s += s; return; }
  const r = { s };
  if (st.i) r.i = 1;
  if (st.b) r.b = 1;
  runs.push(r);
}

function tidy(runs) {
  // collapse whitespace across run borders, trim both ends
  let prevSpace = true;
  const out = [];
  for (const r of runs) {
    let s = r.s.replace(/­/g, '').replace(/[   ]/g, ' ').replace(/\s+/g, ' ');
    if (prevSpace) s = s.replace(/^ /, '');
    if (!s) continue;
    prevSpace = s.endsWith(' ');
    out.push({ ...r, s });
  }
  while (out.length) {
    const last = out[out.length - 1];
    last.s = last.s.replace(/ $/, '');
    if (last.s) break;
    out.pop();
  }
  return out;
}

export function domToBlocks(root, cssInfo) {
  const css = cssInfo || parseCss('');
  const blocks = [];
  let runs = [];
  let hint = { verse: false };

  function flush(tag) {
    // split at <br> markers
    const lines = [[]];
    for (const r of runs) {
      if (r.br) lines.push([]);
      else lines[lines.length - 1].push(r);
    }
    runs = [];
    const tidyLines = lines.map(tidy).filter((l) => l.length);
    if (!tidyLines.length) return;
    const text = tidyLines.map((l) => l.map((r) => r.s).join('')).join(' ');
    if (BREAK_TEXT.test(text)) { blocks.push({ t: 'br' }); return; }
    if (tag && /^h[1-6]$/.test(tag)) {
      blocks.push({ t: 'h', runs: tidy(tidyLines.flatMap((l, n) => (n ? [{ s: ' ' }, ...l] : l))) });
      return;
    }
    const longest = Math.max(...tidyLines.map((l) => l.reduce((n, r) => n + r.s.length, 0)));
    if (tidyLines.length >= 2 && longest <= 64) {
      blocks.push({ t: 'v', lines: tidyLines });
      return;
    }
    const joined = tidy(tidyLines.flatMap((l, n) => (n ? [{ s: ' ' }, ...l] : l)));
    const block = { t: 'p', runs: joined };
    if (hint.verse && longest <= 64) block.verseHint = 1;
    blocks.push(block);
  }

  function walk(node, st) {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) { pushRun(runs, child.nodeValue, st); continue; }
      if (child.nodeType !== 1) continue;
      const tag = (child.localName || child.nodeName || '').toLowerCase();
      if (SKIP_TAGS.has(tag) || hidden(child)) continue;
      if (tag === 'br') { runs.push({ br: 1, s: '' }); continue; }
      if (tag === 'hr') { flush(); blocks.push({ t: 'br' }); continue; }
      if (tag === 'sup' || tag === 'sub') {
        // footnote markers: ¹ [1] * – not part of the story
        const t = (child.textContent || '').trim();
        if (/^[\[(]?[0-9*†‡]{1,4}[\])]?$/.test(t)) continue;
      }
      const cls = (child.getAttribute('class') || '') + ' ' + (child.getAttribute('epub:type') || '');
      const childStyle = styleOf(child, tag, css, st);
      if (BLOCK_TAGS.has(tag)) {
        flush();
        if (BREAK_HINT.test(cls) && !(child.textContent || '').trim()) { blocks.push({ t: 'br' }); continue; }
        const saved = hint;
        if (VERSE_HINT.test(cls)) hint = { verse: true };
        walk(child, childStyle);
        flush(tag);
        hint = saved;
      } else {
        walk(child, childStyle);
      }
    }
  }

  walk(root, { i: 0, b: 0 });
  flush();
  return mergeVerse(blocks);
}

// Poems are often marked up as one <p class="verse"> per line.
function mergeVerse(blocks) {
  const out = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (b.t === 'p' && b.verseHint) {
      if (last && last.t === 'v' && last.fromHint) last.lines.push(b.runs);
      else out.push({ t: 'v', lines: [b.runs], fromHint: 1 });
      continue;
    }
    out.push(b);
  }
  for (let i = 0; i < out.length; i++) {
    const b = out[i];
    if (b.t === 'v' && b.fromHint) {
      delete b.fromHint;
      if (b.lines.length < 2) out[i] = { t: 'p', runs: b.lines[0] };
    }
    delete b.verseHint;
  }
  // no two scene breaks in a row, none at the very start or end
  return out.filter((b, i) => !(b.t === 'br' && (i === 0 || i === out.length - 1 || out[i - 1].t === 'br')));
}

export function htmlToBook(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let css = parseCss('');
  for (const s of doc.querySelectorAll('style')) css = parseCss(s.textContent || '', css);
  const blocks = domToBlocks(doc.body, css);
  const title = (doc.querySelector('title') || {}).textContent || '';
  const lang = doc.documentElement.getAttribute('lang') || '';
  return { title: title.trim(), lang, blocks };
}
