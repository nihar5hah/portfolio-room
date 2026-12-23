#!/bin/sh
# The low tier's 512 px copies (sources.ts, `small`). Run again after changing
# one of these pictures. Needs cwebp.
cd "$(dirname "$0")/../static/room" || exit 1
for name in messi-10 argentina-messi-10 graduation-rug floor-walnut \
    materials/books-color materials/walnut-color materials/walnut-normal \
    materials/boards-normal materials/boards-rough; do
    # By height: none is wider than it is tall.
    cwebp -quiet -q 80 -m 6 -resize 0 512 "$name.webp" -o "$name-512.webp"
done
