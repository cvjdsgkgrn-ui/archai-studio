// 应用装配：main.ts 与 e2e 测试共用同一份。
//
// 为什么单独抽出来：之前测试自己在 setup 里写一遍 app.setGlobalPrefix /
// useGlobalFilters，结果测的是「测试里的装配」而不是线上那份。
// 一处少加了过滤器，测试全绿而线上全错 —— 这种偏差必须从结构上消除。
//
// **为什么分成 before/after 两段**：Nest 的装配有严格顺序。
//   - setGlobalPrefix / useGlobalFilters 必须在 app.init() **之前**：
//     init 时才建立路由表，之后再设前缀不会作用于已注册的 controller（实测 404）。
//   - 文档与静态托管必须在 app.init() **之后**：
//     静态要用 Fastify 实例挂通配路由，且要等 Nest 的路由全部注册完。
// 这两段顺序写反任何一处，表现都是「接口 404 但没有报错」。
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { LegacyShapeExceptionFilter } from './common/legacy-exception.filter.js';
import { mountStatic, resolveClientDir } from './modules/static/mount-static.js';
import { mountLocalhostGuard } from './common/localhost-guard.js';
import { createConfig } from './config.js';
import { APP_VERSION } from './version.js';

export const API_PREFIX = 'api/v1';

export interface BeforeInitOptions {
  jsonLimit?: number;
  uploadLimit?: number;
}

/** 必须在 app.init() 之前调用。 */
export function configureAppBeforeInit(
  app: NestFastifyApplication,
  options: BeforeInitOptions = {},
): void {
  const defaults = createConfig();
  const jsonLimit = options.jsonLimit ?? defaults.jsonLimit;
  const uploadLimit = options.uploadLimit ?? defaults.uploadLimit;
  const fastify = app.getHttpAdapter().getInstance();

  // Fastify 的默认 1 MB 限制会让“上传上限 30 MB”变成一句谎话：
  // 前端走 base64 JSON，真正的 HTTP body 还要再膨胀约 4/3。
  // 这里只放大附件上传；site PATCH 在资产化迁移后只传元数据，走普通 jsonLimit。
  fastify.addHook('onRoute', (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    const isUpload =
      methods.includes('POST') &&
      (/\/projects\/:id\/attachments\/?$/.test(route.url) ||
        /\/projects\/:id\/site\/layers\/svg\/?$/.test(route.url) ||
        /\/ai\/render-image\/?$/.test(route.url) ||
        /\/backup\/(?:check|restore)\/?$/.test(route.url));
    route.bodyLimit = isUpload
      ? Math.max(jsonLimit, Math.ceil((uploadLimit * 4) / 3) + 1024 * 1024)
      : jsonLimit;
  });

  // Host / Origin 守卫要在任何业务路由之前挂：它是第一道也是唯一一道
  // 「这个请求该不该被本机服务受理」的判断。
  mountLocalhostGuard(fastify);
  app.setGlobalPrefix(API_PREFIX);
  // 错误响应必须是 legacy 形状 { error, code, details? }：
  // 前端所有提示读的都是 body.error，换成 Nest 默认的 message 会让每个 toast 变 undefined。
  //
  // 两个过滤器都是 @Catch()（全捕获），Nest 内部会把全局过滤器**倒序**匹配
  // （后注册的先执行），所以顺序就是优先级：
  //   - LegacyShapeExceptionFilter 最后注册、优先级最高，保住现有前端契约；
  //   - ApiExceptionFilter 先注册，给后续把业务异常迁到 ApiError 留好入口，
  //     在迁移完成前不会抢走 HttpError / 未知异常的处理。改动前先跑 e2e：
  //     大量用例断言 body.error 是字符串。
  app.useGlobalFilters(new ApiExceptionFilter(), new LegacyShapeExceptionFilter());
}

export interface AfterInitOptions {
  /** 是否挂 Swagger 文档（测试里通常关掉，省一次文档生成） */
  docs?: boolean;
  /** 是否挂静态托管 */
  serveStatic?: boolean;
  /** 前端产物根目录；不传则按 env / 约定推导 */
  clientDir?: string;
}

/** 必须在 app.init() 之后调用。 */
export function configureAppAfterInit(
  app: NestFastifyApplication,
  options: AfterInitOptions = {},
): void {
  const { docs = true, serveStatic = true, clientDir } = options;

  if (docs) {
    const config = new DocumentBuilder().setTitle('ArchAI Studio API').setVersion(APP_VERSION).build();
    SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  }

  if (serveStatic) {
    mountStatic(app.getHttpAdapter().getInstance(), clientDir ?? resolveClientDir(process.cwd()));
  }
}