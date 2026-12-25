#!/bin/bash
# Double-cliquez pour lancer le serveur. Laissez cette fenêtre ouverte pendant la lecture.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Node.js est requis : https://nodejs.org"; read -r; exit 1; }
(sleep 2; open http://localhost:8765/) &
exec caffeinate -i node server/index.js
