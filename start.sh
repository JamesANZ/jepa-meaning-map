#!/bin/bash
# First run: sets up Python tools and converts the JEPAs (big downloads, takes a while).
# After that: just opens the page. Use a different Python with:  PYTHON=python3.12 bash start.sh
set -e
cd "$(dirname "$0")"
PYTHON="${PYTHON:-python3}"

need_text=""; need_pictures=""
[ -f docs/data.js ] && [ -f docs/model/manifest.json ] || need_text=1
[ -f docs/picture-data.js ] && [ -f docs/picture-model/manifest.json ] || need_pictures=1

if [ -n "$need_text$need_pictures" ]; then
  "$PYTHON" -c 'import sys; sys.exit(sys.version_info < (3, 10))' || {
    echo "This needs Python 3.10 or newer. You have $("$PYTHON" --version)."; exit 1; }
  [ -d .venv ] || "$PYTHON" -m venv .venv
  echo "Installing tools..."
  .venv/bin/python -m pip install -q -r requirements.txt
  if [ -n "$need_text" ]; then echo "Sentence JEPA"; .venv/bin/python export.py; fi
  if [ -n "$need_pictures" ]; then echo "Picture JEPA"; .venv/bin/python export_pictures.py; fi
fi

PORT="${PORT:-8000}"
echo "Open http://127.0.0.1:$PORT   (Ctrl+C to stop)"
if command -v open >/dev/null; then (sleep 1; open "http://127.0.0.1:$PORT") & fi
"$PYTHON" -m http.server "$PORT" --bind 127.0.0.1 -d docs >/dev/null 2>&1
