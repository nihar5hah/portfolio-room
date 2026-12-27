"""Regenerate the résumé's page on the site after replacing static/resume.pdf.

Run: python3 scripts/render-resume.py (requires Poppler).
The page is the PDF's own, drawn as an SVG, so it looks exactly like it; over
it lies its text, unseen, to select, to follow links and to be read aloud. No
PDF plugin or library is needed.
"""

from hashlib import sha256
from html import unescape
from pathlib import Path
import re
import subprocess

root = Path(__file__).resolve().parents[1]
pdf = root / "static/resume.pdf"
run = lambda *command: subprocess.run(command, check=True, capture_output=True, text=True).stdout

subprocess.run(["pdftocairo", "-svg", str(pdf), str(root / "static/resume-page.svg")], check=True)
source = run("pdftohtml", "-xml", "-i", "-stdout", str(pdf))
# ponytail: one page. More would need a sheet each.
[(height, width)] = re.findall(r'<page [^>]*height="(\d+)" width="(\d+)"', source)
height, width = int(height), int(width)
sizes = {font: int(size) for font, size in re.findall(r'<fontspec id="(\d+)" size="(\d+)"', source)}
largest = max(sizes.values())
blocks = []
lines = re.findall(r'<text top="(-?\d+)" left="(-?\d+)" width="(\d+)" height="(\d+)" font="(\d+)">(.*?)</text>', source, re.S)
for top, left, wide, high, font, content in lines:
    # Bold and italics are in the picture.
    content = re.sub(r"</?[bi]>", "", content).strip()
    if not content:
        continue
    # The name, then the sections, set in capitals of their own.
    tag = "h1" if sizes[font] == largest else "h2" if content in ("Summary", "Education", "Experience", "Projects", "Technical Skills") else "p"
    content = content.replace("<a href=", '<a target="_blank" rel="noopener noreferrer" href=')
    place = f"left:{int(left) / width:.3%};top:{int(top) / height:.3%};width:{int(wide) / width:.3%};height:{int(high) / height:.3%};font-size:{sizes[font] / width * 100:.2f}cqw"
    blocks.append(f'<{tag} style="{place}">{content}</{tag}>')
body = "\n".join(blocks)
assert body.count("<h1") == 1 and body.count("<h2") == 5
# Check every word against the PDF, not a hand-maintained copy of its content.
words = lambda text: sorted(re.sub(r"([|:])", r" \1 ", text).split())
assert words(unescape(re.sub(r"<[^>]+>", " ", body))) == words(run("pdftotext", "-raw", str(pdf), "-"))
preview = f"""<!doctype html>
<html lang="en">
<head>
<!-- Source PDF SHA-256: {sha256(pdf.read_bytes()).hexdigest()} -->
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nihar Shah — Résumé</title>
<style>
html {{ color-scheme: light; background: #e8e8ed; }}
body {{ margin: 0; padding: 24px; }}
main {{ position: relative; container-type: inline-size; max-width: 900px; margin: auto; aspect-ratio: {width} / {height}; background: white; box-shadow: 0 2px 10px #00000018; }}
img {{ display: block; width: 100%; height: 100%; }}
h1, h2, p {{ position: absolute; margin: 0; color: transparent; font-family: 'Latin Modern Roman', Georgia, serif; font-weight: 400; line-height: 1; white-space: nowrap; }}
a {{ color: transparent; text-decoration: none; }}
a:focus-visible {{ outline: 2px solid #007aff; outline-offset: 2px; }}
::selection {{ background: #007aff44; }}
@media (max-width: 700px) {{ body {{ padding: 0; }} }}
</style>
</head>
<body><main aria-label="Résumé">
<img src="/resume-page.svg" alt="">
{body}
</main></body>
</html>
"""
(root / "static/resume-preview.html").write_text(preview)
print(len(blocks), "lines;", (root / "static/resume-page.svg").stat().st_size // 1024, "KB")
