#!/bin/bash
# Vesper-OS installer. Every part is optional; run ./install.sh --help for options.
# Unsure about a checkbox? Choose "Explain an option" in the installer, or paste options.yaml into an AI assistant.
set -e
cd "$(dirname "$(readlink -f "$0")")"
if [ "$(id -u)" = 0 ]; then echo "Run this as your normal user, not with sudo (it asks for your password only when it needs it)."; exit 1; fi
command -v gnome-shell >/dev/null || { echo "Vesper needs the GNOME desktop (Ubuntu 26.04 is what it is made on)."; exit 1; }
GV=$(gnome-shell --version 2>/dev/null | awk '{print $NF}' | cut -d. -f1)
case "$*" in *--list*|*--explain*|*--help*|*-h*) ;; *)
  if [ -z "$GV" ] || [ "$GV" -lt 50 ] 2>/dev/null; then
    echo "Vesper needs GNOME 50 or newer; this PC has GNOME ${GV:-unknown}. Ubuntu 26.04 and Fedora 44 have GNOME 50."
    echo "Nothing was changed."; exit 1
  fi;;
esac
need=""; python3 -c "import yaml" 2>/dev/null || need="$need python3-yaml"; command -v whiptail >/dev/null || need="$need whiptail"
if [ -n "$need" ]; then
  echo "The installer needs:$need"
  if command -v apt-get >/dev/null; then sudo apt-get install -y $need
  else
    echo "This PC has no apt (it is not Ubuntu/Debian). Install them yourself, then run ./install.sh again:"
    echo "  Fedora: sudo dnf install python3-pyyaml newt"
    echo "Nothing was changed."; exit 1
  fi
fi
exec python3 tools/installer.py "$@"
