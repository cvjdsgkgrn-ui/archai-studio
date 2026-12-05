# LoRA 数据集准备（dataset-prep）

从原始截图到 kohya 可读目录的固定流程。只调用仓库现有的 `scripts/lora/manifest.mjs` 和 `scripts/lora/caption.mjs`，不改代码。所有命令都在仓库根目录执行。

本节以 `archai_studio_ui_v1` 为例，固定值如下；换数据集时只改变量，不改命令结构。

| 变量      | v1 值                                                       |
| --------- | ----------------------------------------------------------- |
| `SRC`     | `docs/screenshots`                                          |
| `OUT`     | `outbox/lora/archai_studio_ui_v1`                           |
| `CONCEPT` | `archai_studio_ui`（必须与 caption 触发词一致）             |
| `N`       | `15`（每张图的重复次数）                                    |
| `DST`     | `outbox/lora/archai_studio_ui_v1/image/15_archai_studio_ui` |
| `MIN`     | `512`（短边像素下限）                                       |

## 1. 导出清单

`manifest.mjs` 只读文件元信息，按文件名升序列出 `png/jpg/webp`，输出 `file`、`bytes`、`ext` 三个字段。后续筛图以这份清单为唯一输入，避免 shell glob 顺序不一致。

```bash
cd /Users/sisia-mac/数据/_agent_ops/wt/archai
OUT=outbox/lora/archai_studio_ui_v1
node scripts/lora/manifest.mjs docs/screenshots --out "$OUT/manifest.json"
```

v1 的真实输出：

```text
完成: 16 张图片 -> outbox/lora/archai_studio_ui_v1/manifest.json
```

16 张里包含 11 张唯一界面和 5 张 110% 缩放重复图；重复图在第 2 步剔除。

## 2. 筛掉不合格图片并落到目标目录

两条规则，按 manifest 顺序逐张处理：

1. 文件名主干以 `-110` 结尾的缩放重复图直接剔除，避免同一构图被重复计步、拉高过拟合。
2. 用 `sips` 读取像素尺寸，短边小于 `MIN`（512px）的剔除。

macOS 自带 `sips`；Linux 上把 `sips -g pixelWidth -g pixelHeight` 换成 `identify -format '%w %h'` 即可，其余不变。

```bash
cd /Users/sisia-mac/数据/_agent_ops/wt/archai
SRC=docs/screenshots
OUT=outbox/lora/archai_studio_ui_v1
N=15
CONCEPT=archai_studio_ui
DST=$OUT/image/${N}_${CONCEPT}
MIN=512

rm -rf "$DST"
mkdir -p "$DST"

node - "$OUT/manifest.json" "$SRC" "$DST" "$MIN" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const [manifestPath, srcDir, dstDir, minArg] = process.argv.slice(2);
const MIN = Number(minArg);
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

let kept = 0;
const tooSmall = [];
const duplicates = [];

for (const item of manifest) {
  if (/-110\.(png|jpe?g|webp)$/i.test(item.file)) {
    duplicates.push(item.file);
    continue;
  }

  const abs = path.join(srcDir, item.file);
  const probe = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', abs], {
    encoding: 'utf8',
  });
  const width = Number(probe.match(/pixelWidth:\s*(\d+)/)?.[1]);
  const height = Number(probe.match(/pixelHeight:\s*(\d+)/)?.[1]);
  if (!width || !height) throw new Error(`读不到尺寸: ${item.file}`);

  if (Math.min(width, height) < MIN) {
    tooSmall.push(`${item.file} ${width}x${height}`);
    continue;
  }

  fs.copyFileSync(abs, path.join(dstDir, item.file));
  kept += 1;
}

console.log(`保留 ${kept} 张 -> ${dstDir}`);
console.log(`短边 < ${MIN}px 剔除 ${tooSmall.length} 张${tooSmall.length ? ': ' + tooSmall.join(', ') : ''}`);
console.log(`110% 重复剔除 ${duplicates.length} 张${duplicates.length ? ': ' + duplicates.join(', ') : ''}`);
if (kept === 0) process.exit(1);
NODE
```

v1 的真实输出：

```text
保留 11 张 -> outbox/lora/archai_studio_ui_v1/image/15_archai_studio_ui
短边 < 512px 剔除 0 张
110% 重复剔除 5 张: 00-cover-110.png, 08-home-110.png, 09-project-110.png, 10-zoning-110.png, 11-massing-110.png
```

现有 11 张都大于 512px，所以尺寸这一条没有实际剔除；换新截图后它会自动生效，不需要人工再筛。文件名保留原样即可，但 `cover`、`projects`、`zoning`、`massing`、`agent`、`style` 这些关键词不能丢，`caption.mjs` 靠文件名选模板。

本步骤会 `rm -rf` 并重建 `$DST`；若同时照 runbook §1.2 手工拷图，以本节为准，runbook 的 `cp` 可跳过。

## 3. 生成 caption

`caption.mjs` 为每张图生成同名 `.txt`，内容以触发词 `archai_studio_ui` 开头，按文件名关键词选模板。输出目录直接给图片目录，保证图片和 caption 同名同目录，kohya 才能按 `caption_extension .txt` 配对。

```bash
cd /Users/sisia-mac/数据/_agent_ops/wt/archai
N=15
CONCEPT=archai_studio_ui
IMG=outbox/lora/archai_studio_ui_v1/image/${N}_${CONCEPT}
node scripts/lora/caption.mjs "$IMG" --out "$IMG"
```

v1 的真实输出末尾：

```text
完成: 11 张图片 -> outbox/lora/archai_studio_ui_v1/image/15_archai_studio_ui (cover:1, project:1, generic:5, zoning:1, massing:1, agent:1, style:1)
```

这只是模板初稿。开训前还要按 [caption-spec.md](caption-spec.md) 把不足 30 词的条目补到 30–60 词，复核命令在 [runbook.md](runbook.md) §1.4。

## 4. 目标目录命名 `N_repeats_concept`

kohya 把图像目录名的第一个下划线前整数当作每张图的重复次数，其余部分当作 concept。格式固定为：

```text
<N>_<concept>
```

- `N` 必须是正整数，表示每张图重复几次；v1 用 `15`。
- `concept` 用小写字母、数字、下划线，且必须与 caption 触发词一致；v1 用 `archai_studio_ui`。
- 目录下所有图片共用这个 `N`。v1 共 11 张，每 epoch 采样 11 × 15 = 165 次；跑 10 epoch 就是 1650 次图像前向。

命名自检：

```bash
cd /Users/sisia-mac/数据/_agent_ops/wt/archai
OUT=outbox/lora/archai_studio_ui_v1
DST=$OUT/image/15_archai_studio_ui
BASE=$(basename "$DST")

echo "$BASE" | grep -Eq '^[0-9]+_[a-z0-9_]+$' || { echo "FAIL: $BASE 不符合 N_repeats_concept"; exit 1; }

N=${BASE%%_*}
CONCEPT=${BASE#*_}
echo "N=$N concept=$CONCEPT"
```

v1 的真实输出：

```text
N=15 concept=archai_studio_ui
```

确实要改重复次数时，改目录前缀并同步本文命令里的 `N`；不要只改 caption 或只改目录：

```bash
# 例：从 15 次改成 8 次；仅在确认要改 N 时执行
OUT=outbox/lora/archai_studio_ui_v1
mv "$OUT/image/15_archai_studio_ui" "$OUT/image/8_archai_studio_ui"
```

## 5. 自检目录树与同名 txt

四项硬检查：目录层级、图片与 txt 数量、每张图有同名非空 txt、所有 txt 以触发词开头。任何一项失败都会以非零退出码结束。

```bash
cd /Users/sisia-mac/数据/_agent_ops/wt/archai
OUT=outbox/lora/archai_studio_ui_v1
N=15
CONCEPT=archai_studio_ui
IMG=$OUT/image/${N}_${CONCEPT}
EXPECT=11

echo "--- 目录树 ---"
find "$OUT" -maxdepth 3 -type d | sort

echo "--- 数量与配对 ---"
DIRS=$(find "$OUT" -maxdepth 3 -type d | wc -l | tr -d ' ')
IMGS=$(find "$IMG" -maxdepth 1 -type f \( -name '*.png' -o -name '*.jpg' -o -name '*.jpeg' -o -name '*.webp' \) | wc -l | tr -d ' ')
TXTS=$(find "$IMG" -maxdepth 1 -type f -name '*.txt' | wc -l | tr -d ' ')
echo "dirs=$DIRS images=$IMGS txt=$TXTS"
[ "$DIRS" -eq 3 ] || { echo "FAIL: 目录层级不是 $OUT/image/N_concept 三层"; exit 1; }
[ "$IMGS" -eq "$EXPECT" ] && [ "$TXTS" -eq "$EXPECT" ] || { echo "FAIL: 期望各 $EXPECT"; exit 1; }

for f in "$IMG"/*.png "$IMG"/*.jpg "$IMG"/*.jpeg "$IMG"/*.webp; do
  [ -e "$f" ] || continue
  [ -s "${f%.*}.txt" ] || { echo "FAIL: 缺 ${f%.*}.txt"; exit 1; }
done

BAD=$(grep -L '^archai_studio_ui, ' "$IMG"/*.txt || true)
[ -z "$BAD" ] || { echo "FAIL: 触发词不对 $BAD"; exit 1; }

echo "same-name-txt: OK; trigger: OK"
```

v1 的真实输出：

```text
--- 目录树 ---
outbox/lora/archai_studio_ui_v1
outbox/lora/archai_studio_ui_v1/image
outbox/lora/archai_studio_ui_v1/image/15_archai_studio_ui
--- 数量与配对 ---
dirs=3 images=11 txt=11
same-name-txt: OK; trigger: OK
```

五步全过之后，数据集就可以按 [runbook.md](runbook.md) §1.5 打包上传。打包前若要再核词数和触发词，继续用 runbook §1.4 的命令。
