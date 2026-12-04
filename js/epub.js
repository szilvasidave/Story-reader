// EPUB 2 / EPUB 3 -> normalized book.

import { unzipSync, strFromU8 } from '../vendor/fflate/fflate.js';
import { domToBlocks, parseCss } from './dom2blocks.js';

export class ImportError extends Error {
  constructor(code, detail) {
    super(code);
    this.code = code;
    this.detail = detail || '';
  }
}

function resolve(base, href) {
  const clean = decodeURIComponent(href.split('#')[0]);
  const parts = (base ? base.split('/').slice(0, -1) : []).concat(clean.split('/'));
  const out = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p && p !== '.') out.push(p);
  }
  return out.join('/');
}

function xml(text, type) {
  return new DOMParser().parseFromString(text, type || 'application/xml');
}

function byLocal(node, name) {
  const out = [];
  const all = node.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) if (all[i].localName === name) out.push(all[i]);
  return out;
}

function decode(bytes) {
  // honour an XML encoding declaration if it is not UTF-8
  const head = strFromU8(bytes.subarray(0, 200), true);
  const m = head.match(/encoding=["']([\w-]+)["']/i);
  const enc = m ? m[1].toLowerCase() : 'utf-8';
  try {
    return new TextDecoder(enc).decode(bytes);
  } catch (e) {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

const FONT_OBFUSCATION = /idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/;

function checkProtection(files, find) {
  // Copy protection schemes leave a recognisable file. We never try to remove them.
  if (find('META-INF/rights.xml')) throw new ImportError('drm', 'Adobe');
  if (find('META-INF/license.lcpl')) throw new ImportError('drm', 'LCP');
  if (find('META-INF/sinf.xml')) throw new ImportError('drm', 'Apple');
  const enc = find('META-INF/encryption.xml');
  if (enc) {
    const doc = xml(decode(enc));
    for (const data of byLocal(doc, 'EncryptedData')) {
      const method = byLocal(data, 'EncryptionMethod')[0];
      const alg = method ? method.getAttribute('Algorithm') || '' : '';
      const ref = byLocal(data, 'CipherReference')[0];
      const uri = ref ? ref.getAttribute('URI') || '' : '';
      if (!FONT_OBFUSCATION.test(alg) && /\.(x?html?|xml)$/i.test(uri)) throw new ImportError('drm', 'encrypted');
    }
  }
}

export function epubToBook(buffer) {
  let files;
  try {
    // Only text is unpacked. Pictures can be many megabytes and are not shown.
    files = unzipSync(new Uint8Array(buffer), {
      filter: (f) => /^META-INF\//i.test(f.name) || /\.(x?html?|xml|opf|ncx|css)$/i.test(f.name) || f.name === 'mimetype',
    });
  } catch (e) {
    throw new ImportError('badfile', String(e && e.message));
  }
  const lower = {};
  for (const k in files) lower[k.toLowerCase()] = k;
  const find = (path) => files[path] || files[lower[path.toLowerCase()]];

  checkProtection(files, find);

  const container = find('META-INF/container.xml');
  if (!container) throw new ImportError('badfile', 'no container.xml');
  const rootfile = byLocal(xml(decode(container)), 'rootfile')[0];
  const opfPath = rootfile && rootfile.getAttribute('full-path');
  const opfBytes = opfPath && find(opfPath);
  if (!opfBytes) throw new ImportError('badfile', 'no package file');
  const opf = xml(decode(opfBytes));

  const text = (name) => {
    const el = byLocal(opf, name)[0];
    return el ? (el.textContent || '').trim() : '';
  };
  const title = text('title');
  const author = text('creator');
  const lang = text('language');
  let fixedLayout = false;
  for (const meta of byLocal(opf, 'meta')) {
    if (meta.getAttribute('property') === 'rendition:layout' && /pre-paginated/.test(meta.textContent || '')) fixedLayout = true;
    if (meta.getAttribute('name') === 'fixed-layout' && /true/i.test(meta.getAttribute('content') || '')) fixedLayout = true;
  }

  const manifest = {};
  let css = parseCss('');
  let images = 0;
  for (const item of byLocal(opf, 'item')) {
    const id = item.getAttribute('id');
    const href = resolve(opfPath, item.getAttribute('href') || '');
    const type = item.getAttribute('media-type') || '';
    manifest[id] = { href, type, props: item.getAttribute('properties') || '' };
    if (/css/.test(type) || /\.css$/i.test(href)) {
      const bytes = find(href);
      if (bytes) css = parseCss(decode(bytes), css);
    }
    if (/^image\//.test(type)) images++;
  }

  const blocks = [];
  const anchors = {}; // "file" and "file#id" -> block number
  let navHref = '';
  let ncxHref = '';
  for (const id in manifest) {
    if (/\bnav\b/.test(manifest[id].props)) navHref = manifest[id].href;
    if (/dtbncx/.test(manifest[id].type) || /\.ncx$/i.test(manifest[id].href)) ncxHref = manifest[id].href;
  }
  for (const ref of byLocal(opf, 'itemref')) {
    const item = manifest[ref.getAttribute('idref')];
    if (!item || /\bnav\b/.test(item.props)) continue;
    const bytes = find(item.href);
    if (!bytes) continue;
    const src = decode(bytes);
    let doc = xml(src, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length || !doc.body) doc = xml(src, 'text/html');
    if (!doc.body) continue;
    // a table-of-contents page inside the reading order is not story text
    const type = (doc.body.getAttribute('epub:type') || '') + ' ' + (doc.body.getAttribute('class') || '');
    if (/\b(toc|landmarks|titlepage|copyright-page|cover)\b/i.test(type)) continue;
    let local = css;
    for (const s of doc.querySelectorAll('style')) local = parseCss(s.textContent || '', local);
    const part = domToBlocks(doc.body, local);
    if (!part.length) continue;
    if (blocks.length) part[0].sec = 1;
    anchors[item.href] = blocks.length;
    for (const b of part) {
      if (b.ids) {
        for (const id of b.ids) anchors[item.href + '#' + id] = blocks.length;
        delete b.ids;
      }
      blocks.push(b);
    }
  }

  // ---- table of contents: EPUB 3 nav first, then the EPUB 2 NCX
  const target = (base, href) => {
    if (!href) return -1;
    const frag = href.includes('#') ? href.slice(href.indexOf('#') + 1) : '';
    const file = resolve(base, href);
    const exact = frag ? anchors[file + '#' + decodeURIComponent(frag)] : undefined;
    const b = exact != null ? exact : anchors[file];
    return b != null ? b : -1;
  };
  const label = (node) => (node.textContent || '').replace(/\s+/g, ' ').trim();
  let toc = [];
  let start = -1;
  const navBytes = navHref && find(navHref);
  if (navBytes) {
    const src = decode(navBytes);
    let doc = xml(src, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length) doc = xml(src, 'text/html');
    for (const nav of byLocal(doc, 'nav')) {
      const type = nav.getAttribute('epub:type') || nav.getAttribute('role') || '';
      if (/\btoc\b/.test(type) || (!type && !toc.length)) {
        for (const a of byLocal(nav, 'a')) {
          const b = target(navHref, a.getAttribute('href'));
          if (b >= 0 && label(a)) toc.push({ title: label(a), b });
        }
      } else if (/landmarks/.test(type)) {
        // where the story itself begins, after title page and imprint
        for (const a of byLocal(nav, 'a')) {
          if (/\bbodymatter\b/.test(a.getAttribute('epub:type') || '')) start = target(navHref, a.getAttribute('href'));
        }
      }
    }
  }
  const ncxBytes = !toc.length && ncxHref && find(ncxHref);
  if (ncxBytes) {
    const doc = xml(decode(ncxBytes));
    for (const point of byLocal(doc, 'navPoint')) {
      const text = byLocal(point, 'text')[0];
      const content = byLocal(point, 'content')[0];
      const b = target(ncxHref, content && content.getAttribute('src'));
      if (b >= 0 && text && label(text)) toc.push({ title: label(text), b });
    }
  }
  if (start < 0) {
    // EPUB 2: <guide><reference type="text" href="…"/>
    for (const r of byLocal(opf, 'reference')) {
      if (/^(text|bodymatter|start)$/i.test(r.getAttribute('type') || '')) start = target(opfPath, r.getAttribute('href'));
    }
  }
  // in reading order, one entry per place
  toc.sort((x, y) => x.b - y.b);
  toc = toc.filter((e, i) => i === 0 || e.b !== toc[i - 1].b);

  let chars = 0;
  for (const b of blocks) {
    if (b.runs) for (const r of b.runs) chars += r.s.length;
    if (b.lines) for (const l of b.lines) for (const r of l) chars += r.s.length;
  }
  if (chars < 200 && (images > 0 || fixedLayout)) throw new ImportError('pictures');
  if (!chars) throw new ImportError('empty');
  return { title, author, lang, blocks, fixedLayout, toc, start: start > 0 ? start : 0 };
}
