# SketchUp Ruby API：能建、能读回、能常驻收指令吗

- 日期：2026-11-17
- 对应 issue：[#36 SketchUp Ruby API：能不能建、能不能读回来](https://github.com/cvjdsgkgrn-ui/archai-studio/issues/36)（地图 [#35](https://github.com/cvjdsgkgrn-ui/archai-studio/issues/35)）
- 性质：只做调研，不含实现；不改 `server/`、`client/`。
- 本机无 SketchUp（Mac 侧只有 CADCraft），**所有结论均来自官方文档与可读的第三方源码，没有一条是本地实测 SketchUp 得到的**。下文每条都标了来源等级，没拿到的写「未取得」。

## 一句话结论

**能建、能读回、能常驻收指令，但三件事各有一个硬边界**：建几何靠 `add_face` + `pushpull` + `add_group`/`add_instance` 足够覆盖体块/楼板/墙/柱（**没有 `add_component` 这个方法**，组件要走 `definitions.add` + `add_instance`）；读回靠递归遍历 + `Drawingelement#bounds`/`ComponentDefinition#bounds` + `attribute_dictionary`，但 `model.bounds` **不能**直接当覆盖率分母（它把隐藏对象和游离线也算进去）；常驻收指令必须走 **`TCPServer` + `UI.start_timer` 轮询**，因为官方明文规定「所有 SketchUp Ruby API 调用必须在主线程」，而 `WEBrick` 从 SketchUp 2024（Ruby 3.2.2）起已不在标准库里。

---

## 0. 取证等级说明

| 等级 | 含义 | 本文用到的来源 |
|---|---|---|
| A | 官方文档原文 | ruby.sketchup.com、help.sketchup.com、developer.sketchup.com、SketchUp 官方 GitHub 仓库 |
| B | 官方仓库里的实际用法 | SketchUp/ruby-c-extension-examples 的 vcxproj、TestUp-2 README |
| C | 第三方可读源码（可复现，但非官方承诺） | lairdubois Claude Bridge 扩展源码（MIT） |
| D | 官方论坛（Trimble 员工或长期核心开发者发言） | forums.sketchup.com |
| — | 未取得 | 明确写出 |

---

## 1. 建几何：add_face / pushpull / add_group / add_instance

### 1.1 先纠正一个命名

**`Sketchup::Entities` 里没有 `add_component` 方法。** 对 Entities 文档全文搜索 `add_component` 命中 0 次。组件的正确路径是：

```ruby
defn = model.definitions.add("archai_column")   # 建定义
inst = model.entities.add_instance(defn, tr)    # 把定义摆到场里
```

- `DefinitionList#add(def_name) -> Sketchup::ComponentDefinition`（[DefinitionList](https://ruby.sketchup.com/Sketchup/DefinitionList.html)）
- `Entities#add_instance(definition, transform) -> Sketchup::ComponentInstance`（[Entities](https://ruby.sketchup.com/Sketchup/Entities.html)）

这条差别不是抠字眼：**「打组 vs 组件」在 API 里是两条不同的调用链**，组是 `add_group` 一步到位，组件必须两步，且第二步要自己给 `Geom::Transformation`。

### 1.2 四个构件分别怎么建

| 构件 | API 路径 | 注意 |
|---|---|---|
| 体块 | `entities.add_face(pts)` -> `face.pushpull(-h)` | `add_face` 返回 `Face` 或 `nil`；`pushpull(distance, copy=false)` 返回 `nil` |
| 楼板 | 同体块，但 `pushpull` 给板厚 | 板要做成独立 group，别和体块合并，否则读回时拆不开 |
| 墙 | 矩形 `add_face` + `pushpull` 墙厚 | 墙若开洞，`pushpull` 不做布尔，要另用 Solid Tools（`Group#subtract` 等） |
| 柱 | `entities.add_group` + 里面 `add_face` + `pushpull`；或用 `add_instance` 复用同一 `defn` | 柱是唯一天然该用组件的构件（同一截面重复 N 次） |

关键 API 事实（均为 A 级）：

1. **`Entities#add_face(*args) -> Sketchup::Face ?`**，支持五种重载：`(edge1, edge2, ...)` / `(edgearray)` / `(pt1, pt2, ...)` / `([pt1, pt2, ...])` / `(curve)`。
2. **`add_face` 在地平面有个反直觉特例**，原文：「A special case exists for any face created on the ground plane, in which case the vertex order is ignored and the face is always facing down.」——即 `z=0` 上建的楼板正面朝下，后面 `pushpull` 的方向会跟着反。**建楼板时不要放在 z=0，或建完立刻 `reverse!`**。
3. **失败会连带中止当前 operation**，原文：「When using the edge array or curve overload this method will return nil and **abort any open operation** if: The edges do not form a closed loop / The edges are not planar. In these cases use `$!` to check for an error message.」——这是第 4 节「不留半成品」里最阴的一个坑：`add_face` 自己会把你的 `start_operation` 给关了。
4. **`pushpull` 不返回几何对象**，只返回 `nil`；要拿到推拉出来的顶面，得自己从 `face` 的关系里找，或者干脆「先算好高度、直接 `add_face` 顶底两个面 + `add_edges` 侧棱」。对 archai 这种「体块是数字算出来的、不需要交互推拉」的场景，**直接给六面顶点比 `pushpull` 更可控**——`pushpull` 的价值只在需要一个封闭 manifold solid 时。
5. **`add_group` 的官方警告**，原文：「Calling add_group with entities in its parameters has been known to crash SketchUp before version 8.0. It is preferable to create an empty group and then add things to its Entities collection.」-> 统一写法是**先 `add_group` 建空组，再 `group.entities.add_face(...)`**。

### 1.3 单位

**Ruby API 的长度单位恒为英寸。** developer.sketchup.com《Adding Geometry》原文：「Tip! - In the Ruby API, units are always "inches"」。archai 的米要 `m.to_l`（`Numeric#to_l`）或乘 39.3700787；反向读回用 `Numeric#to_m`。

这是「几何确定性可复现」的第一道关：**浮点英寸/米换算如果散落在各处，读回核对会有系统偏差**。建议桥接侧只在一处做 `to_l` / `to_m`。

### 1.4 打组 / 组件的层级怎么用不塌

塌的方式只有一种：**把不同语义的构件塞进同一个 `Entities` 集合**。读回时你只能靠几何去猜谁是谁。

不塌的做法（基于 A 级 API 事实的推论，非官方规定）：

1. **一层语义一层组**：项目 -> 楼栋 -> 楼层 -> 构件。每层一个 group，不要拍平。
2. **构件组只装「一个构件」的几何**，不要一个组里放整层楼板。
3. **类型标记不放几何层，放 `attribute_dictionary`**（见 2.3）——几何只负责形状，语义走属性。
4. **组件只用于「同一定义多处复用」**（柱、标准窗）；体块和楼板用组——因为组件改一处会改所有实例，而体块的尺寸恰恰是逐块不同的。
5. **组件的 `definition.entities` 是共享的**：`Group#definition` 也指向 `ComponentDefinition`。要单独改一个组的内部，先 `make_unique`，否则会连坐（文档在 `Group#make_unique` / `ComponentInstance#make_unique` 处点名「unique first if working with multiple instances sharing the same definition so you do not affect all the groups」）。

### 1.5 大批量时的第二个选择：EntitiesBuilder

- `Entities#build { |builder| ... }` -> `Sketchup::EntitiesBuilder`（**SketchUp 2022.0** 起）。
- 官方定位，原文：「The former is slow as the methods perform intersection, splitting and merging of overlapping geometry... Entities Builder is similar to Geom::PolygonMesh in speed, but with the flexibility of Entities's add_* methods.」
- 代价，原文：「Like Geom::PolygonMesh there is minimal validation checks... **But no intersection of overlapping entities is made.** It leaves a higher responsibility on the API user to produce valid geometry.」

对 archai 的含义：**体块之间本来就不该互相剪切**（各自是独立 group），所以 `EntitiesBuilder` 的「不做布尔」不是缺点，反而是我们要的确定性——但前提是我们保证输入的体块不重叠，这一点得由 archai 侧先判定。

---

## 2. 读回：包围盒、底面标高、类型、属性

### 2.1 遍历：官方给的递归模板

developer.sketchup.com《Traversing the Model》给了一份完整模板，核心是三条：

```ruby
def traverse_entities(entities, transformation = IDENTITY, material = nil, &block)
  entities.each do |entity|
    next unless entity.visible?
    next unless entity.layer.visible?
    if entity.layer.respond_to?(:folder)
      next unless visible_tag_folder?(entity.layer.folder)
    end
    if entity.respond_to?(:definition)
      traverse_entities(entity.definition.entities,
                        transformation * entity.transformation,
                        entity.material || material, &block)
    end
    yield entity, transformation, entity.material || material
  end
end
```

三个必须照抄的点：

1. **`entity.respond_to?(:definition)`** 是判断「是不是容器」的正解（Group 和 ComponentInstance 都有 `#definition`）。
2. **`transformation * entity.transformation`**，顺序不能反（矩阵乘法不可交换）——原文明确点名。
3. **可见性要三层都查**：`entity.visible?`、`entity.layer.visible?`、以及 SU2021+ 的 `layer.folder` 链路。

### 2.2 包围盒：拿哪个 bounds

| 方法 | 返回什么 | 用在读回的哪里 |
|---|---|---|
| `Drawingelement#bounds` | 「For a Edge, ComponentInstance and most other Drawingelements, the boundingbox **follows the coordinate system the drawing element is placed in**」 | 场里每个实例的世界轴对齐盒（AABB） |
| `ComponentDefinition#bounds` | 「bounds the contents of the component and **follows the component's own internal coordinate system**」 | 构件的真实 宽/深/高（不受旋转影响） |
| `Group#local_bounds` | 同上，组的内部坐标系 | **已废弃**，文档指路 `group.definition.bounds` |
| `Model#bounds` | 整个模型内容的盒 | 只能当粗校验（见 2.4） |
| `Entities#bounds` | 「bounding the collection of entities」 | **SketchUp 2027.0 才加入**（release notes：「Added Sketchup::Entities#bounds.」）——2024/2025/2026 上没有这个方法 |

**读「宽/深/高」的正确组合**：

```ruby
b = inst.definition.bounds        # 局部坐标系，得到真实 W/D/H
w, d, h = b.width, b.height, b.depth
```

注意 API 的命名陷阱：**`Geom::BoundingBox#width` 是 X 向、`#height` 是 Y 向、`#depth` 是 Z 向**（文档：`#width` = the X extent；`#height` = the Y extent；`#depth` = the Z extent）。而建筑语义里「高」是 Z。**这俩名字正好错位**——如果照着「height 就是高」写，读回来的楼高会变成进深。这是本次调研最值得写进实现清单的一条。

**底面标高**：API 不提供「底面标高」这个概念，只能自己定义：

- 若构件原点约定在**底面**（建的时候就把 group 的几何放在 z=0 以上、并把 group 摆到目标位置），则 `inst.transformation.origin.z` 就是底面标高，稳定且不依赖旋转。
- 若原点不在底面，则要 `inst.transformation * inst.definition.bounds.min` 取 `.z`。
- **这条必须在建的时候就定死**，否则读回时每个构件都得猜。建议写进 spec：**所有构件 group 的原点 = 底面形心**。

**空盒要先验**：`Geom::BoundingBox#initialize` 的 Note 原文：「An empty bounding box will return **undefined non-zero values** from methods like #min, #max, #corner, and #center. Always check #empty? or #valid? before relying on the returned values.」——空组的 `min` 会吐垃圾数，而且不是 0，会静默污染核对结果。

### 2.3 类型标记与属性字典

- `Entity#set_attribute(dict_name, key, value)`：**字典不存在会自动建**（原文「This method will create a new AttributeDictionary if none exists」）。
- `Entity#get_attribute(dict_name, key, default_value = nil)`：给默认值不会创建属性，只是返回值。
- `Entity#attribute_dictionaries` / `#attribute_dictionary(name, create = false)` 用来枚举。
- **一个历史坑**：原文「a bug prior to SketchUp 2015 would corrupt the model if the key is an empty string.」-> 别用空串 key。
- `Entity#typename` 返回 `"Face"/"Edge"/"Group"` 这类字符串；文档建议能用 `is_a?` 就别用它（更快）。

**建议的属性布局**（这是设计建议，不是 API 规定）：

```
dict "archai" {
  "kind":      "wall" | "slab" | "column" | "mass",
  "block_id":  "B03",
  "level":     3,
  "elev":      10.5,        // 底面标高
  "source_rev": "9f3c1a2",  // archai 侧几何版本，用于回校
}
```

有了 `source_rev`，回校就能做到「这个构件是不是我发出去的那个版本」，而不是「形状看起来差不多」。

### 2.4 model.bounds 能不能当覆盖率分母

**不能直接用。** 三条理由，各有来源：

1. **它包含被隐藏 / 被 tag 关掉的对象。** 论坛里 Curic 官方账号原话：「the problem comes from the getExtents method in Select++, which currently returns the model's full bounds (model.bounds), **including objects hidden by tags**」（[t/323098](https://forums.sketchup.com/t/323098)，D 级）。同帖 Anssi：「Zoom Extents doesn't care if parts of a model are hidden or on a turned off tag」。
2. **游离几何会把它撑爆。** 论坛大量案例（如 t/143526、t/180757）都是「模型里有一根很远的杂线，包围盒全乱」。导入/驱动过的模型几乎必然有残留。
3. **它是全场轴对齐盒，不是「设计范围」。** 覆盖率的分母应该是「场地/红线/楼层轮廓」，而不是「所有东西的外接盒」——后者随任何一个越界构件线性漂移，分母会跟着分子一起动，覆盖率就失去意义。

**建议**：分母固定用 **archai 自己算出来的确定性数值**（楼层轮廓面积 / 场地面积），SketchUp 侧的 `model.bounds` 只当**健康检查**——比如「读回包围盒与 archai 预期包围盒偏差 > 5% 就报错」，用来抓「模型里混进了不属于本次设计的几何」。

这样子覆盖率仍然是确定性可复现的：分子是 SketchUp 读回的构件体积/面积之和，分母是 archai 算的数，**分母不依赖 SketchUp**。

---

## 3. 常驻收指令（关键）

### 3.1 官方约束原文

ruby.sketchup.com 首页第一段 Note，一字不改：

> **Note: All interactions with the SketchUp Ruby API must be performed from the main thread to avoid unexpected behavior and application instability.**

同一句在 SU2014 release notes 里更早出现过：「All access to the SU API (including writing to the console) must be made from within the main thread.」（对应 Bug 修复条目「Fixed program hang when output is written to the console via puts from within a Ruby 2.0 Thread」）

**这条不是建议，是硬约束。** 它意味着：任何在 Ruby 子线程里写模型的方案，都是错的。

顺带排除一个常见误解：**`Sketchup::Http` 是客户端，不是服务器。** 它只能发出去（「The Http module provides interfaces to create **asynchronous HTTP requests**」），不能收进来。

### 3.2 WEBrick 为什么不能选

- Ruby 3.0.0 release notes（A 级，ruby-lang.org）明确列出：「The following libraries are **no longer bundled gems or standard libraries**. Install the corresponding gems to use these features. -> sdbm, **webrick**, net-telnet, xmlrpc」。
- SketchUp 2024.0 起用 **Ruby 3.2.2**（release notes：「Upgrade Ruby to 3.2.2」）。
- 交叉验证（D 级，方向一致）：论坛里 DanRathbun 2025-03 的原话「SketchUp 2023 used Ruby 2.7.7 whose standard library **still** came with WEBrick server library. The WEBrick server library was **removed from Ruby with the Ruby 3.0 release**.」（[t/320762](https://forums.sketchup.com/t/320762)）
- 即使还在，也不能用：**WEBrick 自带的 accept 循环是阻塞的**。DanRathbun 在 [t/200031](https://forums.sketchup.com/t/200031) 里直接说：「A local server would need to be running outside the SketchUp process to be helpful. This is because their **listening loop blocks the main thread**.」

**结论：`require 'webrick'` 在 SU2024+ 上大概率 `LoadError`（未在本机验证，因为没有 SketchUp，已列入未取得清单）；即便能装上 gem，阻塞 accept 也会冻住 SketchUp。两条都不通。** -> 用 `TCPServer` + 非阻塞轮询。

### 3.3 可行做法：TCPServer + UI.start_timer 轮询

**这是本次调研最确信的一条，因为它有可读的完整第三方实现。**

参考实现：**lairdubois / lairdubois-claude-bridge-sketchup-extension**（MIT，2026-08，[GitHub](https://github.com/lairdubois/lairdubois-claude-bridge-sketchup-extension)，[论坛介绍](https://forums.sketchup.com/t/349529)）。其 `src/ladb_claude_bridge/main.rb` 的做法：

```ruby
def self.start(port: DEFAULT_PORT)
  @server = TCPServer.new('127.0.0.1', port)
  @timer_id = UI.start_timer(0.1, true) { _tick }      # 0.1s 重复
end

def self._tick
  loop do
    begin
      client = @server.accept_nonblock     # 非阻塞，没连接就抛 WaitReadable 跳出
    rescue IO::WaitReadable, Errno::EINTR
      break
    end
    _handle_client(client)                 # 这里才调 SketchUp API —— 主线程
  end
end
```

作者对「为什么这样是安全的」的原话（论坛帖）：

> Requests are served on **SketchUp's main thread through a UI.start_timer tick**, which is what makes the SketchUp API safe to call from them — and also means evaluations should be kept short, since **a slow script freezes the window** until it returns.

也就是说：**timer 回调在主线程执行 -> 回调里做 socket 收包 -> 回调里调 SketchUp API**。全程没有第二个线程碰 SketchUp。

配套的 API 事实（A 级，[UI](https://ruby.sketchup.com/UI.html)）：

- `UI.start_timer(seconds, repeat = false) { ... } -> Integer`，返回 timer id。
- `UI.stop_timer(id) -> nil`。

### 3.4 这方案的四个已知边界

| 边界 | 事实 | 来源 |
|---|---|---|
| 长任务冻 UI | 「a slow script freezes the window until it returns」 | C（bridge 作者） |
| timer 不是「排队等主线程空闲」 | SU2024 起行为变化，论坛报「In Sketchup2024, the timer is no longer waiting for the main thread code to finish executing, and the timer execution is advanced」 | D（[t/320018](https://forums.sketchup.com/t/320018)）+ 官方 api-issue-tracker#1037 |
| 必须只绑 127.0.0.1 | eval 型接口 = 任意代码执行 | C（bridge README：「This is, by design, an arbitrary code execution server」） |
| 浏览器可被跨站打 | bridge 用自定义头 `X-Claude-Bridge` 强制 CORS 预检来挡网页 | C（源码注释） |

**对 archai 的含义**：桥接进程常驻在 Windows 上的 SketchUp 里，Mac 侧通过 WG 发指令。**不要做 eval 型接口**——archai 只需要「建这些构件」「读回这些构件」两类固定指令，参数走 JSON。eval 把攻击面放到最大，而我们根本不需要它。

### 3.5 更简单的降级方案（建议先做这个）

如果只是「Mac 算好 -> Windows 建 -> 读回」，**根本不需要端口**：

1. Mac 写 `job.json` 到共享目录（或 WG 上的一个文件端）；
2. SketchUp 侧的 timer 每 0.5s 看一次目录里有没有新的 `*.job.json`；
3. 有就建，建完写 `*.result.json`；
4. Mac 轮询结果文件。

**优点**：没有端口、没有防火墙、没有「谁先启动」的时序问题、崩了不留监听状态；**缺点**：延迟 0.5-1s、并发要靠文件名隔离。

对一个「人点了按钮才建一次」的工作流，**这个降级的复杂度收益比明显更高**。端口方案留给「需要实时交互」的将来。

---

## 4. 错误与撤销：怎么不留半成品

### 4.1 三个方法的确切语义（A 级，[Model](https://ruby.sketchup.com/Sketchup/Model.html)）

```ruby
model.start_operation(op_name, disable_ui = false, next_transparent = false, transparent = false) -> Boolean
model.commit_operation -> Boolean
model.abort_operation -> Boolean
```

四条必须知道的事实：

1. **operation 不能嵌套。** 原文：「Operations in SketchUp are **sequential and cannot be nested**. If you start a new Ruby operation while another is still open, you will **implicitly close** the first one.」-> 你以为在「开一个新的」，实际上等于**悄悄 commit 了上一个**。半成品就是这么留下的。
2. **`disable_ui` 应该恒为 true。** 原文：「It is recommended to always set `disable_ui` to `true`. It's left to `false` for default for compatibility reasons.」且「can result in much faster Ruby code execution」。对批量建几百个构件，这一条同时是性能项。
3. **`abort_operation` 的正确用法**：「The `abort_operation` method is **normally called from inside of a rescue clause** to cancel an operation if something goes wrong.」
4. **transparent operation 绝不能 abort。** 原文：「Never abort a transparent operation. Doing so would **abort the operation it chains to**. Instead, try to clean up and simply commit in order to make sure the operation is closed.」-> 如果用 `transparent=true` 把动作并进用户的上一步，就没有 abort 这条路了，只能「清理干净后 commit」。**建议 archai 不用 transparent**，保留 abort 能力。

### 4.2 不留半成品的写法

```ruby
def build(job)
  model = Sketchup.active_model
  model.start_operation("archai: #{job.id}", true)   # disable_ui = true
  begin
    job.components.each { |c| build_one(c) }
    model.commit_operation
    { ok: true }
  rescue => e
    model.abort_operation                              # 整批回滚
    { ok: false, error: "#{e.class}: #{e.message}", backtrace: e.backtrace.first(10) }
  end
end
```

**唯一的漏洞在 1.2 第 3 条**：`add_face` 用 edge-array / curve 重载且边不闭合或不共面时，**它会自己 abort 当前 operation**。这时候你的 rescue 里再 `abort_operation`，abort 的已经是「不存在 / 下一个」的 operation 了。

**绕法**：用**点数组重载**（`add_face([pt1, pt2, pt3, pt4])`）而不是边/曲线重载；并且**建之前先自己验平面性**——四个点算一下法向一致性，不共面直接抛自己的异常，根本不进 API。

这一条把「确定性」和「不留半成品」同时满足了：**几何合法性由 archai 先保证，SketchUp 只负责执行**。

### 4.3 错误怎么回传给 Mac

- **Ruby 异常不会崩 SketchUp。** developer.sketchup.com《Rescue in SketchUp》原文：「**SketchUp itself already rescues uncaught exceptions and displays them in the Ruby console.** This means your extension won't crash SketchUp if an exception goes unhandled.」-> 所以「不崩」不是靠你 rescue，而是靠你把错误**带出来**。
- 回传格式照 bridge 的做法：`{ ok:, error:, backtrace: }`，用 `rescue Exception`（不是 `rescue => e`，因为要连 `SyntaxError`、`SystemStackError` 一起抓——这是 bridge 源码里显式写的理由）。
- **还要回传 `$stdout`**：把 `$stdout` 临时换成 `StringIO`，脚本里的 `puts` 就变成结构化输出而不是飘到 Ruby Console 里没人看见（bridge 同款做法，约 10 行）。

---

## 5. 版本与许可

### 5.1 Ruby 版本对照（A 级，除标注外均出自 [API Release Notes](https://ruby.sketchup.com/file.ReleaseNotes.html)）

| SketchUp | 自带 Ruby | 依据 |
|---|---|---|
| 2014 | 2.0.0p247 | 「We have upgraded to Ruby 2.0.0 p247」 |
| 2017 | 2.2.4 | 「We have upgraded to Ruby version 2.2.4」 |
| 2019 | 2.5.1 | 「We have upgraded from Ruby 2.2.4 to Ruby 2.5.1」 |
| 2019.2 | 2.5.5 | 「Updated Ruby from 2.5.1 to 2.5.5」 |
| 2021.0 | 2.7.1 | 「upgraded ... from 2.5.5 to 2.7.1」 |
| 2021.1 | 2.7.2 | 「upgraded ... from 2.7.1 to 2.7.2」 |
| 2022 - 2023 | 2.7.x | release notes 无升级记录；论坛称 2023 为 **2.7.7**（D 级，[t/320762](https://forums.sketchup.com/t/320762)） |
| 2024.0 | **3.2.2** | 「Upgrade Ruby to 3.2.2」 |
| 2025 / 2026 | 3.2.2 | 无升级记录；2027 条目反向确认「from 3.2.2 to 3.4.9」 |
| 2027.0 | **3.4.9** | 「upgraded ... from 3.2.2 to 3.4.9」 |

**分水岭是 2024.0（Ruby 2.7 -> 3.2）。** 这一次跨的是 Ruby 2->3 大版本：

- 关键字参数语义变了（2.7 的警告在 3.x 变成硬行为）；
- `webrick` 从标准库消失（见 3.2）；
- 一堆 2.x 的 stdlib 变成 default gem。

**对 archai 的直接含义**：桥接脚本要同时照顾 **2.7（SU2023 及以前）和 3.2/3.4（SU2024+）**，或者干脆**只支持 SU2024+**（Windows 工作站上新装就是新版，没必要为 2.7 付兼容成本）。建议后者，并在 spec 里写死「要求 SketchUp 2024 或更新」。

### 5.2 扩展签名从哪版起

- **SketchUp 2016 引入。** release notes 原文：「With SketchUp 2016 we introduced the ability for users to select which Extension Loading Policy they want to use. The options are "Identified Extensions Only", "Approve Unidentified Extensions", and "Unrestricted". ... All SketchUp extensions for 2016 or later will now **require a Digital Signature to run in the highest security mode** - "Identified Extensions Only".」
- **重要限定**：签名不是「强制才能加载」，而是「不签名就进不了最高安全档」。三档的实际效果（[help.sketchup.com/en/extensions-loading-policy](https://help.sketchup.com/en/extensions-loading-policy)，页面更新于 2026-09-29，A 级）：

| 策略 | 未签名扩展 |
|---|---|
| Identified Extensions Only | **完全不能加载** |
| Approve Unidentified Extensions | 每次启动弹列表，用户勾选 |
| Unrestricted | 全部加载 |

- **2016 M0 出厂默认是 Unrestricted**（release notes 原文）。
- **当前版本的默认档位：未取得。** 现行 help 页只描述三档，不声明默认值。-> 不能假设「一定放行」，桥接扩展的安装说明里要写「如果扩展没加载，去 Extension Manager -> Settings 检查 Loading Policy」。

### 5.3 Pro 与免费版对扩展的差别

这一条比想象中更彻底：

| 端 | Ruby 扩展 | 依据 |
|---|---|---|
| **桌面版（Pro / Studio 订阅）** | **可以** | 所有 Ruby API 文档的前提 |
| SketchUp for Web（含 Free 与付费订阅两种） | **不可以** | help 的 Web 功能对照表里 Extensions 一行：Free = Not available，Subscription = Not available |
| SketchUp for iPad | **不可以** | 论坛：「there's no implementation of Ruby for SketchUp on the iPad」 |
| SketchUp Make 2017 | 可以，但**已停止提供下载** | help：「we will no longer offer the ability to download SketchUp Make」 |

配套两个 API：

- `Sketchup.is_pro? -> Boolean`：注意文档的 Note「In SketchUp Make this method will return **true during the Pro trial period** and revert to false when the trial period is over.」-> 不能拿它当「功能是否可用」的唯一判据。
- `Model#export` 对格式的限制：「SketchUp **Free only supports dae and kmz**」；IFC 是「SketchUp Pro 2015+」；DXF/DWG 在 Pro 的合法扩展列表里。

**对 archai 的含义**：**Windows 工作站必须是 Pro（或 Studio）授权**。不只是为了跑 Ruby，还因为 **DXF / IFC 导出本身在免费档就没有**。这一条要写进 spec 的前置条件，否则「导出 DXF」在地图层面就是不成立的。

---

## 6. 无头 / 批处理：-RubyStartup 的边界

### 6.1 旧的官方页面确实没了

- `https://help.sketchup.com/en/sketchup/command-line-switches` -> **HTTP 404**（本次 curl 实测）。
- 旧的 `/en/article/117609` -> 308 重定向到 help 首页，内容已不存在。
- **help.sketchup.com 现行 sitemap（785 个 URL）里搜索 command / ruby / batch，没有任何命令行开关页面。**

-> 所以本节的依据全部来自 **SketchUp 官方 GitHub 仓库里的实际用法**，而不是 help 文档。

### 6.2 现行依据（B 级，官方仓库）

| 来源 | 用法 |
|---|---|
| [SketchUp/ruby-c-extension-examples](https://github.com/SketchUp/ruby-c-extension-examples) 的 `Hello World/Hello World.vcxproj`（Visual Studio 调试参数） | `-RubyStartup "$(SolutionDir)Ruby\launch_sketchup.rb" -RubyStartupArg "$(Configuration):$(PlatformTarget)"` |
| [SketchUp/testup-2](https://github.com/SketchUp/testup-2) README（官方测试框架的 CI 跑法） | `"C:\Program Files\SketchUp\SketchUp 2023\SketchUp.exe" -RubyStartupArg "TestUp:CI:Path: ..." > results.json` |
| [SketchUp/sketchup-extension-vscode-project](https://github.com/SketchUp/sketchup-extension-vscode-project) README | 「the launcher passes the debug bootstrap to SketchUp via its `-RubyStartup` command line switch」 |

由此可确认两个开关：**`-RubyStartup <script.rb>`** 和 **`-RubyStartupArg <string>`**（后者把字符串传给脚本，脚本里读 `ARGV`——官方 `launch_sketchup.rb` 第一行就是 `configuration, platform = ARGV[0].split(':')`）。

历史 bug（A 级）：SU2018 release notes「Fixed a crash when using `-RubyStartup` command line argument with a file that raises errors while loading.」-> SU2018 之前，启动脚本报错会直接崩。

### 6.3 边界：没有无头模式

Trimble 论坛上 DanRathbun 2024-12 的原话（D 级，[t/301884](https://forums.sketchup.com/t/301884)）：

> **SketchUp is a GUI application. It does not have a "headless mode."** The C SDK can operate on model files in "headless mode", however the exporters are not included in the C API.

所以 `-RubyStartup` 的真实语义是：**开一个完整的 SketchUp 窗口，然后把你的脚本跑起来**。它省掉的是「人点菜单」，不是「图形界面」。

已知的三条边界：

1. **必须有可交互的桌面会话。** 同帖里 macOS 侧的实测：「the ruby script will **not run automatically** (maybe because the Sketchup's window is not focused)」；用户最后靠 `open -n -a /Applications/SketchUp.app ~/test.skp --args -RubyStartup ~/exporter.rb` 让窗口拿到焦点才跑起来。说明脚本执行依赖窗口激活。
2. **Windows 上「锁定屏幕 / 无人登录时能否跑」：未取得。** 上面那条是 macOS 的现象，不能直接平移到 Windows。spec 里应写成待验证项，并给出保守做法：**Windows 计划任务设成「只在用户登录时运行」，不要用「不管用户是否登录都运行」**（后者在 Session 0 里没有桌面，按上面的机制大概率不执行——但这是推论，不是实测）。
3. **不能快。** 每次批处理都要冷启 SketchUp（窗口 + 图形上下文），比纯计算慢一个数量级。批量任务应该「一次启动、处理一批」，而不是「每个文件启一次」。

### 6.4 退出与回收

- `Sketchup.quit`（A 级，Sketchup 模块方法）。
- 注意 `Model#close` 的平台差异，原文：「On Mac OS, only the active model can be closed. **On Windows, since there can be only one document open, this method will perform a File/New operation.**」-> Windows 上「关掉当前模型」= 开一个空白新文档，不是关窗口。批处理循环里要按这个语义写。

### 6.5 一条被忽略的旁证：官方 C SDK 能做无头

DanRathbun 同帖：「The C SDK **can** operate on model files in "headless mode", however **the exporters are not included in the C API**.」-> 若将来真需要「不开 GUI 批处理」，C SDK 是唯一路径，但拿不到 DXF/IFC 导出。**对本图不构成替代方案**，记在这里以免以后重复调研。

---

## 7. 结论：能做 / 做不了 / 有条件能做

### 能做

1. **建**：`add_face` + `pushpull` + `add_group` + `definitions.add`/`add_instance` 覆盖体块、楼板、墙、柱四类构件。没有 `add_component`，组件是两步调用。
2. **读回**：递归遍历（官方模板，带 transformation 累乘 + 三层可见性）能稳定拿到每个构件的 `definition.bounds`（真实 W/D/H）、`transformation.origin`（配「原点在底面」约定即底面标高）、`typename`、以及任意 `attribute_dictionary`。
3. **常驻收指令**：`TCPServer` + `UI.start_timer` 轮询是可行且已被第三方实现验证的形态；所有 SketchUp API 调用都发生在 timer 回调（主线程）里。
4. **不留半成品**：`start_operation(name, true)` / `commit_operation` / rescue 里 `abort_operation`，配「先验几何合法性，不进 API」的前置校验。
5. **错误回传**：Ruby 异常不崩 SketchUp（官方明说），把 `{ok, error, backtrace, stdout}` 序列化回去即可。

### 做不了

1. **没有无头模式。** `-RubyStartup` 是「带 GUI 的自动开机脚本」，不是 CLI。无人登录 / 锁屏下的行为未取得，不能承诺。
2. **`WEBrick` 不能用作内置服务器。** SU2024+（Ruby 3.2.2）标准库已无 webrick；且其阻塞 accept 会冻住主线程。
3. **免费版 / Web / iPad 上跑不了 Ruby 扩展，也导不出 DXF/IFC。** 桥接与导出都要求 Windows 侧有 Pro 授权。
4. **`model.bounds` 当不了覆盖率分母**：含隐藏对象与游离几何，会随无关内容漂移。
5. **`Entities#bounds` 在 2024-2026 上不存在**，2027.0 才加。

### 有条件能做

1. **读回要能对得上，前提是建的时候就把约定定死**：构件 group 原点 = 底面形心；一层语义一层 group；类型与版本号走 attribute_dictionary 而不是几何。**这些约定必须写进 spec 并双向实现（建的时候写、回校的时候读）**，否则读回只能靠猜。
2. **单位**：API 恒为英寸，`to_l`/`to_m` 只在一处做，否则回校有系统偏差。
3. **版本**：建议 spec 写死 **SketchUp 2024 或更新**（Ruby 3.2+），不为 2.7 付兼容成本；2027 起是 Ruby 3.4.9，注意再验一次。
4. **加载**：扩展要么签名（走 Extension Warehouse 或 Signing Portal，需要开发者账号），要么接受「用户手动放行」。当前默认 Loading Policy 未取得，安装说明要写排障步骤。
5. **常驻**：建议**先做文件投递 + timer 轮询**（无端口、无防火墙、无时序），端口方案留给需要实时交互的将来；真要开端口，只绑 `127.0.0.1` + 固定指令（不做 eval）。
6. **批处理**：一次启动处理一批，不要一文件一启动；Windows 计划任务用「仅在用户登录时运行」。

---

## 8. 未取得清单（不许编，留给实测）

| # | 待验证 | 为什么重要 | 建议验证方式 |
|---|---|---|---|
| 1 | Windows 上「锁屏 / 无人登录」时 `-RubyStartup` 是否执行 | 决定批处理能不能夜间跑 | 在 Windows 工作站建一个计划任务，锁屏跑一次，看输出文件 |
| 2 | 当前 SketchUp 版本出厂默认 Loading Policy 是哪一档 | 决定扩展安装要不要签名 | Extension Manager -> Settings 截图 |
| 3 | SU2024+ 上 `require 'webrick'` 的真实报错 | 确认 3.2 的推论 | Ruby Console 里敲一行 |
| 4 | `UI.start_timer` 在 SU2024 的「不等主线程」行为对连续指令的影响 | 决定要不要自己做队列 | 连续发 100 条指令，看是否有交错 |
| 5 | `add_face` 点数组重载失败时是否也 abort operation | 决定 4.2 的绕法是否足够 | rescue 里检查 operation 状态 |
| 6 | 大模型（>5 万面）下递归遍历 + bounds 的耗时 | 决定回校要不要分批 | 用真实体块模型计时 |

---

## 来源

**A 级（官方文档）**

- [SketchUp Ruby API 首页（主线程约束原文）](https://ruby.sketchup.com/)
- [Sketchup::Entities](https://ruby.sketchup.com/Sketchup/Entities.html)（add_face / add_group / add_instance / build）
- [Sketchup::Face](https://ruby.sketchup.com/Sketchup/Face.html)（pushpull）
- [Sketchup::Model](https://ruby.sketchup.com/Sketchup/Model.html)（start_operation / commit_operation / abort_operation / bounds / export / close）
- [Sketchup::Drawingelement](https://ruby.sketchup.com/Sketchup/Drawingelement.html)、[ComponentDefinition](https://ruby.sketchup.com/Sketchup/ComponentDefinition.html)、[Group](https://ruby.sketchup.com/Sketchup/Group.html)、[ComponentInstance](https://ruby.sketchup.com/Sketchup/ComponentInstance.html)
- [Sketchup::Entity](https://ruby.sketchup.com/Sketchup/Entity.html)（set_attribute / get_attribute / persistent_id / typename）
- [Geom::BoundingBox](https://ruby.sketchup.com/Geom/BoundingBox.html)（width=X / height=Y / depth=Z、空盒未定义）
- [UI](https://ruby.sketchup.com/UI.html)（start_timer / stop_timer）
- [Sketchup::EntitiesBuilder](https://ruby.sketchup.com/Sketchup/EntitiesBuilder.html)
- [API Release Notes（版本 / Ruby 升级 / 签名历史）](https://ruby.sketchup.com/file.ReleaseNotes.html)
- [developer.sketchup.com — Traversing the Model](https://developer.sketchup.com/article-traversing-the-model)
- [developer.sketchup.com — Adding Geometry（单位=英寸）](https://developer.sketchup.com/addinggeometry)
- [developer.sketchup.com — Rescue in SketchUp](https://developer.sketchup.com/article-rescue-in-sketchup)
- [help.sketchup.com — Extension Signing and Encryption](https://help.sketchup.com/en/extension-warehouse/extension-encryption-and-signing)
- [help.sketchup.com — Loading Policy Preferences](https://help.sketchup.com/en/extensions-loading-policy)
- [help.sketchup.com — Extension Development Best Practices](https://help.sketchup.com/en/extension-warehouse/extension-development-best-practices)
- [help.sketchup.com — SketchUp for Web Features（Extensions 不可用）](https://help.sketchup.com/en/sketchup-web/web-features)
- [help.sketchup.com — SketchUp Make 2017 Access（停止下载）](https://help.sketchup.com/en/make-access)
- [Ruby 3.0.0 Release Notes（webrick 移出标准库）](https://www.ruby-lang.org/en/news/2020/12/25/ruby-3-0-0-released/)

**B 级（官方仓库实际用法）**

- [SketchUp/ruby-c-extension-examples](https://github.com/SketchUp/ruby-c-extension-examples) — Hello World.vcxproj 的 -RubyStartup / -RubyStartupArg；Ruby/launch_sketchup.rb 读 ARGV[0]
- [SketchUp/testup-2](https://github.com/SketchUp/testup-2) — README 里的 CI 命令行
- [SketchUp/sketchup-extension-vscode-project](https://github.com/SketchUp/sketchup-extension-vscode-project) — README 说明 -RubyStartup

**C 级（第三方可读实现）**

- [lairdubois-claude-bridge-sketchup-extension](https://github.com/lairdubois/lairdubois-claude-bridge-sketchup-extension)（MIT）— src/ladb_claude_bridge/main.rb：TCPServer + UI.start_timer + StringIO 捕获 stdout + JSON 回传 + guard header

**D 级（官方论坛）**

- [t/349529 Claude Bridge 发布帖（主线程 timer 说法）](https://forums.sketchup.com/t/349529)
- [t/320762 WEBrick 与 Ruby 3.0 移除](https://forums.sketchup.com/t/320762)
- [t/200031 本地服务器阻塞主线程](https://forums.sketchup.com/t/200031)
- [t/28413 外部命令回调与线程问题](https://forums.sketchup.com/t/28413)
- [t/33552 TCPSocket + timer + read_nonblock 先例](https://forums.sketchup.com/t/33552)
- [t/301884 RubyStartup 与「没有无头模式」](https://forums.sketchup.com/t/301884)
- [t/323098 model.bounds 含隐藏对象](https://forums.sketchup.com/t/323098)
- [t/320018 SU2024 timer 行为变化](https://forums.sketchup.com/t/320018)
