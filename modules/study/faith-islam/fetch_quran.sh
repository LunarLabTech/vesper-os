#!/bin/sh
# Download the Quran text (Tanzil Uthmani) and the Saheeh International translation from tanzil.net
# into ~/Studio/Team/quran, for ayah.py. Source: Tanzil Project, https://tanzil.net (texts are used unchanged).
set -e
D="${1:-$HOME/Studio/Team/quran}"; mkdir -p "$D"; cp "$(dirname "$(readlink -f "$0")")/ayah.py" "$D/"
curl -4 -fsSL "https://tanzil.net/pub/download/index.php?quranType=uthmani&outType=txt-2&agree=true" -o "$D/quran-uthmani.txt"
curl -4 -fsSL "https://tanzil.net/trans/?transID=en.sahih&type=txt-2" -o "$D/en.sahih.txt"
python3 "$D/ayah.py" 1:1 >/dev/null && echo "Quran text ready in $D"
