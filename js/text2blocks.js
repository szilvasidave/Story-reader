// Plain text and Markdown-style text -> normalized blocks.

const BREAK_LINE = /^\s*(\*\s*){3,}$|^\s*(-\s*){3,}$|^\s*(_\s*){3,}$|^\s*[⁂✻❦•·~#]{1,5}\s*$|^\s*(•\s*){3,}$/;

// _italic_, *italic*, **bold**
export function inlineRuns(text) {
  const runs = [];
  const re = /\*\*([^*\n]+)\*\*|(?<![\p{L}\p{N}])_([^_\n]+)_(?![\p{L}\p{N}])|(?<![\p{L}\p{N}*])\*([^*\s][^*\n]*)\*(?![\p{L}\p{N}*])/gu;
  let pos = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > pos) runs.push({ s: text.slice(pos, m.index) });
    if (m[1] != null) runs.push({ s: m[1], b: 1 });
    else runs.push({ s: m[2] != null ? m[2] : m[3], i: 1 });
    pos = m.index + m[0].length;
  }
  if (pos < text.length) runs.push({ s: text.slice(pos) });
  return runs.length ? runs : [{ s: text }];
}

const clean = (s) => s.replace(/­/g, '').replace(/[   ]/g, ' ').replace(/[ \t]+/g, ' ').trim();

export function textToBlocks(raw) {
  const text = raw.replace(/\r\n?/g, '\n').replace(/^﻿/, '');
  const lines = text.split('\n');
  const hasBlank = /\n[ \t]*\n/.test(text);
  const blocks = [];
  const groups = [];
  if (hasBlank) {
    let cur = [];
    for (const line of lines) {
      if (line.trim()) cur.push(line);
      else if (cur.length) { groups.push(cur); cur = []; }
    }
    if (cur.length) groups.push(cur);
  } else {
    for (const line of lines) if (line.trim()) groups.push([line]);
  }
  // Is the text hard-wrapped (every line broken at a fixed width)?
  let longest = 0;
  for (const g of groups) for (const l of g) if (l.length > longest) longest = l.length;
  for (const g of groups) {
    if (g.length === 1) {
      const line = g[0];
      if (BREAK_LINE.test(line)) { blocks.push({ t: 'br' }); continue; }
      const h = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
      if (h) { blocks.push({ t: 'h', runs: inlineRuns(clean(h[2])) }); continue; }
      const s = clean(line);
      if (s) blocks.push({ t: 'p', runs: inlineRuns(s) });
      continue;
    }
    const lens = g.map((l) => l.trim().length);
    const max = Math.max(...lens);
    // Several short lines that never reach the wrap width: verse, not prose.
    const verse = max <= 52 && max < longest * 0.8 && g.length >= 2;
    if (verse) blocks.push({ t: 'v', lines: g.map((l) => inlineRuns(clean(l))) });
    else {
      const s = clean(g.join(' '));
      if (s) blocks.push({ t: 'p', runs: inlineRuns(s) });
    }
  }
  return blocks;
}

export function decodeText(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
