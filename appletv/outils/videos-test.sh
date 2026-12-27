#!/bin/bash
# Crée une petite vidéothèque d'essai avec ffmpeg : videos-test.sh dossier
set -euo pipefail
F="$1/Disque/Films"; S="$1/Disque/Séries/La Vigie/Saison 1"; mkdir -p "$F" "$S"
printf '1\n00:00:01,000 --> 00:01:50,000\nSous-titre français de test\n' > "$1/fr.srt"
v(){ ffmpeg -loglevel error -y -f lavfi -i "testsrc2=s=$1:r=24:d=120" -f lavfi -i "sine=440:d=120" -f lavfi -i "sine=880:d=120" "${@:2}"; }
v 1280x720 -i "$1/fr.srt" -map 0 -map 1 -map 2 -map 3 -c:v libx264 -preset ultrafast -c:a aac -c:s srt -metadata:s:a:0 language=eng -metadata:s:a:1 language=fre -metadata:s:s:0 language=fre "$F/La Traversée (2024).mkv" &
v 1280x720 -map 0 -map 1 -c:v libx264 -preset ultrafast -c:a dca -strict -2 -ac 2 "$F/Essai DTS (2021).mkv" &
v 1920x1080 -map 0 -map 1 -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -x265-params log-level=error -c:a ac3 "$F/Essai HEVC (2022).mkv" &
v 640x360 -map 0 -map 1 -c:v mpeg4 -c:a libmp3lame "$F/Essai AVI (1999).avi" &
wait
cp "$1/fr.srt" "$F/Essai DTS (2021).fr.srt"; rm "$1/fr.srt"
for i in 1 2 3; do cp "$F/Essai AVI (1999).avi" "$S/La Vigie S01E0$i.avi"; done
