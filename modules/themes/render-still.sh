#!/bin/sh
# Render a wallpaper shader to a still PNG (used for Remote Desktop and the lock screen). Needs the Vesper venv (installer option look.wallpaper-stills).
exec "${VESPER_VENV:-$HOME/.local/share/vesper/venv}/bin/python" "$(dirname "$(readlink -f "$0")")/render-still.py" "$@"
