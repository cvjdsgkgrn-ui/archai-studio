import { Module } from '@nestjs/common';
import { BackcheckController } from './backcheck.controller.js';

@Module({
  controllers: [BackcheckController],
})
export class BackcheckModule {}
