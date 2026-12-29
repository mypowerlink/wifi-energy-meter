#!/usr/bin/env python3
"""Bundle the provisioning pages into self-contained HTML files.

Usage: python3 build.py <output-dir>   (needs Node.js; esbuild is fetched by npx)
"""
import json
import pathlib
import re
import subprocess
import sys

SRC = pathlib.Path(__file__).resolve().parent
OUT = pathlib.Path(sys.argv[1]).resolve()

def mit_notice():
    """MIT requires the copyright and permission notice to travel with every copy."""
    parts = []
    for name in ("curves", "hashes", "ciphers"):
        lib = SRC / "vendor" / name
        version = json.loads((lib / "package.json").read_text(encoding="utf-8"))["version"]
        parts.append(f"@noble/{name} {version}\n\n{(lib / 'LICENSE').read_text(encoding='utf-8').strip()}")
    return "<!--\nThird-party software included in this page.\n\n" + "\n\n----\n\n".join(parts) + "\n-->"


def bundle(entry):
    return subprocess.run(
        ["npx", "--yes", "esbuild@0.25.11", str(SRC / entry), "--bundle", "--format=iife",
         "--minify", "--legal-comments=none", "--charset=utf8"],
        check=True, capture_output=True, text=True, cwd=SRC,
    ).stdout


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    style = (SRC / "style.css").read_text(encoding="utf-8")
    page = (SRC / "page.html").read_text(encoding="utf-8")
    for kind, other, sub, show_all, notice in (
        ("plain", "secured", "subPlain", "", ""),
        ("secured", "plain", "subSecured", "checked", mit_notice()),
    ):
        html = re.sub(rf"<!--{other}-->.*?<!--/{other}-->\n", "", page, flags=re.S)
        html = re.sub(rf"<!--/?{kind}-->\n", "", html)
        script = bundle(f"{kind}.js").replace("</script", "<\\/script")
        for marker, value in (("/*STYLE*/", style), ("/*SUB*/", sub), ("/*SHOWALL*/", show_all),
                              ("<!--NOTICE-->", notice), ("/*SCRIPT*/", script)):
            html = html.replace(marker, value)
        (OUT / f"ble-{kind}.html").write_text(html, encoding="utf-8")
    index = (SRC / "index.html").read_text(encoding="utf-8").replace("/*STYLE*/", style)
    (OUT / "index.html").write_text(index, encoding="utf-8")
    for f in sorted(OUT.glob("*.html")):
        print(f.name, f.stat().st_size)


if __name__ == "__main__":
    main()
