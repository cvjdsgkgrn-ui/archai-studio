import { Body, Controller, Get, Inject, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ImageGenService, RenderImageInput } from './image-gen.service.js';
import { IMAGE_GEN_SVC } from './ai.tokens.js';

@ApiTags('ai')
@Controller('ai')
export class ImageGenController {
  constructor(@Inject(IMAGE_GEN_SVC) private readonly svc: ImageGenService) {}

  @Get('image-gen/status')
  @ApiOperation({ summary: '生图 API 配置就绪状态（不含任何密钥）' })
  status() {
    return this.svc.status();
  }

  @Post('render-image')
  @ApiOperation({ summary: '调用已配置的生图 API 生成建筑渲染效果图（支持 3D 视口底图参考）' })
  render(@Body() body: RenderImageInput) {
    return this.svc.renderImage(body ?? { prompt: '' });
  }
}
