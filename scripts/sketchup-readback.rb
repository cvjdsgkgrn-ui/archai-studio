# encoding: UTF-8
#
# archai SketchUp 回校读回脚本（只读，不改模型）
#
# 背景
#   archai 的「深化回校清单」每条判据带一个稳定 code，例如：
#     z2_qty      某体块构件数（个）
#     z3_L1_h     某体块 L1 层高（mm）
#     datum_elev  正负零标高（mm）
#     total_qty   全部构件总数（个）
#   本脚本从当前 SketchUp 模型导出每个 Group / ComponentInstance 的实测原始值
#   （名称、体积、底面轮廓），写成桌面 JSON。导出后按体块名对照回校清单，
#   把数字填进 measured，再把 JSON 贴回 archai 即可判定。
#   SketchUp 没有无头模式，所以只能人在 SketchUp 里手动跑。
#
# 用法
#   A. Ruby Console（推荐）：
#      SketchUp 菜单「窗口 → Ruby 控制台」，输入：
#        load 'C:/Users/你的用户名/Desktop/sketchup-readback.rb'
#      Windows 路径用正斜杠 /，或把每个反斜杠写成 \\；macOS 写 /Users/...
#   B. Plugins 目录：
#      把本文件复制到 SketchUp 的 Plugins 目录，重启 SketchUp。
#      重启时 SketchUp 会自动 load 本文件并执行一次；之后再跑可在
#      Ruby Console 里 load 同一路径。
#
# 输出（桌面 archai-readback.json）
#   {
#     "generated_at": "2026-12-13T12:34:56+08:00",
#     "sketchup_version": "24.0.594",
#     "units": "mm",
#     "entities": [
#       { "name": "主楼", "volume_m3": 1234.5, "footprint_m2": 456.7 }
#     ],
#     "measured": {}
#   }
#   measured 故意留空：哪个实体对应哪条 code 需要人判断，脚本不猜。
#
# 口径
#   · 只遍历 model.entities 顶层的 Group / ComponentInstance；嵌套实体不单独展开，
#     因为父级体积已包含子级，展开会重复计算。
#   · SketchUp 内部长度单位是英寸。entity.volume 返回 in³，
#     1 in³ = 16387.064 mm³，1 m³ = 1e9 in³；故 in³ 除以 1e9 得 m³（近似即可）。
#   · 底面面积用 entity.bounds 的宽 × 深。bounds.width / depth 的返回类型
#     在不同版本可能是 Float（英寸数值）或 Length（Numeric 子类，to_f 给英寸），
#     不保证有 .to_mm；统一先 to_f 再 ×25.4 换成毫米，相乘后除以 1e6 得 m²
#     （1 m² = 1e6 mm²）；直接拿英寸值除以 1e6 会把面积放大约 645 倍。
#   · 非 manifold solid 的 Group 调 volume 会抛异常，该实体体积记 null，
#     不让一条坏数据中断整份导出。
#   · 只读：不调用 start_operation / commit_operation，也不调用 Sketchup.quit。

require 'json'
require 'time'

begin
  model = Sketchup.active_model
  raise '没有打开的模型（Sketchup.active_model 为 nil）' if model.nil?

  entities = []

  model.entities.each do |entity|
    next unless entity.is_a?(Sketchup::Group) || entity.is_a?(Sketchup::ComponentInstance)

    name = entity.name.to_s
    name = entity.definition.name.to_s if name.empty?
    name = 'unnamed' if name.empty?

    # entity.volume 单位是 in³（SketchUp 内部单位是英寸），1 m³ = 1e9 in³。
    # 非 manifold solid 会抛异常，此时体积记 null。
    volume_m3 =
      begin
        (entity.volume / 1_000_000_000.0).round(6)
      rescue StandardError
        nil
      end

    bounds = entity.bounds
    # SketchUp 内部长度单位是英寸。bounds.width 返回值的「数值」就是英寸数，
    # 无论它是 Float 还是 Length（Length 是 Numeric 子类，to_f 给英寸），
    # 都先 to_f 再 ×25.4 换成毫米 —— 这样两种返回类型都对，不依赖 to_mm 是否存在。
    width_mm = bounds.width.to_f * 25.4
    depth_mm = bounds.depth.to_f * 25.4
    footprint_m2 = (width_mm * depth_mm / 1_000_000.0).round(6)

    entities << {
      'name' => name,
      'volume_m3' => volume_m3,
      'footprint_m2' => footprint_m2
    }
  end

  payload = {
    'generated_at' => Time.now.iso8601,
    'sketchup_version' => Sketchup.version,
    'units' => 'mm',
    'entities' => entities,
    'measured' => {}
  }

  path = File.join(ENV['USERPROFILE'] || Dir.home, 'Desktop', 'archai-readback.json')
  # 二进制模式写 UTF-8 字节，避免 Windows 文本模式按本地编码转码。
  File.open(path, 'wb') { |file| file.write(JSON.pretty_generate(payload)) }

  puts "[archai-readback] 成功：#{entities.length} 个实体 -> #{path}"
rescue StandardError => error
  puts "[archai-readback] 失败：#{error.class}: #{error.message}"
  puts error.backtrace.first(5).join("\n") if error.backtrace
end
