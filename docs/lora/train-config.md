# SDXL LoRA 最小训练配置（RTX 4060 8GB）

适用于 ArchAI Studio 界面风格 LoRA 的最小可用训练配置。参数名以 kohya_ss sd-scripts 为准，ComfyUI 训练节点中的同义字段取相同值。caption 写法见 [caption-spec.md](caption-spec.md)，触发词固定为 `archai_studio_ui`。

## 1. 数据集目录结构

数据集根目录下只保留两层：`image/` 放图片，其子目录名按 `N_repeats_concept` 命名。

- dataset/image/10_archai_studio_ui/01.png
- dataset/image/10_archai_studio_ui/01.txt
- dataset/image/10_archai_studio_ui/02.png
- dataset/image/10_archai_studio_ui/02.txt

命名与配套规则：

- 子目录名必须是 `<重复次数>_<概念名>`，中间用下划线连接。kohya 从这段数字读取每张图每个 epoch 的重复次数，写成 `10-archai` 或 `10 archai` 会读不到或退化成 1 次。
- 概念名建议直接复用触发词 `archai_studio_ui`，让目录名、caption 首词、推理 prompt 三处一致，排查时不会对不上。
- 每张图配一个同名 `.txt`，UTF-8 编码，一条 caption 一行。缺 txt 的图会被跳过或按空 caption 训练，两种情况都不利于收敛。
- 图片短边不低于 1024，png 或 jpg 均可；20–30 张截图足够起步，同一界面类型尽量覆盖不同布局。
- 总步数约等于 `图片数 × N × epochs ÷ batch_size`，目标落在 1500–2500 步。20 张图取 N=10、10 epochs 约 2000 步；图片更多时下调 N，不要靠加 epoch 硬堆。

## 2. 关键超参（8GB 保守值）

| 参数 | 取值 | 为什么取这个值 |
| --- | --- | --- |
| `network_dim` | 8 | 单一 UI 风格的信息量用 8 维足够，低于 4 容易欠拟合，高于 16 在 20–30 张图上会迅速背图。 |
| `network_alpha` | 4 | 取 dim 的一半是稳定比例，缩放系数 alpha/dim=0.5 等于把等效学习率减半，小数据下不易炸。 |
| `learning_rate` | UNet `1e-4`，TE `5e-5` | SDXL LoRA 的 UNet 常用 1e-4 起步，文本编码器只用一半，避免触发词被过拟合、语义发生漂移。 |
| `batch_size` | 1，配合梯度累积 4 | 8GB 显存在 1024 分辨率下 batch 大于 1 必 OOM，累积 4 步可得到等效 batch 4 的稳定梯度。 |
| `epochs` | 10 | 与 N=10、20–30 张图搭配约 2000–3000 步，正好覆盖 SDXL LoRA 通常收敛的 1500–2500 步区间，再多就开始复刻训练图。 |
| `resolution` | 1024，开 bucket（768–1024） | SDXL 在 1024 原生分辨率上训练，降分辨率会学到偏软的细节；开 bucket 兼容非正方形截图，避免拉伸变形。 |

8GB 显存必须同时打开的配套项：

| 配置项 | 取值 | 为什么 |
| --- | --- | --- |
| `mixed_precision` | `bf16` | 4060 属于 Ada 架构，bf16 比 fp16 更不容易溢出出黑图。 |
| `gradient_checkpointing` | 开 | 用约 20% 速度换掉大块激活显存，是 1024 batch 1 能跑起来的关键。 |
| `cache_latents` + `cache_latents_to_disk` | 开 | latent 预计算后不再每步过 VAE，省显存也省时间；改分辨率或换底模时必须清缓存重算。 |
| `optimizer_type` | `AdamW8bit` | 8bit 优化器把优化器状态显存压到四分之一，8GB 下余量更安全。 |
| attention 实现 | `sdpa`（或 xformers） | 替换默认注意力可再省一段显存，4060 两种都可用。 |
| 保存与采样 | 每 2 epoch 存一次，每 epoch 出 sample | 8GB 单次训练时间长，密集存档便于早停和回滚到过拟合前的权重。 |

显存预算参考：SDXL 1024、batch 1、开梯度检查点约占用 6–7GB，剩余 1–2GB 要留给系统和常驻进程；训练时关掉 ComfyUI 里已加载的大模型和其他占显存的应用。

## 3. 常见失败模式与排查顺序

### 3.1 出图全黑

1. 先分清是训练中的 sample 全黑，还是训练完推理全黑。sample 正常而推理黑，问题在权重加载、VAE 或推理侧，不要回头改训练参数。
2. 核对底模与 VAE 是否都是 SDXL 配套。误挂 SD1.5 的 VAE 是灰图、黑图的常见原因。
3. 查训练日志的 loss 是否出现 `nan` 或 `inf`。出现就把学习率降到 `5e-5` 重跑，先排除发散。
4. 把 `mixed_precision` 从 fp16 改为 bf16，排除半精度溢出。
5. 删除 latent 缓存目录后重跑，排除缓存写坏或换分辨率后残留的旧 latent。
6. 仍复现时，用 5–10 张图、`network_dim 4`、50 步做一次最小 sanity check，确认环境、底模、VAE 三者能正常出图后再回到正式配置。

### 3.2 过拟合

1. 看 sample 是否开始复刻训练图的构图、文字和留白，且换 prompt 后画面不再变化；这是过拟合而非欠拟合的信号。
2. 先减总步数：epochs 从 10 降到 6，或把目录重复次数 N 减半。这一步最快见效，先只动这一个变量。
3. 步数降下来仍过拟合，再把 `network_dim` 从 8 降到 4，`network_alpha` 同步降到 2。
4. 然后降学习率，UNet 从 `1e-4` 降到 `5e-5`。
5. 最后才加数据、加正则图或丰富 caption。顺序不要反，也不要一次改多项，否则无法判断是哪一项起的作用。

### 3.3 触发词不生效

1. 先逐条核对 caption 首词是否为精确的 `archai_studio_ui` 加英文逗号，大小写、下划线、拼写都不能变。这一步能排掉大部分“假不生效”。
2. 确认每张图都有同名 `.txt`，且训练日志里能看到 caption 被读取；扩展开关与实际文件后缀要一致。
3. 检查分词结果。带下划线的词可能被 CLIP 切成多个 token，触发词越碎越难学；若确认被切散，换一个更短的罕见词并同步改目录名与 caption。
4. 确认文本编码器真的参与了训练：不能开 unet-only，TE 学习率不能为 0。
5. 把 TE 学习率提到 `1e-4` 或把训练步数加到 2500 再试。
6. 检查 caption 的 shuffle 设置。开了 `shuffle_caption` 时要用 `keep_tokens=1` 把首位的触发词固定住，否则触发词会被打散到句尾。
7. 推理时把触发词放在 prompt 最前，并确认没有同时叠加多个风格 LoRA 互相压制。

## 4. 训练完成的快速验收

- loss 在前 100 步明显下降，之后缓慢趋平，没有持续震荡或 `nan`。
- 三个时间点的 sample（约 1/3、2/3、末轮）能看出目标界面风格，且换构图 prompt 后风格仍成立。
- 末轮 sample 没有开始复刻训练图的具体文案与布局。
- 导出权重在 dim 8 下约 20–30MB；明显偏大通常意味着 dim 传错。
