// Run with: node tests/rules.test.mjs
import assert from 'node:assert/strict';
import { textToBlocks } from '../js/text2blocks.js';
import { detectProfile } from '../js/profile.js';
import { buildContext, unitsForBlock, speechSpans, splitSentences, splitClauses, splitUnitAt } from '../js/marks.js';
import { sampleBooks } from '../js/sample.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { console.error('FAIL', name, '\n  ', e.message); process.exitCode = 1; }
}

function bookFrom(text, lang) {
  const book = { blocks: textToBlocks(text), lang: lang || '' };
  book.profile = detectProfile(book);
  return book;
}
function allUnits(book, max = 60) {
  const ctx = buildContext(book, book.profile);
  return book.blocks.flatMap((_, b) => unitsForBlock(book, book.profile, ctx, b, max));
}

test('German low quotes are detected', () => {
  const [de] = sampleBooks('de');
  assert.equal(de.profile.quote, 'de_low');
  assert.equal(de.profile.lang, 'de');
});

test('English curly quotes are detected', () => {
  const [en] = sampleBooks('en');
  assert.equal(en.profile.quote, 'en_curly');
});

test('speech, cue and intonation in German', () => {
  const [de] = sampleBooks('de');
  const units = allUnits(de);
  const u = units.find((x) => x.text.startsWith('„Großmutter'));
  assert.equal(u.kind, 'speech');
  assert.equal(u.cue, 'rief der kleine Bär aufgeregt');
  assert.equal(u.term, '!');
  const tag = units.find((x) => x.text.startsWith('rief der kleine Bär'));
  assert.equal(tag.kind, 'narr');
  const q = units.find((x) => x.text.includes('Bist du dir ganz sicher'));
  assert.equal(q.term, '?');
  assert.equal(q.kind, 'speech');
});

test('no cue when a new sentence follows the speech', () => {
  const [de] = sampleBooks('de');
  const u = allUnits(de).find((x) => x.text.startsWith('„Einen Stern?“'));
  assert.equal(u.cue, '');
  assert.equal(u.term, '?');
});

test('voices alternate between speaking paragraphs', () => {
  const [de] = sampleBooks('de');
  const units = allUnits(de);
  const a = units.find((x) => x.text.startsWith('„Großmutter'));
  const b = units.find((x) => x.text.startsWith('„So, so“'));
  const c = units.find((x) => x.text.startsWith('„Ganz sicher!'));
  assert.notEqual(a.voice, b.voice);
  assert.equal(a.voice, c.voice);
  // two speeches in one paragraph keep the same voice
  const d = units.find((x) => x.text.includes('Bist du dir ganz sicher'));
  assert.equal(b.voice, d.voice);
});

test('song is detected as verse, one unit per line', () => {
  const [de] = sampleBooks('de');
  const verse = allUnits(de).filter((x) => x.kind === 'verse');
  assert.equal(verse.length, 4);
  assert.ok(verse[0].text.startsWith('Sternlein, Sternlein, komm heraus'));
});

test('scene breaks and heading', () => {
  const [de] = sampleBooks('de');
  const units = allUnits(de);
  assert.equal(units[0].kind, 'heading');
  assert.equal(units.filter((x) => x.kind === 'break').length, 2);
});

test('emphasis survives', () => {
  const [de] = sampleBooks('de');
  const u = allUnits(de).find((x) => x.text.includes('Wasser') && x.em && x.em.length);
  assert.ok(u);
  const [s, e] = u.em[0];
  assert.equal(u.text.slice(s, e), 'Wasser');
});

test('English: comma inside the quote makes a cue even before a name', () => {
  const book = bookFrom('“Come here,” Peter said. He waited.\n\n“Why?” asked Anna.\n\n“Run!” Peter was already gone.');
  const units = allUnits(book);
  assert.equal(units.find((x) => x.text.startsWith('“Come here')).cue, 'Peter said');
  assert.equal(units.find((x) => x.text.startsWith('“Why?')).cue, 'asked Anna');
  assert.equal(units.find((x) => x.text.startsWith('“Run!')).cue, '');
});

test('guillemets pointing inward (German) and outward (French)', () => {
  const de = bookFrom('»Komm mit«, sagte er.\n\n»Nein!«, rief sie.\n\n»Doch.«');
  assert.equal(de.profile.quote, 'de_guil');
  assert.equal(allUnits(de)[0].kind, 'speech');
  const fr = bookFrom('«Viens», dit-il.\n\n«Non!» cria-t-elle.\n\n«Si.»');
  assert.equal(fr.profile.quote, 'fr_guil');
  assert.equal(allUnits(fr)[0].cue, 'dit-il');
});

test('dash dialogue (Hungarian style)', () => {
  const hu = bookFrom('– Jó reggelt! – mondta a medve. – Hogy aludtál?\n\n– Jól – felelte a róka.\n\nA nap már magasan járt.');
  assert.equal(hu.profile.quote, 'dash');
  const units = allUnits(hu);
  assert.equal(units[0].kind, 'speech');
  assert.equal(units[0].cue, 'mondta a medve');
  assert.equal(units[0].term, '!');
  assert.equal(units.find((x) => x.text.includes('mondta a medve')).kind, 'narr');
  assert.equal(units.find((x) => x.text.includes('Hogy aludtál')).term, '?');
  assert.equal(units[units.length - 1].kind, 'narr');
});

test('straight quotes', () => {
  const b = bookFrom('"Hello," she said.\n\n"Who is there?" he asked.\n\nNobody answered.');
  assert.equal(b.profile.quote, 'straight');
  const units = allUnits(b);
  assert.equal(units[0].cue, 'she said');
  assert.equal(units.find((x) => x.text.includes('Who is there')).term, '?');
});

test('UK single quotes with apostrophes inside', () => {
  const b = bookFrom('‘I don’t know,’ said Tom. ‘It’s the dog’s bone.’\n\n‘Really?’ asked Ann.\n\n‘Yes.’');
  assert.equal(b.profile.quote, 'en_single');
  const { spans } = speechSpans('‘I don’t know,’ said Tom. ‘It’s the dog’s bone.’', 'en_single');
  assert.equal(spans.length, 2);
  assert.equal(allUnits(b)[0].cue, 'said Tom');
});

test('a missing closing mark does not swallow the next paragraph', () => {
  const b = bookFrom('„Das ist offen, sagte er.\n\nDann ging er nach Hause und schlief.\n\n„Gut“, sagte sie.');
  const units = allUnits(b);
  assert.equal(units.find((x) => x.text.startsWith('Dann ging')).kind, 'narr');
});

test('sentence splitting respects abbreviations, ordinals and tags', () => {
  const t = 'Dr. Braun kam am 3. Mai. Er lachte. „Halt!“, rief er laut. Dann ging er.';
  const s = splitSentences(t, 0, t.length).map(([a, z]) => t.slice(a, z).trim());
  assert.deepEqual(s, ['Dr. Braun kam am 3. Mai.', 'Er lachte.', '„Halt!“, rief er laut.', 'Dann ging er.']);
});

test('long clauses are split near the middle, before small words', () => {
  const t = 'Er kletterte auf die große Tanne und streckte die Tatze nach dem kleinen Stern aus';
  const parts = splitClauses(t, 0, t.length, 45).map(([a, z]) => t.slice(a, z).trim());
  assert.ok(parts.length >= 2);
  assert.ok(parts.every((p) => p.length <= 45), parts.join(' | '));
  assert.equal(parts.join(' '), t);
});

test('units cover the paragraph text without loss', () => {
  for (const book of sampleBooks('en')) {
    const ctx = buildContext(book, book.profile);
    book.blocks.forEach((block, b) => {
      if (block.t !== 'p') return;
      const text = block.runs.map((r) => r.s).join('');
      for (const max of [18, 40, 90]) {
        const joined = unitsForBlock(book, book.profile, ctx, b, max).map((u) => u.text).join(' ');
        assert.equal(joined.replace(/\s+/g, ' '), text.replace(/\s+/g, ' '));
      }
    });
  }
});

test('a unit can be split at a word boundary', () => {
  const u = { text: 'Jeden Abend zählte er die Sterne', s: 10, e: 42, cue: 'x', first: true, em: [[6, 11, 'i']] };
  const [l, r] = splitUnitAt(u, 2);
  assert.equal(l.text, 'Jeden Abend');
  assert.equal(r.text, 'zählte er die Sterne');
  assert.equal(r.s, 22);
  assert.equal(r.cue, '');
  assert.deepEqual(l.em, [[6, 11, 'i']]);
});

test('plain text: wrapped prose is joined, short lines become verse', () => {
  const txt = 'This is a paragraph that has been wrapped by hand at a fixed\nwidth, as old plain text files usually are, line after line.\n\nRoses are red,\nviolets are blue.\n\nThe end.';
  const blocks = textToBlocks(txt);
  assert.deepEqual(blocks.map((b) => b.t), ['p', 'v', 'p']);
  assert.equal(blocks[1].lines.length, 2);
});

console.log(`${passed} tests passed`);
