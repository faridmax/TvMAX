#!/bin/bash
# Usage : ./installer-tv.sh 192.168.1.50 [profil de certificat]   (sans adresse : empaquetage seul)
set -e
cd "$(dirname "$0")"
SDK="${TIZEN_STUDIO:-$HOME/tizen-studio}"; TIZEN="$SDK/tools/ide/bin/tizen"; SDB="$SDK/tools/sdb"
PROFIL="${2:-$(sed -n 's/.*<profiles[^>]*active="\([^"]*\)".*/\1/p' "$HOME/tizen-studio-data/profile/profiles.xml" | head -1)}"
rm -rf dist; mkdir -p dist
# La signature écrit des fichiers dans le dossier empaqueté : on travaille sur une copie.
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
cp -R tv "$TMP/app"
"$TIZEN" package -t wgt -s "$PROFIL" -o "$PWD/dist" -- "$TMP/app"
[ -f dist/TvMAX.wgt ] || { echo "Empaquetage échoué"; exit 1; }
[ -n "$1" ] || { echo "Paquet prêt : dist/TvMAX.wgt"; exit 0; }
"$SDB" connect "$1:26101"
"$TIZEN" install -n TvMAX.wgt -s "$1:26101" -- "$PWD/dist"
"$TIZEN" run -p SalonPlay1.Salon -s "$1:26101"
