#!/bin/bash
# 从 1024 母版生成 macOS .icns 与 Windows .ico。优先使用 macOS iconutil，失败时自动回退 Pillow。
set -euo pipefail
SRC=${1:-desktop/build/icon-1024.png}
OUT=desktop/build
PY=${PYTHON_BIN:-python3}
if ! command -v "$PY" >/dev/null 2>&1; then
  PY=/Users/sisia-mac/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/bin/python3
fi

rm -rf "$OUT/icon.iconset" && mkdir -p "$OUT/icon.iconset"
for s in 16 32 128 256 512; do
  sips -z $s $s "$SRC" --out "$OUT/icon.iconset/icon_${s}x${s}.png" >/dev/null
  d=$((s*2))
  sips -z $d $d "$SRC" --out "$OUT/icon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done

if ! iconutil -c icns "$OUT/icon.iconset" -o "$OUT/icon.icns" 2>/dev/null; then
  "$PY" - "$SRC" "$OUT/icon.icns" <<'EOF'
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
Image.open(src).convert("RGBA").save(dst, format="ICNS")
print("icns ok (pillow fallback)")
EOF
fi

"$PY" - "$SRC" "$OUT/icon.ico" <<'EOF'
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGBA")
im.save(dst, sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
print("ico ok")
EOF
ls -la "$OUT/icon.icns" "$OUT/icon.ico"
