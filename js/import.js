// One entry point for every supported file type.

import { epubToBook, ImportError } from './epub.js';
import { htmlToBook } from './dom2blocks.js';
import { textToBlocks, decodeText } from './text2blocks.js';
import { detectProfile } from './profile.js';

export { ImportError };

const KINDLE = /\.(azw3?|mobi|kfx|prc)$/i;

function nameToTitle(name) {
  return name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Book';
}

function firstHeading(blocks) {
  const h = blocks.find((b) => b.t === 'h');
  return h ? h.runs.map((r) => r.s).join('').trim() : '';
}

export async function importFile(file) {
  const name = file.name || 'book';
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  let book;
  if (isPdf || /\.pdf$/i.test(name)) throw new ImportError('pdf');
  if (KINDLE.test(name)) throw new ImportError('kindle');
  if (/\.(docx?|odt|rtf|fb2|cbz|djvu)$/i.test(name)) throw new ImportError('later');
  if (isZip || /\.epub$/i.test(name)) {
    book = epubToBook(buffer);
  } else {
    const text = decodeText(bytes);
    if (/\.(x?html?)$/i.test(name) || /^\s*(<!doctype html|<html|<\?xml)/i.test(text.slice(0, 300))) {
      book = htmlToBook(text);
    } else {
      // binary junk? refuse instead of showing garbage
      const sample = text.slice(0, 2000);
      const odd = (sample.match(/[\u0000-\u0008\u000e-\u001f�]/g) || []).length;
      if (sample.length && odd / sample.length > 0.05) throw new ImportError('badfile');
      book = { blocks: textToBlocks(text) };
    }
  }
  if (!book.blocks.length) throw new ImportError('empty');
  book.title = (book.title || '').trim() || firstHeading(book.blocks) || nameToTitle(name);
  book.author = book.author || '';
  book.id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  book.added = Date.now();
  book.file = name;
  book.profile = detectProfile(book);
  book.toc = book.toc || [];
  // start where the story begins, not at the title page or imprint
  book.pos = { b: book.start || 0, o: 0 };
  return book;
}
