#!/bin/bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Please install Node.js from https://nodejs.org first, then run this again."; read -r; exit 1; }
[ -d node_modules ] || npm install
node server.js --open
