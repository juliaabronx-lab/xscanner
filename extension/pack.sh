#!/bin/sh
# Builds the file to upload to the Chrome Web Store.
set -e
out=$(realpath -m "${1:-larping.zip}"); cd "$(dirname "$0")"; rm -f "$out"
zip -qr "$out" manifest.json background.js bridge.js panel.js portfolio.html portfolio.css portfolio.js tracker.js callouts.html callouts.css callouts.js lib art icons fonts vendor
