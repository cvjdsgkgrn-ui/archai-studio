import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { configureAppAfterInit, configureAppBeforeInit } from './configure-app.js';
import { createConfig } from './config.js';

export async function bootstrap(port = Number(process.env.ARCHAI_PORT ?? 4399)) {
  const config = createConfig();
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: false }),
    { logger: ['error', 'warn', 'log'] },
  );

  // 前缀与过滤器必须在 init 之前：init 时才建路由表。
  configureAppBeforeInit(app, {
    jsonLimit: config.jsonLimit,
    uploadLimit: config.uploadLimit,
  });
  await app.init();
  // 文档与静态托管在 init 之后：静态要挂通配路由，且要避开 Nest 自己的 notFoundHandler。
  configureAppAfterInit(app);

  await app.listen(port, '127.0.0.1');
  return app;
}

if (process.env.ARCHAI_NO_AUTOSTART !== '1') {
  bootstrap().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
