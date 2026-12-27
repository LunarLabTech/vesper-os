#!/bin/bash
# Removes everything install.sh recorded in ~/.config/vesper/installed.json and restores your previous settings.
# Your notes in ~/Studio and your Steam games are never touched.   ./uninstall.sh --dry-run  shows what would happen.
cd "$(dirname "$(readlink -f "$0")")" && exec python3 tools/uninstaller.py "$@"
