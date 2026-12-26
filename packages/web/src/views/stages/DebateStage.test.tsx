import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeAgentOpen } from '../../lib/agent-stage-prompts.js';
import { DebateStage } from './DebateStage.js';

const createMutate = vi.fn();
const postMessageMutate = vi.fn();
const updateDebateMutate = vi.fn();

vi.mock('../../lib/queries.js', () => ({
  useProject: () => ({
    data: {
      id: 4,
      name: '工业遗址更新中心',
      brief: '',
      site: '保留老厂房结构柱网',
      site_data: {
        brief_spec: {
          programs: [{ name: '美术展厅' }, { name: '咖啡书店' }],
          innovations: ['首层全开放市民客厅'],
        },
      },
      archived: 0,
      created_at: null,
      updated_at: null,
    },
    isPending: false,
    error: null,
  }),
  useSite: () => ({
    data: { area: 4200, boundary: [] },
    isPending: false,
    error: null,
  }),
  useCases: () => ({
    data: [
      {
        id: 11,
        project_id: 4,
        title: '景德镇御窑博物馆',
        url: '',
        source: '内置原型库',
        content: '',
        note: '',
        tags: [],
        category_shape: '院落围合',
        category_function: '中庭串联',
        image_count: 0,
        created_at: '2026-12-22T08:00:00Z',
      },
    ],
    isPending: false,
    error: null,
  }),
  useDebates: () => ({
    data: [
      {
        id: 1,
        project_id: 4,
        direction: '把中庭作为公共组织核心',
        mode: 'single',
        roles: [
          { id: 'architect', name: '主创建筑师', dimension: '空间组织', persona: '空间原型', weight: 4 },
          { id: 'cost', name: '结构与造价师', dimension: '经济性', persona: '建安成本', weight: 3 },
        ],
        rounds: [
          {
            dimension: '空间组织',
            roleId: 'architect',
            roleName: '主创建筑师',
            pro: '增强流线可达性与采光',
            con: '占用核心有效面积',
            stance: 'support',
            weight: 4,
          },
          {
            dimension: '经济性',
            roleId: 'cost',
            roleName: '结构与造价师',
            pro: '利于后期公共活动运营',
            con: '空调能耗略增',
            stance: 'neutral',
            weight: 3,
          },
        ],
        groupMessages: [],
        privateMessages: [],
        decision: {
          locked: false,
          chosenOption: '',
          spacePrinciples: ['采用偏心小中庭兼顾采光与得房率'],
          hardConstraints: [],
          openRisks: [],
        },
        resolution: '采用偏心小中庭兼顾采光与得房率。',
        confidence: 0.82,
        model: 'gpt-4o',
        case_ids: [11],
        created_at: '2026-12-22T08:00:00Z',
      },
    ],
    isPending: false,
    error: null,
  }),
  useCreateDebate: () => ({ mutate: createMutate, isPending: false, error: null }),
  usePostDebateMessage: () => ({ mutate: postMessageMutate, isPending: false, error: null }),
  useUpdateDebate: () => ({ mutate: updateDebateMutate, isPending: false, error: null }),
  useDeleteDebate: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DebateStage', () => {
  it('展示多维辩论结论、置信度与 1~5 权重，并支持按 Enter 发起新辩论', () => {
    render(<DebateStage projectId={4} />);

    expect(screen.getByText('把中庭作为公共组织核心')).toBeInTheDocument();
    expect(screen.getByText('采用偏心小中庭兼顾采光与得房率。')).toBeInTheDocument();
    expect(screen.getByText('82%')).toBeInTheDocument();
    expect(screen.getByText('支持 1')).toBeInTheDocument();
    expect(screen.getByText('权重 4/5')).toBeInTheDocument();

    const input = screen.getByLabelText('辩论方向');
    fireEvent.change(input, { target: { value: '沿河退台形成观景平台' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(createMutate).toHaveBeenCalledWith(
      { direction: '沿河退台形成观景平台' },
      expect.any(Object),
    );
  });

  it('支持自定义角色、群聊与强制通用中立人设私聊自由切换，以及一键锁定决策单', () => {
    render(<DebateStage projectId={4} />);

    // 1. 展开评委席并新增自定义角色
    fireEvent.click(screen.getByRole('button', { name: /评委与自定义角色/ }));
    fireEvent.click(screen.getByRole('button', { name: '+ 自定义角色' }));
    fireEvent.change(screen.getByLabelText('自定义角色名称'), { target: { value: '古建保护专家' } });
    fireEvent.change(screen.getByLabelText('自定义评审维度'), { target: { value: '历史风貌' } });
    fireEvent.click(screen.getByRole('button', { name: '加入评委席' }));
    expect(screen.getByText('古建保护专家')).toBeInTheDocument();

    // 2. 切换到群聊 / 私聊，并测试群聊发言 + 私聊（锁定通用中立人设）
    fireEvent.click(screen.getByRole('button', { name: /群聊 \/ 私聊/ }));
    fireEvent.change(screen.getByLabelText('在辩论群聊中发言'), {
      target: { value: '原厂房柱网保留，造价风险可控' },
    });
    fireEvent.click(screen.getByRole('button', { name: '群聊发言' }));
    expect(postMessageMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 1,
        channel: 'group',
        content: '原厂房柱网保留，造价风险可控',
      }),
      expect.any(Object),
    );

    fireEvent.click(screen.getByRole('button', { name: /通用顾问私聊/ }));
    expect(screen.getByText('通用总控人设 · 中立防偏颇')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('向通用顾问私聊提问'), {
      target: { value: '帮我客观权衡一下得房率与公共性' },
    });
    fireEvent.click(screen.getByRole('button', { name: '私聊发送' }));
    expect(postMessageMutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: 1,
        channel: 'private',
        content: '帮我客观权衡一下得房率与公共性',
        targetRoleId: undefined,
      }),
      expect.any(Object),
    );

    // 3. 锁定设计决策单并同步至阶段 5
    fireEvent.click(screen.getByRole('button', { name: '编辑并锁定决策单 →' }));
    fireEvent.click(screen.getByRole('button', { name: '锁定决策单并同步至阶段 5' }));
    expect(updateDebateMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 1,
        patch: expect.objectContaining({
          syncToProject: true,
          decision: expect.objectContaining({ locked: true }),
        }),
      }),
      expect.any(Object),
    );
  });

  it('支持快速议题预填及一键唤起 Agent 提炼分歧或落到方案', () => {
    const onOpen = vi.fn();
    const unsubscribe = subscribeAgentOpen(onOpen);
    try {
      render(<DebateStage projectId={4} />);

      fireEvent.click(screen.getByRole('button', { name: '以中心中庭组织公共流线' }));
      expect(screen.getByLabelText('辩论方向')).toHaveValue('以中心中庭组织公共流线');

      fireEvent.click(screen.getByRole('button', { name: '让 Agent 提炼分歧' }));
      expect(onOpen).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('多维辩论'),
        }),
      );

      fireEvent.click(screen.getByRole('button', { name: '让 Agent 落到方案 →' }));
      expect(onOpen).toHaveBeenLastCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('采用偏心小中庭兼顾采光与得房率'),
        }),
      );
    } finally {
      unsubscribe();
    }
  });
});
