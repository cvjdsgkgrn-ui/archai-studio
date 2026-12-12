import { beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { DeepenController } from '../../packages/api/src/modules/deepen/deepen.controller.js';

/**
 * DeepenController 的控制器层测试。
 *
 * 控制器目前是占位接线（源码注释自述「尚未接线」）：不读库、不依赖其它
 * provider，路由形状先定死。所以这里不起 HTTP 适配器，直接从测试容器里
 * 取控制器实例调方法 —— 断言的是契约字段，不是 Fastify 的报文封装。
 *
 * 注意：`new DeepenController()` 也能跑，但走 DI 容器才能在上线接线之后
 * 仍由容器注入依赖，测试不会因为补了构造参数就整体失效。
 */

describe('DeepenController', () => {
  let controller: DeepenController;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [DeepenController] }).compile();
    controller = moduleRef.get(DeepenController);
  });

  it('read() · GET projects/:id/deepen 返回 ok:true，projectId 与入参一致', () => {
    const projectId = 42;
    const res = controller.read(projectId);

    expect(res.ok).toBe(true);
    expect(res.projectId).toBe(projectId);
  });

  it('markdown() · GET projects/:id/deepen/markdown 返回非空字符串', () => {
    const text = controller.markdown(42);

    expect(typeof text).toBe('string');
    expect(text.trim().length).toBeGreaterThan(0);
  });
});
