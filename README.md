# Story Reader

A phone app for reading ebooks **aloud** when you need very large text.

At 4× magnification a phone shows only a few words, so you cannot see who
speaks next or that a song is coming. Story Reader shows the text one phrase
at a time and puts marks in front of it, so you can tell the story instead of
just saying the words.

Open it: https://szilvasidave.github.io/Story-reader/
On iPhone: Share → Add to Home Screen. It then works offline.

## Marks

All marks come from the book's own punctuation and formatting, by fixed rules.
No AI is involved and nothing leaves the device.

| Mark | Meaning | Derived from |
| --- | --- | --- |
| Solid bar / dashed bar | Someone speaks; the bar style changes when the voice changes | Quotation marks („ “, » «, « », “ ”, ‘ ’, " ") or dash dialogue |
| ↪ small line above | Who speaks and how (“growled the bear”) | The book's own words after the speech, shown before it |
| **?** **!** **…** badge | How the sentence ends, shown at its start | Closing punctuation |
| ♪ dotted bar | Song or poem | Line-broken blocks, verse markup |
| Thin bar, slanted text | Thoughts or a letter | Paragraphs set entirely in italics |
| Underline | Stressed word | Italics or bold inside a sentence |
| ¶ | New paragraph | Paragraph breaks |
| Strip at the bottom | What the next screen starts with | The marks of the next phrase |

Books differ, so each book gets a profile on import (which quotation style it
uses, what italics mean). The app detects it by counting and asks up to three
yes/no questions with real samples from the book.

## Files it opens

- EPUB 2 and 3 (reflowable, not copy-protected)
- HTML and XHTML
- Plain text and Markdown-style text

Not yet: Kindle formats, FB2, Word, PDF, picture books whose text is part of
the images. Copy-protected books are refused; the app never removes protection.

## Controls

- Tap: next phrase. Tap the edge (left by default): back. Swipe works too.
- Keyboard or Bluetooth pedal: Space / → / Enter next, ← / Backspace back.
- **☰**: chapters, with previous / next. Uses the book's own table of contents,
  otherwise its headings, otherwise the files it is made of.
- **Aa**: text size (18–160 px), colors, line spacing, font, which marks to show.

The app remembers the place in every book and all settings. When it starts, it
returns to the book that was open last; leaving a book with **‹** shows the
book list instead, with a **Continue** button on top.

## Example book

The library offers *The Wind in the Willows* by Kenneth Grahame as a real,
professionally produced EPUB (Standard Ebooks edition, public domain). It goes
through the same import as any other file. See `examples/README.md`.

## Development

No build step. Serve the folder and open it:

```
python3 -m http.server 8000
```

Tests:

```
node tests/rules.test.mjs
python3 tests/make_epub.py /tmp/fixtures
python3 tests/browser_test.py . /tmp/fixtures /tmp/shots   # needs Playwright and Chrome
```

Layout: `js/import.js` turns every file into one normalized structure
(`dom2blocks.js`, `text2blocks.js`, `epub.js`), `js/profile.js` detects the
book's conventions, `js/marks.js` is the rule engine, `js/reader.js` fills the
screen at the chosen size, `js/toc.js` finds the chapters.

## Third-party parts

- [fflate](https://github.com/101arrowz/fflate) (MIT) for unzipping EPUB files, in `vendor/fflate`
- [Atkinson Hyperlegible](https://www.brailleinstitute.org/freefont/) (SIL Open Font License) in `fonts`
