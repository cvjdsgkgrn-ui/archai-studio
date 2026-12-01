import { describe, expect, it } from 'vitest';
import { parseToolCall, summarizeStep } from '../../packages/api/src/modules/agent/agent.runner.js';

describe('工具调用解析', () => {
  it('裸 JSON 调用', () => {
    expect(parseToolCall('{"tool":"get_project","args":{"projectId":1}}')).toEqual({
      tool: 'get_project',
      args: { projectId: 1 },
    });
  });

  it('围栏里的调用', () => {
    const text = '好的，我先读项目。\n\u0060\u0060\u0060json\n{"tool":"list_projects","args":{}}\n\u0060\u0060\u0060';
    expect(parseToolCall(text)).toEqual({ tool: 'list_projects', args: {} });
  });

  it('前后带话的调用', () => {
    expect(parseToolCall('我需要先看看 {"tool":"list_projects","args":{}} 然后再决定')).toEqual({
      tool: 'list_projects',
      args: {},
    });
  });

  it('args 缺失时给空对象（不是 undefined）', () => {
    expect(parseToolCall('{"tool":"list_projects"}')).toEqual({ tool: 'list_projects', args: {} });
  });

  it('args 是数组时给空对象（数组不是合法参数包）', () => {
    expect(parseToolCall('{"tool":"list_projects","args":[1,2]}')).toEqual({
      tool: 'list_projects',
      args: {},
    });
  });

  it('不存在的工具名不被当成本次调用（让模型走正常答复）', () => {
    expect(parseToolCall('{"tool":"drop_table","args":{}}')).toBeNull();
  });

  it('普通中文答复不算调用', () => {
    expect(parseToolCall('这个项目还需要补充任务书。')).toBeNull();
  });

  it('空输入返回 null', () => {
    expect(parseToolCall('')).toBeNull();
    expect(parseToolCall('   ')).toBeNull();
  });
});

describe('步骤摘要', () => {
  const base = { round: 1, tool: 'x', args: {} };

  it('被闸门拦下的步标成「已拦下」而不是普通失败', () => {
    const text = summarizeStep({
      ...base,
      ok: false,
      blocked: true,
      result: { error: '「save_zoning」会写库，当前是只读模式' },
    });
    expect(text).toContain('已拦下');
    expect(text).not.toBe('失败');
  });

  it('计算未保存时明说未保存', () => {
    expect(summarizeStep({ ...base, ok: true, result: { saved: false, zones: [1, 2, 3] } })).toBe('算得 3 个（未保存）');
  });

  it('分区返回值摘要带面积', () => {
    const text = summarizeStep({ ...base, ok: true, result: { zoningId: 7, zones: [{}, {}], site: { area: 2400 } } });
    expect(text).toContain('分区 7');
    expect(text).toContain('2400');
  });

  it('体块返回值摘要带块数', () => {
    expect(summarizeStep({ ...base, ok: true, result: { massingId: 3, blocks: [{}, {}] } })).toBe('体块 3，2 块');
  });

  it('导出清单摘要带格式数', () => {
    const text = summarizeStep({ ...base, ok: true, result: { formats: [{}, {}, {}, {}] } });
    expect(text).toBe('4 种格式');
  });

  it('失败时返回错误原文', () => {
    expect(summarizeStep({ ...base, ok: false, result: { error: '项目不存在' } })).toBe('项目不存在');
  });

  it('null 结果不崩', () => {
    expect(summarizeStep({ ...base, ok: true, result: null })).toBe('空');
  });
});
