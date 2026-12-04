"""End-to-end check in a real browser at phone size.
Usage: python3 tests/browser_test.py APP_DIR FIXTURE_DIR SCREENSHOT_DIR"""
import sys, os, threading, http.server, functools, json
from playwright.sync_api import sync_playwright

app_dir, fix_dir, shot_dir = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(shot_dir, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
Quiet.extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.webmanifest': 'application/manifest+json'}
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=app_dir))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{server.server_port}/index.html'

failures = []
def check(cond, msg):
    print(('ok   ' if cond else 'FAIL ') + msg)
    if not cond: failures.append(msg)

WALK = '''async (limit) => {
  const stage = document.querySelector('.stage');
  const inner = document.querySelector('.stage-inner');
  const out = { screens: 0, overflow: 0, text: [], maxUnits: 0, widthOverflow: 0 };
  for (let i = 0; i < limit; i++) {
    if (document.querySelector('#reader').classList.contains('ended')) break;
    out.screens++;
    if (inner.scrollHeight > stage.clientHeight + 1) out.overflow++;
    if (inner.scrollWidth > stage.clientWidth + 1) out.widthOverflow++;
    const units = [...inner.querySelectorAll('.u')];
    out.maxUnits = Math.max(out.maxUnits, units.length);
    for (const u of units) {
      if (!u.querySelector('.ln')) continue; // a "who speaks" line on its own screen is not book text
      const ln = u.querySelector('.ln').cloneNode(true);
      ln.querySelectorAll('.para,.note,.term').forEach((n) => n.remove());
      // a word cut across two screens is joined again without a space
      if (!u.classList.contains('k-break')) out.text.push(ln.textContent + (u.classList.contains('cont') ? '\u0001' : ''));
    }
    stage.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: stage.getBoundingClientRect().right - 20, clientY: 300 }));
    await new Promise((r) => setTimeout(r, 0));
  }
  out.ended = document.querySelector('#reader').classList.contains('ended');
  return out;
}'''

BOOK_TEXT = '''async (id) => {
  const { getBook } = await import('./js/store.js');
  const b = await getBook(id);
  const parts = [];
  for (const bl of b.blocks) {
    if (bl.runs) parts.push(bl.runs.map((r) => r.s).join(''));
    if (bl.lines) for (const l of bl.lines) parts.push(l.map((r) => r.s).join(''));
  }
  return { text: parts.join(' '), profile: b.profile, types: b.blocks.map((x) => x.t), title: b.title, author: b.author, blocks: b.blocks };
}'''

norm = lambda s: ' '.join(s.replace('\u0001 ', '').split())

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True, locale='en-US')
    page = ctx.new_page()
    errors = []
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URL)
    page.wait_for_selector('.book')
    page.screenshot(path=f'{shot_dir}/01-library.png')
    check(page.locator('.book').count() == 2, 'library shows the two sample stories')

    # --- German sample at three sizes: nothing overflows, nothing is lost
    for size in (44, 76, 120):
        page.evaluate("(s) => { localStorage.setItem('story-reader-settings', JSON.stringify({ size: s })); for (const k of Object.keys(localStorage)) if (k.startsWith('sr-pos-')) localStorage.removeItem(k); }", size)
        page.reload()
        page.wait_for_selector('.book')
        page.locator('.book', has_text='Der kleine Bär').click()
        page.wait_for_selector('.stage-inner .u')
        page.wait_for_timeout(250)  # fonts
        if size == 76:
            for n in range(1, 9):
                page.screenshot(path=f'{shot_dir}/02-read-76px-{n}.png')
                page.locator('.stage').click(position={'x': 300, 'y': 300})
            page.evaluate("() => { for (const k of Object.keys(localStorage)) if (k.startsWith('sr-pos-')) localStorage.removeItem(k); }")
            page.reload(); page.wait_for_selector('.book')
            page.locator('.book', has_text='Der kleine Bär').click()
            page.wait_for_selector('.stage-inner .u'); page.wait_for_timeout(250)
        if size == 44:
            page.screenshot(path=f'{shot_dir}/03-read-44px.png')
        walk = page.evaluate(WALK, 3000)
        book = page.evaluate(BOOK_TEXT, 'sample-de')
        check(walk['ended'], f'{size}px: reached the end after {walk["screens"]} screens')
        check(walk['overflow'] == 0, f'{size}px: no screen overflows vertically ({walk["overflow"]})')
        check(walk['widthOverflow'] == 0, f'{size}px: no screen overflows sideways ({walk["widthOverflow"]})')
        check(norm(' '.join(walk['text'])) == norm(book['text']), f'{size}px: every word shown exactly once')
        page.locator('.stage').click(position={'x': 300, 'y': 300})  # end -> library
        page.wait_for_selector('#library:not([hidden])')

    # --- import an EPUB with awkward formatting
    page.evaluate("() => localStorage.setItem('story-reader-settings', JSON.stringify({ size: 60 }))")
    page.reload(); page.wait_for_selector('.book')
    page.set_input_files('#file', os.path.join(fix_dir, 'maus.epub'))
    page.wait_for_selector('.sheet:not([hidden]) .sample')
    page.screenshot(path=f'{shot_dir}/04-check-speech.png')
    check(page.locator('.sheet .sample .u.k-speech').count() >= 1, 'check dialog shows a speech sample with a bar')
    page.locator('.sheet .big.primary', has_text='Yes').click()
    page.wait_for_selector('.sheet:not([hidden]) .choices.col')
    page.screenshot(path=f'{shot_dir}/05-check-italic.png')
    page.locator('.sheet .big', has_text='Thoughts').click()
    page.wait_for_selector('.sheet:not([hidden]) .sample .k-verse')
    page.screenshot(path=f'{shot_dir}/06-check-verse.png')
    page.locator('.sheet .big.primary', has_text='Yes').click()
    page.wait_for_selector('#reader:not([hidden]) .stage-inner .u')
    page.wait_for_timeout(200)
    ids = page.evaluate("async () => { const { listBooks } = await import('./js/store.js'); return (await listBooks()).filter((b) => !b.sample).map((b) => b.id); }")
    book = page.evaluate(BOOK_TEXT, ids[0])
    check(book['title'] == 'Die Maus und das Meer' and book['author'] == 'Test Autorin', 'EPUB title and author read')
    check(book['profile']['quote'] == 'de_guil', 'inward guillemets recognised: ' + book['profile']['quote'])
    check(book['profile']['lang'] == 'de', 'language read from the book')
    check('Fußnote' not in book['text'] and 'gesehen.1' not in book['text'].replace(' ', ''), 'footnote and its marker left out')
    check('Inhalt' not in book['text'], 'navigation page left out')
    check(book['types'].count('v') == 2, f'song (one <p> per line) and <br> verse both found: {book["types"]}')
    check(book['types'].count('br') == 2, 'scene breaks found (hr, * * *), empty separators merged')
    check(book['types'].count('h') == 2, 'headings found')
    italics = [r['s'] for b in book['blocks'] if b.get('runs') for r in b['runs'] if r.get('i')]
    check('Wasser' in italics and 'Ebbe' in italics, f'italics from CSS class and <i> tag: {italics[:4]}')
    bolds = [r['s'] for b in book['blocks'] if b.get('runs') for r in b['runs'] if r.get('b')]
    check(bolds == ['gestohlen'], f'bold found: {bolds}')
    check('Alles Wasser' in book['text'], 'non-breaking space normalised')
    for n in range(1, 13):
        page.screenshot(path=f'{shot_dir}/07-epub-{n:02d}.png')
        page.locator('.stage').click(position={'x': 300, 'y': 300})
    # reopen at the saved place, then walk the whole book
    page.locator('#toLibrary').click()
    page.wait_for_selector('#library:not([hidden])')
    page.screenshot(path=f'{shot_dir}/08-library-progress.png')
    check('% read' in page.locator('.book', has_text='Maus').inner_text(), 'library shows reading progress')
    page.locator('.book', has_text='Maus').click()
    page.wait_for_selector('.stage-inner .u')
    before = page.locator('.stage-inner').inner_text()
    page.locator('.stage').click(position={'x': 30, 'y': 300})  # back zone, no history
    back = page.locator('.stage-inner').inner_text()
    check(back != before, 'going back works right after reopening')
    page.locator('.stage').click(position={'x': 300, 'y': 300})
    check(page.locator('.stage-inner').inner_text() == before, 'forward again lands on the same screen')
    page.keyboard.press('ArrowLeft'); page.keyboard.press('Space')
    check(page.locator('.stage-inner').inner_text() == before, 'keyboard / pedal keys work')
    page.evaluate("() => { for (const k of Object.keys(localStorage)) if (k.startsWith('sr-pos-')) localStorage.removeItem(k); }")
    page.locator('#toLibrary').click(); page.locator('.book', has_text='Maus').click()
    page.wait_for_selector('.stage-inner .u')
    walk = page.evaluate(WALK, 3000)
    check(walk['ended'] and walk['overflow'] == 0 and walk['widthOverflow'] == 0, f'EPUB at 60px: {walk["screens"]} screens, no overflow')
    check(norm(' '.join(walk['text'])) == norm(book['text']), 'EPUB: every word shown exactly once')
    page.locator('.stage').click(position={'x': 300, 'y': 300})
    page.wait_for_selector('#library:not([hidden])')

    # --- protected book and unsupported type are refused with a clear message
    page.set_input_files('#file', os.path.join(fix_dir, 'protected.epub'))
    page.wait_for_selector('#msg:not([hidden])')
    check('copy-protected' in page.locator('#msg').inner_text(), 'copy-protected EPUB refused with a message')
    page.screenshot(path=f'{shot_dir}/09-protected.png')
    page.set_input_files('#file', {'name': 'x.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 test'})
    page.wait_for_function("() => document.querySelector('#msg').textContent.includes('PDF')")
    check(True, 'PDF refused with a message')

    # --- plain text with straight quotes
    page.set_input_files('#file', os.path.join(fix_dir, 'plain.txt'))
    page.wait_for_selector('.sheet:not([hidden]) .sample')
    page.locator('.sheet .big.primary', has_text='Yes').click()
    page.wait_for_selector('#reader:not([hidden]) .stage-inner .u')
    check(page.locator('.percent').inner_text().strip().endswith('%'), 'text file opens in the reader')

    # --- settings sheet and landscape
    page.locator('#openSettings').click()
    page.wait_for_selector('.sheet:not([hidden]) .stepper')
    page.screenshot(path=f'{shot_dir}/10-settings.png', full_page=False)
    page.locator('.sheet .step', has_text='+').click()
    check(page.locator('.stepper-value').inner_text() == '64', 'size stepper changes the size')
    page.locator('.sheet .big.option', has_text='Black on white').click()
    page.evaluate("() => document.querySelector('.sheet').scrollTo(0, 99999)")
    page.screenshot(path=f'{shot_dir}/11-settings-legend-light.png')
    page.locator('.sheet-body > .big.primary').click()
    page.locator('#toLibrary').click()
    page.locator('.book', has_text='Der kleine Bär').click()
    page.wait_for_selector('.stage-inner .u')
    for _ in range(4): page.locator('.stage').click(position={'x': 300, 'y': 300})
    page.screenshot(path=f'{shot_dir}/12-light-theme.png')
    page.set_viewport_size({'width': 844, 'height': 390})
    page.wait_for_timeout(400)
    page.screenshot(path=f'{shot_dir}/13-landscape.png')
    ok = page.evaluate("() => document.querySelector('.stage-inner').scrollHeight <= document.querySelector('.stage').clientHeight + 1")
    check(ok, 'landscape: re-laid out without overflow')

    check(not errors, f'no console errors: {errors[:3]}')
    browser.close()

server.shutdown()
print('\n' + ('ALL OK' if not failures else f'{len(failures)} FAILED'))
sys.exit(1 if failures else 0)
