import { Module } from '@nestjs/common';
import { DeepenController } from './deepen.controller.js';

@Module({
  controllers: [DeepenController],
})
export class DeepenModule {}
