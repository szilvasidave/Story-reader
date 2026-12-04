// Two short sample stories written for this app (free to use).
// They contain every kind of mark: speech, speaker tags, questions,
// exclamations, a song, emphasis and scene breaks.

import { textToBlocks } from './text2blocks.js';
import { detectProfile } from './profile.js';

const DE = `# Der kleine Bär und der verlorene Stern

Es war einmal ein kleiner Bär, der wohnte mit seiner Großmutter in einer Höhle am Rand des Waldes. Jeden Abend, bevor er einschlief, zählte er die Sterne über den Tannen.

Eines Abends fehlte einer.

„Großmutter, da fehlt ein Stern!“, rief der kleine Bär aufgeregt.

„So, so“, brummte die Großmutter und rührte weiter in ihrem Honigtopf. „Bist du dir ganz sicher?“

„Ganz sicher! Gestern waren es sieben über der großen Tanne, heute sind es nur sechs.“

Die Großmutter legte den Löffel weg. „Dann musst du ihn wohl suchen gehen“, sagte sie leise. „Aber zieh deine Mütze an, es ist kalt.“

* * *

Der kleine Bär stapfte durch den Schnee. Am Bach traf er den Fuchs.

„Wohin so spät?“, fragte der Fuchs und gähnte.

„Ich suche einen Stern. Hast du ihn gesehen?“

„Einen Stern?“ Der Fuchs lachte. „Sterne fallen nicht in den Wald, du Dummkopf. Sterne fallen ins *Wasser*.“

Da schaute der kleine Bär in den Bach. Und wirklich: Dort unten, zwischen den Steinen, glitzerte etwas.

Er holte tief Luft und sang das Lied, das ihm die Großmutter beigebracht hatte:

Sternlein, Sternlein, komm heraus,
ich trag dich sicher mit nach Haus.
Sternlein, Sternlein, hab keine Angst,
ich halt dich fest, solang du bangst.

Das Wasser wurde hell, immer heller. Dann hüpfte ein winziger Stern aus dem Bach, schüttelte sich wie ein nasser Hund und setzte sich auf die Mütze des kleinen Bären.

„Danke“, flüsterte der Stern. „Bringst du mich nach Hause?“

„Natürlich!“, sagte der kleine Bär. „Halt dich gut fest!“

* * *

Er kletterte auf die große Tanne, höher und höher, bis ganz in die Spitze. Dort streckte er die Tatze aus, so weit er konnte, und der Stern sprang zurück an den Himmel.

Als der kleine Bär wieder in der Höhle war, zählte er noch einmal. Eins, zwei, drei, vier, fünf, sechs – sieben.

„Gute Nacht, kleiner Stern“, murmelte er.

Und er hätte schwören können, dass der Stern ihm zuzwinkerte.
`;

const EN = `# The Little Bear and the Lost Star

Once upon a time there was a little bear who lived with his grandmother in a cave at the edge of the forest. Every evening, before he fell asleep, he counted the stars above the fir trees.

One evening, one of them was missing.

“Grandmother, a star is missing!” cried the little bear.

“Well, well,” growled his grandmother, and went on stirring her honey pot. “Are you quite sure?”

“Quite sure! Yesterday there were seven above the big fir tree, and today there are only six.”

Grandmother put down her spoon. “Then you had better go and look for it,” she said softly. “But put your hat on, it is cold.”

* * *

The little bear trudged through the snow. By the stream he met the fox.

“Where are you going so late?” asked the fox with a yawn.

“I am looking for a star. Have you seen it?”

“A star?” The fox laughed. “Stars do not fall into the forest, you silly thing. Stars fall into the *water*.”

So the little bear looked into the stream. And really: down there, between the stones, something was glittering.

He took a deep breath and sang the song his grandmother had taught him:

Little star, little star, come out to me,
I will carry you home, as safe as can be.
Little star, little star, do not be afraid,
I will hold you tight till the dark has strayed.

The water grew bright, brighter and brighter. Then a tiny star hopped out of the stream, shook itself like a wet dog and sat down on the little bear's hat.

“Thank you,” whispered the star. “Will you take me home?”

“Of course!” said the little bear. “Hold on tight!”

* * *

He climbed the big fir tree, higher and higher, right up to the very top. There he stretched out his paw as far as he could, and the star jumped back into the sky.

When the little bear was back in the cave, he counted once more. One, two, three, four, five, six – seven.

“Good night, little star,” he murmured.

And he could have sworn that the star winked at him.
`;

function make(id, text, lang) {
  const blocks = textToBlocks(text);
  const book = {
    id, lang, blocks, author: 'Story Reader', sample: true, added: 0, file: '',
    title: blocks[0].runs.map((r) => r.s).join(''),
    pos: { b: 0, o: 0 },
  };
  book.profile = detectProfile(book);
  book.profile.checked = true;
  return book;
}

export function sampleBooks(uiLang) {
  const de = make('sample-de', DE, 'de');
  const en = make('sample-en', EN, 'en');
  return uiLang === 'de' ? [de, en] : [en, de];
}
