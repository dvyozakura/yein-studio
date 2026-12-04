#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then echo "Node.js が見つかりません。https://nodejs.org から入れてください。"; read -r _; exit 1; fi
exec node hub/hub.mjs
