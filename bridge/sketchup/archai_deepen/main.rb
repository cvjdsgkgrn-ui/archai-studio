# encoding: UTF-8
# ArchAI Studio · SketchUp Pro 2022 扩展主体（严格兼容 Ruby 2.7）
#
# 关键约定（实测/官方文档核验）：
#   1. SketchUp 内部长度单位恒为英寸：mm -> inch 除以 25.4，读回 mm = inch * 25.4。
#   2. Geom::BoundingBox#width 是 X、#height 是 Y、#depth 是 Z ——
#      建筑语义的「高」必须是 Z（bounds.depth），绝对不能读 bounds.height。
#   3. 全部 SketchUp API 调用必须在主线程执行；通过 UI.start_timer(0.5, true) 轮询文件投递目录，
#      不使用 WEBrick（Ruby 3.0 已移除）或后台线程。
require 'sketchup.rb'
require 'json'
require 'fileutils'

module ArchAI
  module Deepen
    JOBS_DIR = 'C:/ArchAI-Worker/sketchup-jobs'.freeze
    DICT_NAME = 'archai'.freeze
    MM_PER_INCH = 25.4

    def self.mm_to_in(mm)
      mm.to_f / MM_PER_INCH
    end

    def self.in_to_mm(inches)
      (inches.to_f * MM_PER_INCH).round(1)
    end

    def self.ensure_dirs
      FileUtils.mkdir_p(JOBS_DIR) unless Dir.exist?(JOBS_DIR)
    end

    def self.build_component(model, comp)
      cid = comp['id'].to_s
      ctype = comp['type'].to_s
      level_id = comp['levelId'].to_s
      origin = comp['origin'] || [0, 0, 0]
      ox = mm_to_in(origin[0] || 0)
      oy = mm_to_in(origin[1] || 0)
      oz = mm_to_in(origin[2] || comp['elevation'] || 0)
      w = mm_to_in(comp['width'] || 0)
      d = mm_to_in(comp['depth'] || 0)
      hz_mm = ctype == 'slab' ? (comp['thickness'] || 200) : (comp['heightZ'] || 3600)
      hz = mm_to_in(hz_mm)

      return nil if hz <= 0.0

      layer_name = level_id.empty? ? 'ArchAI_Default' : ('ArchAI_' + level_id)
      layer = model.layers[layer_name] || model.layers.add(layer_name)

      group = model.entities.add_group
      group.name = cid
      group.layer = layer

      ents = group.entities
      poly = comp['polygon']
      pts = []
      if poly.is_a?(Array) && poly.length >= 3
        poly.each do |pt|
          if pt.is_a?(Array) && pt.length >= 2
            pts << Geom::Point3d.new(mm_to_in(pt[0]), mm_to_in(pt[1]), oz)
          end
        end
      else
        pts = [
          Geom::Point3d.new(ox, oy, oz),
          Geom::Point3d.new(ox + w, oy, oz),
          Geom::Point3d.new(ox + w, oy + d, oz),
          Geom::Point3d.new(ox, oy + d, oz)
        ]
      end

      return nil if pts.length < 3

      face = ents.add_face(pts)
      return nil unless face

      face.reverse! if face.normal.z < 0
      face.pushpull(hz)

      group.set_attribute(DICT_NAME, 'componentId', cid)
      group.set_attribute(DICT_NAME, 'type', ctype)
      group.set_attribute(DICT_NAME, 'blockId', (comp['source'] && comp['source']['blockId']).to_s)
      group.set_attribute(DICT_NAME, 'levelId', level_id)
      group.set_attribute(DICT_NAME, 'elevation', (comp['elevation'] || 0).to_f)
      group.set_attribute(DICT_NAME, 'name', comp['name'].to_s)
      group
    end

    def self.readback_model(model)
      items = []
      model.entities.each do |ent|
        next unless ent.is_a?(Sketchup::Group) || ent.is_a?(Sketchup::ComponentInstance)

        cid = ent.get_attribute(DICT_NAME, 'componentId')
        next if cid.nil? || cid.to_s.empty?

        ctype = ent.get_attribute(DICT_NAME, 'type').to_s
        ctype = 'mass' if ctype.empty?
        level_id = ent.get_attribute(DICT_NAME, 'levelId').to_s
        cname = ent.get_attribute(DICT_NAME, 'name').to_s

        # 显式映射：SketchUp BoundingBox#width=X, #height=Y, #depth=Z
        bb = ent.bounds
        w_mm = in_to_mm(bb.width)
        d_mm = in_to_mm(bb.height)
        h_mm = in_to_mm(bb.depth)
        elev_mm = in_to_mm(bb.min.z)

        item = {
          'id' => cid.to_s,
          'type' => ctype,
          'name' => cname.empty? ? ent.name.to_s : cname,
          'levelId' => level_id,
          'elevation' => elev_mm,
          'width' => w_mm,
          'depth' => d_mm,
          'origin' => [in_to_mm(bb.min.x), in_to_mm(bb.min.y), elev_mm],
          'layer' => ent.layer ? ent.layer.name.to_s : '',
          'groupName' => ent.name.to_s
        }
        if ctype == 'slab'
          item['thickness'] = h_mm
        else
          item['heightZ'] = h_mm
        end
        items << item
      end
      items
    end

    def self.atomic_write_json(path, data)
      tmp = path + '.tmp'
      File.open(tmp, 'w:UTF-8') { |f| f.write(JSON.pretty_generate(data)) }
      File.delete(path) if File.exist?(path)
      File.rename(tmp, path)
    end

    def self.run_job_file(job_path)
      job_id = File.basename(job_path, '.job.json')
      result_path = File.join(JOBS_DIR, job_id + '.result.json')
      started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
      max_comp_ms = 0.0

      begin
        payload = JSON.parse(File.read(job_path, encoding: 'UTF-8'))
        deepen = payload['deepen'] || payload
        comps = deepen['components'] || []
        model = Sketchup.active_model
        raise 'SketchUp 尚未打开模型文档（请先新建或打开模板）' if model.nil?

        model.start_operation('ArchAI Deepen Build', true)

        begin
          existing = model.entities.select do |ent|
            (ent.is_a?(Sketchup::Group) || ent.is_a?(Sketchup::ComponentInstance)) &&
              !ent.get_attribute(DICT_NAME, 'componentId').to_s.empty?
          end
          model.entities.erase_entities(existing) unless existing.empty?

          comps.each do |comp|
            c_start = Process.clock_gettime(Process::CLOCK_MONOTONIC)
            build_component(model, comp)
            c_ms = (Process.clock_gettime(Process::CLOCK_MONOTONIC) - c_start) * 1000.0
            max_comp_ms = c_ms if c_ms > max_comp_ms
          end
          model.commit_operation
        rescue StandardError => e
          model.abort_operation
          raise e
        end

        out_dir = payload['outputDir'].to_s.tr('\\', '/')
        skp_path = ''
        unless out_dir.empty?
          FileUtils.mkdir_p(out_dir) unless Dir.exist?(out_dir)
          skp_path = File.join(out_dir, job_id + '.skp')
          model.save(skp_path)
        end

        readback = readback_model(model)
        elapsed_ms = (Process.clock_gettime(Process::CLOCK_MONOTONIC) - started) * 1000.0

        atomic_write_json(result_path, {
          'ok' => true,
          'jobId' => job_id,
          'target' => 'sketchup',
          'readback' => readback,
          'elapsedMs' => elapsed_ms.round(1),
          'maxComponentElapsedMs' => max_comp_ms.round(1),
          'modelPath' => skp_path
        })
      rescue StandardError => e
        elapsed_ms = (Process.clock_gettime(Process::CLOCK_MONOTONIC) - started) * 1000.0
        atomic_write_json(result_path, {
          'ok' => false,
          'jobId' => job_id,
          'target' => 'sketchup',
          'error' => e.message.to_s,
          'elapsedMs' => elapsed_ms.round(1)
        })
      ensure
        File.delete(job_path) if File.exist?(job_path)
      end
    end

    def self.poll_jobs
      return if @polling

      @polling = true
      begin
        ensure_dirs
        Dir.glob(File.join(JOBS_DIR, '*.job.json')).sort.each do |job_path|
          run_job_file(job_path)
        end
      ensure
        @polling = false
      end
    end

    def self.export_readback_dialog
      model = Sketchup.active_model
      items = readback_model(model)
      out_path = UI.savepanel('导出 ArchAI 读回 JSON', '', 'readback.json')
      return unless out_path

      atomic_write_json(out_path, { 'readback' => items })
      UI.messagebox("已导出 #{items.length} 个构件到 #{out_path}")
    end

    def self.start_polling
      return if @timer_id

      ensure_dirs
      @timer_id = UI.start_timer(0.5, true) { poll_jobs }
    end

    unless file_loaded?(__FILE__)
      menu = UI.menu('Extensions').add_submenu('ArchAI Deepen')
      menu.add_item('立即处理作业目录') { poll_jobs }
      menu.add_item('读回当前模型为 JSON…') { export_readback_dialog }
      start_polling
      file_loaded(__FILE__)
    end
  end
end
