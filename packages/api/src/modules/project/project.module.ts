import { Module } from '@nestjs/common';
import { ProjectController } from './project.controller.js';
import { projectRepositoryProvider } from './project.providers.js';
import { SiteModule } from '../site/site.module.js';

@Module({
  imports: [SiteModule],
  controllers: [ProjectController],
  providers: [projectRepositoryProvider],
  exports: [projectRepositoryProvider],
})
export class ProjectModule {}
