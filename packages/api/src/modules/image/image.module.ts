import { Module } from '@nestjs/common';
import { ImageController } from './image.controller.js';
import { imageFetcherProvider, imageServiceProvider } from './image.providers.js';

@Module({
  controllers: [ImageController],
  providers: [imageFetcherProvider, imageServiceProvider],
  exports: [imageServiceProvider],
})
export class ImageModule {}