#!/bin/bash
# 从 1024 母版生成 macOS .icns 与 Windows .ico。macOS 用 iconutil，Windows 用 Pillow。
set -euo pipefail
SRC=${1:-desktop/build/icon-1024.png}
OUT=desktop/build
PY=/Users/sisia-mac/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/bin/python3

rm -rf "$OUT/icon.iconset" && mkdir -p "$OUT/icon.iconset"
for s in 16 32 64 128 256 512 1024; do
  sips -z $s $s "$SRC" --out "$OUT/icon.iconset/icon_${s}x${s}.png" >/dev/null
  if [ $s -le 512 ]; then
    d=$((s*2))
    sips -z $d $d "$SRC" --out "$OUT/icon.iconset/icon_${s}x${s}@2x.png" >/dev/null
  fi
done
iconutil -c icns "$OUT/icon.iconset" -o "$OUT/icon.icns"
"$PY" - "$SRC" "$OUT/icon.ico" <<'EOF'
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGBA")
im.save(dst, sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
print("ico ok")
EOF
ls -la "$OUT/icon.icns" "$OUT/icon.ico"