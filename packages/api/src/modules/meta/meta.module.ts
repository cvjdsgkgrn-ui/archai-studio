import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { MetaController } from './meta.controller.js';

@Module({ imports: [AiModule], controllers: [MetaController] })
export class MetaModule {}
