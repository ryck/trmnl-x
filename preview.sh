#!/usr/bin/env bash
# Render every playlist page and emulate the TRMNL X panel (1872x1404, 16 grays).
# Usage: ./preview.sh ["2026-12-16T08:30"]   (optional fake "now")
set -euo pipefail
cd "$(dirname "$0")"
node render.mjs "$@"
agent-browser set viewport 1872 1404 >/dev/null 2>&1 || true
for f in out/*.html; do
  p=$(basename "$f" .html)
  agent-browser open "file://$PWD/$f" >/dev/null
  agent-browser set viewport 1872 1404 >/dev/null
  agent-browser wait 1200 >/dev/null
  agent-browser screenshot "$PWD/out/$p.raw.png" >/dev/null
done
agent-browser close >/dev/null
uv run -q --with pillow python -I -c '
import sys, pathlib
from PIL import Image
for raw in sorted(pathlib.Path(sys.argv[1]).glob("*.raw.png")):
    im = Image.open(raw).convert("L").resize((1872, 1404))
    out = raw.with_name(raw.name.replace(".raw", ""))
    im.point(lambda v: round(v / 17) * 17).save(out)
    print(out)
' out
