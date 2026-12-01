import { Module } from '@nestjs/common';
import { ProjectController } from './project.controller.js';
import { projectRepositoryProvider } from './project.providers.js';

@Module({
  controllers: [ProjectController],
  providers: [projectRepositoryProvider],
  exports: [projectRepositoryProvider],
})
export class ProjectModule {}
