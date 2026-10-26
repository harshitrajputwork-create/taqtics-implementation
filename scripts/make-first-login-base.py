"""Re-renders public/first-login/first-login-guide.pdf when the support team's guide changes.

Renders the first-login PowerPoint template with its client-specific text left blank, using the
support team's generator (first-login-generator/generator.py) and PowerPoint, on Windows:
    python scripts/make-first-login-base.py "<path to first-login-generator>" public/first-login/first-login-guide.pdf
src/lib/first-login-guide.ts then writes the workspace and temporary password onto it; re-measure
its positions if the slides' layout changes."""
import sys
import tempfile
import zipfile
from pathlib import Path

GEN = Path(sys.argv[1])
sys.path.insert(0, str(GEN))
import generator  # noqa: E402

BLANK = " " * 18  # keeps the workspace box at a fixed width (20 + 18 * 7.5 = 155 pt)
edits = {
    "ppt/slides/slide2.xml": {"falahaar": BLANK},
    "ppt/slides/slide3.xml": {
        "Use Impl3@123789 as your temporary password with your login": "",
        "ID, then tap Login.": "Then tap Login.",
        "Trial Password: Impl3@123789": "",
    },
}

out = Path(sys.argv[2]).resolve()
with tempfile.TemporaryDirectory() as tmp:
    pptx = Path(tmp) / "base.pptx"
    with zipfile.ZipFile(GEN / "assets/first_login_template.pptx") as src, zipfile.ZipFile(pptx, "w") as dst:
        for entry in src.infolist():
            data = src.read(entry.filename)
            if entry.filename in generator.SLIDE_FILES:
                data = generator.edit_slide(data, edits[entry.filename], BLANK)
            dst.writestr(entry, data)
    generator.export_pdf(pptx, out)
print(out, out.stat().st_size)
