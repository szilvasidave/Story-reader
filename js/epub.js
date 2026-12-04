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
    files = unzipSync(new Uint8Array(buffer));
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
    if (part.length && blocks.length) part[0].sec = 1;
    for (const b of part) blocks.push(b);
  }

  let chars = 0;
  for (const b of blocks) {
    if (b.runs) for (const r of b.runs) chars += r.s.length;
    if (b.lines) for (const l of b.lines) for (const r of l) chars += r.s.length;
  }
  if (chars < 200 && (images > 0 || fixedLayout)) throw new ImportError('pictures');
  if (!chars) throw new ImportError('empty');
  return { title, author, lang, blocks, fixedLayout };
}
