#!/bin/sh
# Puts a small copy of a picture into the notes of a GitHub run (macOS runners), in pieces: a note holds 4096 characters.
#   sh tools/ci-image.sh <picture.png>
[ -f "$1" ] || exit 0
name=$(basename "$1" .png); jpg=$(mktemp).jpg
sips -s format jpeg -s formatOptions 45 -Z 380 "$1" --out "$jpg" >/dev/null
n=0
base64 -i "$jpg" | tr -d '\n' | fold -w 4000 | { while read -r part || [ -n "$part" ]; do echo "::notice title=image-$name-$n::$part"; n=$((n + 1)); done; }
