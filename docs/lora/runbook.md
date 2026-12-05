# ArchAI Studio LoRA 开训 Runbook（SDXL / RTX 4060 8GB）

一页式操作手册：从截图到可发布 LoRA 的全部固定路径、命令和验收线。参数来源是 [train-config.md](train-config.md)，caption 规则是 [caption-spec.md](caption-spec.md)；本手册只负责把它们串成可执行流程，不重复解释“为什么”。

## 0. 固定约定

| 项         | 固定值                                                  |
| ---------- | ------------------------------------------------------- |
| 本地仓库   | `/Users/sisia-mac/数据/_agent_ops/wt/archai`            |
| 本地暂存   | `outbox/lora/archai_studio_ui_v1`                       |
| 上传包     | `outbox/lora/archai_studio_ui_v1.tar.gz`                |
| GPU 主机   | `gpu4060`（`~/.ssh/config` 里的 Host 别名）             |
| 远端根     | `/data/lora/archai-studio`                              |
| 远端数据集 | `/data/lora/archai-studio/datasets/archai_studio_ui_v1` |
| 远端输出   | `/data/lora/archai-studio/output/archai_studio_ui_v1`   |
| 发布目录   | `/data/lora/archai-studio/releases`                     |
| 底模       | `/data/lora/models/sd_xl_base_1.0.safetensors`          |
| VAE        | `/data/lora/models/sdxl_vae.safetensors`                |
| kohya 目录 | `/data/lora/kohya_ss`，虚拟环境 `.venv`                 |
| run tag    | `archai_studio_ui_sdxl_v1`                              |
| 触发词     | `archai_studio_ui`                                      |
| 训练种子   | `20261205`                                              |

`gpu4060` 不是占位符：本机 `~/.ssh/config` 必须有这个 Host；没有就先补：

```sshconfig
Host gpu4060
  HostName gpu4060.local
  User lora
  IdentityFile ~/.ssh/id_ed25519
```

补完后先跑通 `ssh gpu4060 'hostname'`，再执行第 2 节。

## 1. 数据集准备

### 1.1 选图：11 张唯一界面

从 `docs/screenshots/` 取 11 张，丢掉 5 张 110% 缩放重复图（`00-cover-110.png`、`08-home-110.png`、`09-project-110.png`、`10-zoning-110.png`、`11-massing-110.png`）。重复图会让同一构图被重复计步，直接拉高过拟合。

| 源文件                                    | 数据集内文件名        | caption.mjs 模板 |
| ----------------------------------------- | --------------------- | ---------------- |
| `docs/screenshots/00-cover.png`           | `cover.png`           | cover            |
| `docs/screenshots/01-projects.png`        | `projects.png`        | project          |
| `docs/screenshots/02-brief.png`           | `brief.png`           | generic          |
| `docs/screenshots/03-zoning.png`          | `zoning.png`          | zoning           |
| `docs/screenshots/04-massing.png`         | `massing.png`         | massing          |
| `docs/screenshots/05-agent.png`           | `agent.png`           | agent            |
| `docs/screenshots/06-style.png`           | `style.png`           | style            |
| `docs/screenshots/07-chain.png`           | `chain.png`           | generic          |
| `docs/screenshots/12-concept-plan.png`    | `concept-plan.png`    | generic          |
| `docs/screenshots/13-concept-full.png`    | `concept-full.png`    | generic          |
| `docs/screenshots/14-concept-diagram.png` | `concept-diagram.png` | generic          |

目录名用 `15_archai_studio_ui`：11 张 × 重复 15 × 10 epoch = 1650 次图像前向；按 `gradient_accumulation_steps 4` 折算，kohya 的优化器步数是 42 × 10 = 420。1650 是 train-config 的 1500–2500 口径，日志里的 `total optimization steps` 会显示 420，两个数不是一回事。文件名必须保留 `cover`、`projects`、`zoning`、`massing`、`agent`、`style` 这些关键词，`caption.mjs` 靠文件名选模板；改成 `01.png` 会全部退化成 generic。

### 1.2 建目录并拷图

```bash
cd /Users/sisia-mac/数据/_agent_ops/wt/archai
rm -rf outbox/lora/archai_studio_ui_v1
mkdir -p outbox/lora/archai_studio_ui_v1/image/15_archai_studio_ui
DST=outbox/lora/archai_studio_ui_v1/image/15_archai_studio_ui

cp docs/screenshots/00-cover.png          "$DST/cover.png"
cp docs/screenshots/01-projects.png       "$DST/projects.png"
cp docs/screenshots/02-brief.png          "$DST/brief.png"
cp docs/screenshots/03-zoning.png         "$DST/zoning.png"
cp docs/screenshots/04-massing.png        "$DST/massing.png"
cp docs/screenshots/05-agent.png          "$DST/agent.png"
cp docs/screenshots/06-style.png          "$DST/style.png"
cp docs/screenshots/07-chain.png          "$DST/chain.png"
cp docs/screenshots/12-concept-plan.png   "$DST/concept-plan.png"
cp docs/screenshots/13-concept-full.png   "$DST/concept-full.png"
cp docs/screenshots/14-concept-diagram.png "$DST/concept-diagram.png"
```

### 1.3 生成 caption 初稿

```bash
cd /Users/sisia-mac/数据/_agent_ops/wt/archai
node scripts/lora/caption.mjs \
  outbox/lora/archai_studio_ui_v1/image/15_archai_studio_ui \
  --out outbox/lora/archai_studio_ui_v1/image/15_archai_studio_ui
```

产物：`outbox/lora/archai_studio_ui_v1/image/15_archai_studio_ui/*.txt`，11 个，和图片同名同目录。脚本只做模板初稿；其中 `projects`、`brief`、`agent`、`style`、`chain`、`concept-plan`、`concept-full`、`concept-diagram` 会低于 caption-spec 的 30 词下限，开训前必须按 [caption-spec.md](caption-spec.md) 的“界面类型 → 主视觉元素 → 布局特征 → 配色”顺序补到 30–60 词。不写项目名、人名、客户名、价格。

### 1.4 打包前硬检查

```bash
cd /Users/sisia-mac/数据/_agent_ops/wt/archai/outbox/lora/archai_studio_ui_v1/image/15_archai_studio_ui

test "$(ls -1 *.png | wc -l | tr -d ' ')" -eq 11
test "$(ls -1 *.txt | wc -l | tr -d ' ')" -eq 11

for f in *.png; do
  [ -s "${f%.png}.txt" ] || { echo "MISSING ${f%.png}.txt"; exit 1; }
done

for f in *.png; do
  w=$(sips -g pixelWidth "$f" | awk '/pixelWidth/{print $2}')
  h=$(sips -g pixelHeight "$f" | awk '/pixelHeight/{print $2}')
  [ "$w" -ge 1024 ] && [ "$h" -ge 1024 ] || { echo "SMALL $f ${w}x${h}"; exit 1; }
done

grep -L '^archai_studio_ui, ' *.txt
```

最后一条 `grep -L` 必须没有输出；有输出就是触发词写错。再核词数：

```bash
awk '{n=split($0,a," "); if(n<30||n>60) print FILENAME": "n" words"}' *.txt
```

按输出逐个补写后重跑，直到这条命令无输出。补写文件清单可以直接用：

```bash
${EDITOR:-vim} projects.txt brief.txt agent.txt style.txt chain.txt concept-plan.txt concept-full.txt concept-diagram.txt
```

### 1.5 打 tar 包

```bash
cd /Users/sisia-mac/数据/_agent_ops/wt/archai/outbox/lora
tar -czf archai_studio_ui_v1.tar.gz archai_studio_ui_v1
shasum -a 256 archai_studio_ui_v1.tar.gz
find archai_studio_ui_v1 -type f | sort
```

产物固定在 `outbox/lora/archai_studio_ui_v1.tar.gz`；包内顶层目录必须是 `archai_studio_ui_v1/`，远端解包时才能 `--strip-components=1`。

## 2. 上传到 GPU 机器

### 2.1 远端预检

```bash
ssh gpu4060 'nvidia-smi --query-gpu=name,memory.total --format=csv,noheader'
ssh gpu4060 'ls -lh /data/lora/models/sd_xl_base_1.0.safetensors /data/lora/models/sdxl_vae.safetensors'
ssh gpu4060 'test -f /data/lora/kohya_ss/sdxl_train_network.py && echo kohya-ok'
ssh gpu4060 'cd /data/lora/kohya_ss && .venv/bin/python -c "import tensorboard, bitsandbytes; print(\"deps-ok\")"'
ssh gpu4060 'df -h /data/lora | tail -n 1'
```

输出必须是 `kohya-ok` 和 `deps-ok`；磁盘剩余低于 10GB 先清 `output/` 里的失败 run。

### 2.2 上传、解包、核对

```bash
cd /Users/sisia-mac/数据/_agent_ops/wt/archai

rsync -avP outbox/lora/archai_studio_ui_v1.tar.gz \
  gpu4060:/data/lora/archai-studio/datasets/

ssh gpu4060 'cd /data/lora/archai-studio/datasets && \
  rm -rf archai_studio_ui_v1 && \
  mkdir -p archai_studio_ui_v1 && \
  tar -xzf archai_studio_ui_v1.tar.gz -C archai_studio_ui_v1 --strip-components=1'

ssh gpu4060 'cd /data/lora/archai-studio/datasets/archai_studio_ui_v1/image/15_archai_studio_ui && \
  echo "png=$(ls -1 *.png | wc -l) txt=$(ls -1 *.txt | wc -l)" && \
  du -sh /data/lora/archai-studio/datasets/archai_studio_ui_v1'
```

期望 `png=11 txt=11`，目录约 10–20MB（取决于截图体积）。

### 2.3 命名规则

| 对象                 | 命名                                       |
| -------------------- | ------------------------------------------ |
| 上传包               | `archai_studio_ui_v1.tar.gz`               |
| 远端数据集目录       | `archai_studio_ui_v1`                      |
| 图片/ caption 子目录 | `15_archai_studio_ui`                      |
| 训练输出前缀         | `archai_studio_ui_sdxl_v1`                 |
| 训练日志             | `logs/archai_studio_ui_v1/train.log`       |
| 失败归档             | `archai_studio_ui_v1.failed-YYYYMMDD-HHMM` |

数据集包名、远端目录名、输出前缀共用 `archai_studio_ui` + `_v1`，任何一处改版本时三处一起改。

## 3. 启动训练

### 3.1 写采样 prompt 文件

```bash
ssh gpu4060
mkdir -p /data/lora/archai-studio/config \
         /data/lora/archai-studio/logs/archai_studio_ui_v1 \
         /data/lora/archai-studio/output/archai_studio_ui_v1

cat > /data/lora/archai-studio/config/sample-prompts.txt <<'EOF'
archai_studio_ui
archai_studio_ui, project index screen, three project cards in a row, warm off-white graph-paper background
archai_studio_ui, zoning editor, measured site rectangle with pale green beige and blue zones, right-hand numeric zone list
archai_studio_ui, dark agent console, left workflow rail, centered conversation column, tool chips
EOF
```

### 3.2 启动命令

用 tmux 挂住，断 SSH 不会杀训练：

```bash
tmux new -s archai-lora-v1
cd /data/lora/kohya_ss && source .venv/bin/activate

accelerate launch \
  --num_processes 1 --num_machines 1 --gpu_ids 0 \
  --mixed_precision bf16 --num_cpu_threads_per_process 2 \
  sdxl_train_network.py \
  --pretrained_model_name_or_path /data/lora/models/sd_xl_base_1.0.safetensors \
  --vae /data/lora/models/sdxl_vae.safetensors \
  --train_data_dir /data/lora/archai-studio/datasets/archai_studio_ui_v1/image \
  --output_dir /data/lora/archai-studio/output/archai_studio_ui_v1 \
  --output_name archai_studio_ui_sdxl_v1 \
  --resolution 1024 --enable_bucket --min_bucket_reso 768 --max_bucket_reso 1024 \
  --caption_extension .txt \
  --network_module networks.lora --network_dim 8 --network_alpha 4 \
  --learning_rate 1e-4 --text_encoder_lr 5e-5 --unet_lr 1e-4 \
  --optimizer_type AdamW8bit --lr_scheduler cosine --lr_warmup_steps 25 \
  --train_batch_size 1 --gradient_accumulation_steps 4 --max_train_epochs 10 \
  --mixed_precision bf16 --gradient_checkpointing \
  --cache_latents --cache_latents_to_disk --sdpa \
  --save_every_n_epochs 2 --save_model_as safetensors \
  --sample_every_n_epochs 1 \
  --sample_prompts /data/lora/archai-studio/config/sample-prompts.txt \
  --sample_sampler euler_a \
  --seed 20261205 \
  --max_data_loader_n_workers 2 --persistent_data_loader_workers \
  --logging_dir /data/lora/archai-studio/logs/archai_studio_ui_v1 \
  --log_with tensorboard \
  2>&1 | tee /data/lora/archai-studio/logs/archai_studio_ui_v1/train.log
```

启动后先确认这行日志：

```bash
grep -E 'num train images|num batches per epoch|total optimization steps|gradient accumulation steps' \
  /data/lora/archai-studio/logs/archai_studio_ui_v1/train.log | tail -n 5
```

期望四个值：`num train images * repeats: 165`、`num batches per epoch: 165`、`total optimization steps: 420`、`gradient accumulation steps: 4`。任何一个不对，先停，不要让它跑完再看。`165` = 11 张 × 重复 15；`420` = 42 个优化器步 × 10 epoch。

## 4. 训练中只盯三个指标

远程开 TensorBoard：

```bash
cd /data/lora/kohya_ss && source .venv/bin/activate
tensorboard --logdir /data/lora/archai-studio/logs/archai_studio_ui_v1 --port 6006 --bind_all
```

本机另开一个终端做隧道，然后浏览器打开 `http://127.0.0.1:6006`：

```bash
ssh -N -L 6006:127.0.0.1:6006 gpu4060
```

| #   | 指标            | 在哪看                             | 正常范围                                                          | 红线与动作                                                                                             |
| --- | --------------- | ---------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1   | `loss/avg_loss` | TensorBoard；控制台同名 `avr_loss` | 前 100 步比第 1 步下降 ≥30%；200 步后每 50 步变化 <0.05，缓慢趋平 | 出现 `nan` / `inf`，或连续 3 个 epoch 不降 → 停，走 §6                                                 |
| 2   | `lr/unet`       | TensorBoard；控制台 `lr`           | 25 步 warmup 到 `1e-4`，之后 cosine 单调降，420 步时 <`1e-5`      | 第 1 步就是 0、峰值 >`1.05e-4`、或长时间不降 → 停，检查 `--lr_scheduler` 与 `--lr_warmup_steps`        |
| 3   | `vram_usage`    | TensorBoard；或 `nvidia-smi`       | 稳定 ≤ 7600 MiB，留 1GB 给系统                                    | >7800 MiB 或出现 `torch.cuda.OutOfMemoryError` → 停，走 §6；重跑用 `--network_dim 4 --network_alpha 2` |

单次抽查用这两条，不挂 `watch`：

```bash
tail -n 30 /data/lora/archai-studio/logs/archai_studio_ui_v1/train.log
nvidia-smi --query-gpu=memory.used,memory.total,utilization.gpu --format=csv,noheader
```

另外每 epoch 结束去 `output/archai_studio_ui_v1/sample/` 看 sample 图；它不属于三个数值指标，但能最早看出“过拟合到复刻训练图”。

## 5. 训练完怎么验证

### 5.1 先确认文件齐全

```bash
OUT=/data/lora/archai-studio/output/archai_studio_ui_v1
ls -lh "$OUT"/*.safetensors
```

期望 5 个文件：`-000002`、`-000004`、`-000006`、`-000008` 和最终 `archai_studio_ui_sdxl_v1.safetensors`；dim 8 每个约 20–30MB。没有 `-000004` 或 `-000008` 说明 `--save_every_n_epochs` 没生效，先查启动参数。

### 5.2 对比出图用的 4 条 prompt

固定负向 prompt：`photo, photorealistic, 3d render, blurry, watermark, distorted text, extra limbs, low contrast`。`sdxl_gen_img.py` 没有 `--negative_prompt` 参数，负向提示要跟在 `--prompt` 后面用 `--n` 内联传入。

| ID        | 正向 prompt                                                                                                                                                                                                                                                    |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `trigger` | `archai_studio_ui`                                                                                                                                                                                                                                             |
| `project` | `archai_studio_ui, project index screen, three project cards in a row plus one dashed new-project card, left-aligned oversized serif title, warm off-white background, faint graph-paper grid, sage and sand accents, thin gray borders`                       |
| `zoning`  | `archai_studio_ui, zoning editor, measured site rectangle with pale green beige and blue functional zones, right-hand zone list with numeric fields, generation toolbar, warm graph-paper background, thin technical linework`                                 |
| `agent`   | `archai_studio_ui, dark agent console, left workflow rail, centered conversation column, user prompt bubble, structured answer block, tool chips, bottom composer with suggestion pills, near-black background, off-white typography, muted green status dots` |

统一出图参数：`1024×1024`、28 steps、CFG 6.0、`euler_a`、seed `20261205`、LoRA 权重 0.8、每条 1 张。四个变体同 prompt 同 seed，只换权重：`base`（不挂 LoRA）、`epoch-4`、`epoch-8`、`final`。

### 5.3 生成对比图

先把 prompt 表落到远端：

```bash
ssh gpu4060
mkdir -p /data/lora/archai-studio/config /data/lora/archai-studio/eval/archai_studio_ui_v1

cat > /data/lora/archai-studio/config/eval-prompts.tsv <<'EOF'
trigger	archai_studio_ui
project	archai_studio_ui, project index screen, three project cards in a row plus one dashed new-project card, left-aligned oversized serif title, warm off-white background, faint graph-paper grid, sage and sand accents, thin gray borders
zoning	archai_studio_ui, zoning editor, measured site rectangle with pale green beige and blue functional zones, right-hand zone list with numeric fields, generation toolbar, warm graph-paper background, thin technical linework
agent	archai_studio_ui, dark agent console, left workflow rail, centered conversation column, user prompt bubble, structured answer block, tool chips, bottom composer with suggestion pills, near-black background, off-white typography, muted green status dots
EOF
```

然后按变体逐个生成：

```bash
cd /data/lora/kohya_ss && source .venv/bin/activate
OUT=/data/lora/archai-studio/output/archai_studio_ui_v1
EVAL=/data/lora/archai-studio/eval/archai_studio_ui_v1
NEG='photo, photorealistic, 3d render, blurry, watermark, distorted text, extra limbs, low contrast'

while IFS=$'\t' read -r id prompt; do
  python sdxl_gen_img.py \
    --ckpt /data/lora/models/sd_xl_base_1.0.safetensors \
    --vae /data/lora/models/sdxl_vae.safetensors \
    --prompt "$prompt --n $NEG" \
    --W 1024 --H 1024 --steps 28 --scale 6 --sampler euler_a --seed 20261205 \
    --outdir "$EVAL/base/$id"
done < /data/lora/archai-studio/config/eval-prompts.tsv

for ckpt in \
  "$OUT/archai_studio_ui_sdxl_v1-000004.safetensors" \
  "$OUT/archai_studio_ui_sdxl_v1-000008.safetensors" \
  "$OUT/archai_studio_ui_sdxl_v1.safetensors"; do
  tag=$(basename "$ckpt" .safetensors)
  while IFS=$'\t' read -r id prompt; do
    python sdxl_gen_img.py \
      --ckpt /data/lora/models/sd_xl_base_1.0.safetensors \
      --vae /data/lora/models/sdxl_vae.safetensors \
      --network_weights "$ckpt" --network_mul 0.8 \
      --prompt "$prompt --n $NEG" \
      --W 1024 --H 1024 --steps 28 --scale 6 --sampler euler_a --seed 20261205 \
      --outdir "$EVAL/$tag/$id"
  done < /data/lora/archai-studio/config/eval-prompts.tsv
done
```

产物目录：

```text
/data/lora/archai-studio/eval/archai_studio_ui_v1/
├── base/{trigger,project,zoning,agent}/
├── archai_studio_ui_sdxl_v1-000004/{trigger,project,zoning,agent}/
├── archai_studio_ui_sdxl_v1-000008/{trigger,project,zoning,agent}/
└── archai_studio_ui_sdxl_v1/{trigger,project,zoning,agent}/
```

### 5.4 通过线

四个变体横向比，按下面四条判：

1. `trigger`：base 应出通用建筑图；LoRA 0.8 应出暖白、细网格、细分隔线的 ArchAI 界面感。trigger 单独无效，说明触发词没学会或 TE 没训练。
2. `project`：必须出现一行三张项目卡 + 一张虚线新建卡；换掉 prompt 里的项目描述后，卡片网格仍保留，才算学到布局而不是背图。
3. `zoning`：必须有彩色分区块 + 右侧数字字段列表；只有背景像、没有分区结构，算风格过拟合。
4. `agent`：必须是近黑底、左流程栏、中央对话列、底部输入条；输出仍是大面积暖白，说明没学到暗色界面。

四条里过 3 条即可发布。`epoch-4` 与 `final` 肉眼无差别时选 `epoch-4`，步数更少、过拟合风险更低；`final` 开始复刻训练图的具体文案与构图则降级到 `epoch-8` 或 `epoch-4`。

### 5.5 通过后发布

```bash
OUT=/data/lora/archai-studio/output/archai_studio_ui_v1
REL=/data/lora/archai-studio/releases

install -m 0644 "$OUT/archai_studio_ui_sdxl_v1.safetensors" \
  "$REL/archai_studio_ui_sdxl_v1.safetensors"

ln -sfn archai_studio_ui_sdxl_v1.safetensors "$REL/current.safetensors"
readlink "$REL/current.safetensors"
```

`readlink` 必须回 `archai_studio_ui_sdxl_v1.safetensors`。发布用 `install` 复制而不是直接指向 `output/`：以后清 output 不会把线上权重一起删掉。

## 6. 失败怎么回滚

### 6.1 训练进程失败（OOM / nan / 机器掉线）

```bash
tmux kill-session -t archai-lora-v1 2>/dev/null || true
pkill -f 'sdxl_train_network.py' || true
sleep 5
pgrep -af sdxl_train_network.py || echo "training stopped"
nvidia-smi --query-gpu=memory.used --format=csv,noheader
```

显存没回到 0 就再等 10 秒；仍不降先查残留进程，按 PID 结束，不要 reset 整卡：

```bash
nvidia-smi --query-compute-apps=pid,process_name,used_memory --format=csv,noheader
PID=$(nvidia-smi --query-compute-apps=pid,process_name,used_memory --format=csv,noheader \
  | awk -F, '$2 ~ /python/ {gsub(/ /,"",$1); print $1; exit}')
test -n "$PID" && kill -9 "$PID"
```

确认显存释放后再归档现场、清坏缓存：

```bash
OUT=/data/lora/archai-studio/output/archai_studio_ui_v1
STAMP=$(date +%Y%m%d-%H%M)
mv "$OUT" "/data/lora/archai-studio/output/archai_studio_ui_v1.failed-$STAMP"

rm -f /data/lora/archai-studio/datasets/archai_studio_ui_v1/image/15_archai_studio_ui/*.npz
```

最后把线上权重退回上一个发布：

```bash
REL=/data/lora/archai-studio/releases
if [ -e "$REL/archai_studio_ui_sdxl_v0.safetensors" ]; then
  ln -sfn archai_studio_ui_sdxl_v0.safetensors "$REL/current.safetensors"
else
  rm -f "$REL/current.safetensors"
fi
readlink "$REL/current.safetensors" || echo "no current release -> base model"
```

没有 `v0` 时删掉 `current` 软链，应用会回到底模；不要在首次训练就假装有旧权重。

### 6.2 训练完成但验收不过

不发布，直接归档为 rejected：

```bash
STAMP=$(date +%Y%m%d-%H%M)
mv /data/lora/archai-studio/output/archai_studio_ui_v1 \
   "/data/lora/archai-studio/output/archai_studio_ui_v1.rejected-$STAMP"
```

若只是过拟合、`epoch-4` 仍可用，回滚到该 checkpoint 而不是整轮丢掉：

```bash
OUT=/data/lora/archai-studio/output/archai_studio_ui_v1
REL=/data/lora/archai-studio/releases

install -m 0644 "$OUT/archai_studio_ui_sdxl_v1-000004.safetensors" \
  "$REL/archai_studio_ui_sdxl_v1_epoch4.safetensors"
ln -sfn archai_studio_ui_sdxl_v1_epoch4.safetensors "$REL/current.safetensors"
readlink "$REL/current.safetensors"
```

已发布后才发现退化，同样执行上面两行，把 `current` 指回 `archai_studio_ui_sdxl_v1_epoch4.safetensors` 或 `v0`；坏权重文件保留，不要删，方便事后对比。

### 6.3 重跑命名

失败重跑不复用旧目录名。把 §3 命令里的 `archai_studio_ui_sdxl_v1` 全部替换为 `archai_studio_ui_sdxl_v2`，数据集目录保持 `archai_studio_ui_v1` 不动；只有换图或换 caption 时才把数据集升到 `archai_studio_ui_v2`。参数调整只按 [train-config.md](train-config.md) §3.2 的顺序做：先 epoch 10→6，再 dim 8→4 / alpha 4→2，最后 lr `1e-4`→`5e-5`。

### 6.4 文档改错

本次只新增本文档，不涉及代码和训练产物。文档内容要退回上一版：

```bash
cd /Users/sisia-mac/数据/_agent_ops/wt/archai
git checkout -- docs/lora/runbook.md
```

若本文档尚未被 Git 跟踪，`git checkout` 不会生效，直接 `rm docs/lora/runbook.md` 后从对话记录恢复。两种操作都不影响远端权重。
