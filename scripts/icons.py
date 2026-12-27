"""SVG'yi yerel Chromium ile doğrudan üç PNG boyutunda çiz."""
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
(root / 'icons').mkdir(exist_ok=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page(device_scale_factor=1)
    page.set_content('<style>body{margin:0}svg{display:block}</style>' + (root / 'icon.svg').read_text(encoding='utf-8'))
    for size in (180, 192, 512):
        page.set_viewport_size({'width': size, 'height': size})
        page.evaluate("""size => {
          const svg = document.querySelector('svg');
          svg.setAttribute('width', size);
          svg.setAttribute('height', size);
        }""", size)
        page.screenshot(path=root / 'icons' / f'icon-{size}.png')
    browser.close()
