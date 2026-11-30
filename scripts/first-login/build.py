"""Builds the client first login guide template from scripts/first-login/guide.html.

    python scripts/first-login/build.py

Prints guide.html twice with headless Microsoft Edge (Windows):
  - with a marker token in every data-slot, to measure where each value goes, and
  - with the slots hidden, which becomes public/first-login/first-login-guide.pdf.
The measurements are written to src/lib/first-login-layout.ts, which
src/lib/first-login-guide.ts uses to draw each account's workspace and temporary password.
Needs PyMuPDF (pip install pymupdf)."""
import json
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path

import pymupdf

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
TEMPLATE_OUT = ROOT / 'public' / 'first-login' / 'first-login-guide.pdf'
LAYOUT_OUT = ROOT / 'src' / 'lib' / 'first-login-layout.ts'
EDGE = r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
PX = 0.75  # the page is 1280 x 720 CSS px, printed as 960 x 540 pt
PAGE_HEIGHT = 540

html = (HERE / 'guide.html').read_text(encoding='utf8')
slot_re = re.compile(r'<(span|em) class="([^"]*)" data-slot="([^"]+)" data-max="(\d+)"[^>]*>\{\{SLOT\}\}</\1>')
slots = []


def to_token(m):
    token = f'QZ{len(slots):02d}X'
    slots.append({'token': token, 'classes': m.group(2).split(), 'kind': m.group(3), 'max': int(m.group(4))})
    return m.group(0).replace('{{SLOT}}', token)


probe_html = slot_re.sub(to_token, html)
assert '{{SLOT}}' not in probe_html, 'a data-slot is missing its data-max or class'
blank_html = probe_html.replace('<body>', '<body class="blank">', 1)


def print_pdf(source: str, name: str, workdir: Path) -> Path:
    page = HERE / f'.{name}.html'  # next to guide.html so its relative image and font paths resolve
    page.write_text(source, encoding='utf8')
    out = workdir / f'{name}.pdf'
    try:
        subprocess.run([EDGE, '--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--virtual-time-budget=8000',
                        f'--user-data-dir={workdir / "edge"}', f'--print-to-pdf={out}', page.as_uri()], check=False)
        for _ in range(60):  # Edge's launcher can return before the headless child writes the file
            if out.exists() and out.stat().st_size:
                time.sleep(1)
                break
            time.sleep(1)
    finally:
        page.unlink(missing_ok=True)
    if not out.exists():
        raise SystemExit(f'Edge did not print {name}.pdf')
    return out


def font_of(name: str) -> str:
    for key, weight in (('SemiBold', 'semibold'), ('Medium', 'medium'), ('Regular', 'regular')):
        if key in name:
            return weight
    raise SystemExit(f'unexpected font {name}')


with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    tmp = Path(tmp)
    probe = pymupdf.open(print_pdf(probe_html, 'probe', tmp))
    found = {}
    for page in probe:
        fills = [d for d in page.get_drawings() if d.get('fill') is not None]
        for block in page.get_text('dict')['blocks']:
            for line in block.get('lines', []):
                for span in line['spans']:
                    text = span['text'].strip()
                    if not re.fullmatch(r'QZ\d\dX', text):
                        continue
                    x0, y0, x1, y1 = span['bbox']
                    c = span['color']
                    entry = {
                        'page': page.number,
                        'x': round(span['origin'][0], 2),
                        'y': round(PAGE_HEIGHT - span['origin'][1], 2),
                        'size': round(span['size'], 2),
                        'font': font_of(span['font']),
                        'color': [round(((c >> 16) & 255) / 255, 4), round(((c >> 8) & 255) / 255, 4), round((c & 255) / 255, 4)],
                    }
                    found[text] = (entry, (x0, y0, x1, y1), fills)
    layout = []
    for s in slots:
        if s['token'] not in found:
            raise SystemExit(f'slot {s["kind"]} ({s["token"]}) not found in the printed page')
        entry, (x0, y0, x1, y1), fills = found[s['token']]
        entry = {'kind': s['kind'], **entry, 'maxWidth': round(s['max'] * PX, 2)}
        if 'chip' in s['classes'] or 'pill' in s['classes']:
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            boxes = [d for d in fills if d['rect'].contains(pymupdf.Point(cx, cy)) and d['rect'].width < 500]
            if not boxes:
                raise SystemExit(f'no background found for chip {s["kind"]} ({s["token"]})')
            box = min(boxes, key=lambda d: d['rect'].width * d['rect'].height)
            r = box['rect']
            fill = box['fill']
            entry['box'] = {
                'padLeft': round(entry['x'] - r.x0, 2),
                'padRight': round(r.x1 - x1, 2),
                'top': round(PAGE_HEIGHT - r.y0, 2),
                'height': round(r.height, 2),
                'radius': 6 if 'pill' in s['classes'] else 4.5,
                'color': [round(v, 4) for v in fill[:3]],
            }
        layout.append(entry)
    probe.close()

    blank = pymupdf.open(print_pdf(blank_html, 'blank', tmp))
    leftovers = [t for p in blank for t in re.findall(r'QZ\d\dX', p.get_text())]
    if leftovers:
        raise SystemExit(f'blank template still shows {leftovers}')
    blank.set_metadata({'title': 'First login guide', 'author': 'Taqtics', 'creator': 'Taqtics', 'producer': 'Taqtics'})
    blank.save(TEMPLATE_OUT, garbage=4, deflate=True, deflate_images=True)
    blank.close()

LAYOUT_OUT.write_text(
    '// Generated by scripts/first-login/build.py from scripts/first-login/guide.html. Do not edit by hand.\n'
    '// Where public/first-login/first-login-guide.pdf takes each account\'s values, in PDF points\n'
    '// (origin bottom-left; x, y = start of the text baseline). box = a chip drawn behind the text.\n\n'
    'export type GuideSlot = {\n'
    "  kind: 'url' | 'ws' | 'pw' | 'ws-url'\n"
    '  page: number\n  x: number\n  y: number\n  size: number\n'
    "  font: 'regular' | 'medium' | 'semibold'\n"
    '  color: [number, number, number]\n  maxWidth: number\n'
    '  box?: { padLeft: number; padRight: number; top: number; height: number; radius: number; color: [number, number, number] }\n'
    '}\n\n'
    'export const GUIDE_SLOTS: GuideSlot[] = [\n' + ''.join(f'  {json.dumps(e)},\n' for e in layout) + ']\n',
    encoding='utf8')
print(f'{len(layout)} slots -> {LAYOUT_OUT.relative_to(ROOT)}')
print(f'template -> {TEMPLATE_OUT.relative_to(ROOT)} ({TEMPLATE_OUT.stat().st_size // 1024} KB)')
