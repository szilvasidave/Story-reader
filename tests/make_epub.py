"""Builds small test EPUBs with deliberately awkward formatting.
Usage: python3 tests/make_epub.py OUTPUT_DIR"""
import sys, zipfile, os

CONTAINER = '''<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>'''

OPF = '''<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">test-1</dc:identifier>
    <dc:title>Die Maus und das Meer</dc:title>
    <dc:creator>Test Autorin</dc:creator>
    <dc:language>de-DE</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="styles/book.css" media-type="text/css"/>
    <item id="c1" href="text/kapitel%201.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/kapitel2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine><itemref idref="nav"/><itemref idref="c1"/><itemref idref="c2"/></spine>
</package>'''

CSS = '''
/* italics only through classes, as many publishers do */
span.kursiv, .gedanke { font-style: italic; }
p.gedanke span.gerade { font-style: normal }
.fett { font-weight: 700 }
div.lied p { margin: 0; text-indent: 0 }
'''

NAV = '''<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Inhalt</title></head>
<body><nav epub:type="toc"><ol><li><a href="text/kapitel%201.xhtml">Eins</a></li></ol></nav></body></html>'''

C1 = '''<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="de">
<head><title>Kapitel 1</title><link rel="stylesheet" href="../styles/book.css"/></head>
<body>
<h1>Erstes Kapitel<br/>Am Strand</h1>
<p>Die kleine Maus Mathilda stand am Strand und schaute aufs Meer.<sup><a href="#fn1">1</a></sup> Sie hatte noch nie so viel Wasser gesehen.</p>
<p>»Ist das alles <span class="kursiv">Wasser</span>?«, fragte sie die Möwe.</p>
<p>»Alles&#160;Wasser«, krächzte die Möwe. »Und es schmeckt nach Salz!«</p>
<p class="gedanke">Wenn ich nur schwimmen könnte, dachte Mathilda, dann würde ich bis ans Ende schwimmen.</p>
<div class="szenenwechsel sep"></div>
<hr/>
<p>Am Abend sang die Möwe ihr ein Lied:</p>
<div class="lied">
<p>Das Meer ist weit, das Meer ist tief,</p>
<p>die Maus, die schlief, die Maus, die schlief.</p>
<p>Die Wellen singen leis im Wind,</p>
<p>schlaf ein, schlaf ein, mein Mäusekind.</p>
</div>
<p>Und Mathilda schlief ein, eine Donaudampfschifffahrtsgesellschaftskapitänsmütze auf dem Kopf.</p>
<aside epub:type="footnote" id="fn1"><p>1 Eine Fußnote, die nicht vorgelesen wird.</p></aside>
</body></html>'''

C2 = '''<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" lang="de">
<head><title>Kapitel 2</title><style>.it{font-style:italic}</style></head>
<body>
<h2>Zweites Kapitel</h2>
<p>Am Morgen war das Meer verschwunden. <i>Ebbe</i> nannten das die Krebse.</p>
<p>»Wo ist es hin?«, rief Mathilda. »Hat es jemand <b>gestohlen</b>?«</p>
<p>Der alte Krebs lachte, dass sein Panzer klapperte, und er erklärte ihr lang und breit und ohne ein einziges Komma dass das Meer zweimal am Tag fortgeht und zweimal am Tag wiederkommt weil der Mond es zieht.</p>
<p>Kleine Maus am großen Meer,<br/>komm doch morgen wieder her.</p>
<p>* * *</p>
<p>»Bis morgen!«, sagte Mathilda.</p>
</body></html>'''

def build(path, extra=None):
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('mimetype', 'application/epub+zip', compress_type=zipfile.ZIP_STORED)
        z.writestr('META-INF/container.xml', CONTAINER, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/content.opf', OPF, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/styles/book.css', CSS, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/nav.xhtml', NAV, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/text/kapitel 1.xhtml', C1, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/text/kapitel2.xhtml', C2, compress_type=zipfile.ZIP_DEFLATED)
        for name, data in (extra or {}).items():
            z.writestr(name, data, compress_type=zipfile.ZIP_DEFLATED)

if __name__ == '__main__':
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    build(os.path.join(out, 'maus.epub'))
    build(os.path.join(out, 'protected.epub'), {'META-INF/rights.xml': '<rights/>'})
    with open(os.path.join(out, 'plain.txt'), 'w', encoding='utf-8') as f:
        f.write('The Fox\n\n"Who goes there?" asked the fox.\n\n"Only me," said the hen. "Go back to sleep."\n\nThe fox did not sleep.\n')
    print('ok')
