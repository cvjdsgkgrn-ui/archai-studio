import { Module } from '@nestjs/common';
import { UpdateController } from './update.controller.js';
import { UpdateService } from './update.service.js';
import { UPDATE_SVC } from './update.tokens.js';

@Module({
  controllers: [UpdateController],
  providers: [{ provide: UPDATE_SVC, useClass: UpdateService }],
  exports: [UPDATE_SVC],
})
export class UpdateModule {}
