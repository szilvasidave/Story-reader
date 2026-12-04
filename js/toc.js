// Chapters of a book: the book's own table of contents when it has one,
// otherwise its headings, otherwise the files it is made of.

import { runsText } from './profile.js';

export function tocFor(book, partLabel) {
  if (book.toc && book.toc.length >= 2) return book.toc;
  const heads = [];
  const parts = [];
  book.blocks.forEach((b, i) => {
    if (b.t === 'h') {
      const title = runsText(b.runs).trim();
      // a heading split over two blocks ("Chapter 1" / "The River") counts once
      if (title && !(heads.length && heads[heads.length - 1].b === i - 1)) heads.push({ title, b: i });
      else if (title && heads.length) heads[heads.length - 1].title += ' ' + title;
    }
    if (b.sec || i === 0) parts.push({ title: (partLabel || 'Part') + ' ' + (parts.length + 1), b: i });
  });
  if (heads.length >= 2) return heads;
  if (parts.length >= 2) return parts;
  return [];
}

// Index of the chapter that contains block b (-1 before the first chapter).
export function chapterAt(toc, b) {
  let at = -1;
  for (let i = 0; i < toc.length; i++) if (toc[i].b <= b) at = i;
  return at;
}
