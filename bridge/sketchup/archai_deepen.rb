# encoding: UTF-8
# ArchAI Studio · SketchUp Pro 2022 扩展入口（严格兼容 Ruby 2.7）
# 安装位置：%APPDATA%\SketchUp\SketchUp 2022\SketchUp\Plugins\archai_deepen.rb
require 'sketchup.rb'
require 'extensions.rb'

module ArchAI
  module Deepen
    unless file_loaded?(__FILE__)
      ext = SketchupExtension.new('ArchAI Deepen', 'archai_deepen/main')
      ext.description = '读取 archai-deepen/1 深化指令建体量/楼板并写属性字典，支持精确读回 JSON。'
      ext.version = '1.0.0'
      ext.creator = 'ArchAI Studio'
      Sketchup.register_extension(ext, true)
      file_loaded(__FILE__)
    end
  end
end
