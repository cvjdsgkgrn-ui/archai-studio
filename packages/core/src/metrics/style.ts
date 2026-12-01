// 风格打分：六维语义打分，分数只是提示，不是结论。
//
// 这一层只做纯计算：给「文本语料」出分数与证据。
// 读库、调模型、写思维链都在 api 的 service 里（见 packages/api/src/modules/design）。
//
// 维度定义只有这一份：前端 /meta、后端校验、Agent 工具都从这里取。
import { round, clamp } from '../schemas/common.js';
import { STYLE_DIMS, type StyleDimKey } from '../schemas/enums.js';

export interface StyleCase {
  title?: string;
  content?: string;
}

export interface CorpusSource {
  kind: 'brief' | 'site' | 'case';
  label: string;
  text: string;
}

/** 一条打分证据。命名避开 schemas/style.ts 里的 StyleEvidence（那是持久化形状）。 */
export interface StyleScoreEvidence {
  source: string;
  kind: 'brief' | 'site' | 'case';
  keyword: string;
  text: string;
}

/**
 * basis 说明分数从哪来，四档不能混：
 * - keyword：关键词命中，可复现；
 * - ai-text：AI 给分且证据能在原文里核对上；
 * - semantic：AI 给分但没有可核对依据，必须标注；
 * - none：没有线索。
 */
export type StyleBasis = 'keyword' | 'ai-text' | 'semantic' | 'none';

export interface StyleDimScore {
  key: StyleDimKey;
  label: string;
  hits: string[];
  score: number;
  evidence: StyleScoreEvidence[];
  basis: StyleBasis;
}

export interface StyleResult {
  dims: StyleDimScore[];
  leading: string[];
  note: string;
  suggestion?: string;
}

/** 证据统一结构：{ source, kind, keyword, text }。离线走关键词，AI 走模型给的片段但必须能在原文里找到。 */
export function corpusSources({
  brief = '',
  site = '',
  cases = [],
}: { brief?: string; site?: string; cases?: readonly StyleCase[] } = {}): CorpusSource[] {
  return [
    { kind: 'brief' as const, label: '任务书', text: String(brief || '') },
    { kind: 'site' as const, label: '基地', text: String(site || '') },
    ...cases.map((item, index) => ({
      kind: 'case' as const,
      label: String(item.title || `案例 ${index + 1}`).slice(0, 40),
      text: String(item.content || ''),
    })),
  ].filter((source) => source.text.trim());
}

function snippet(text: string, keyword: string, width = 32): string {
  const lower = text.toLowerCase();
  const index = lower.indexOf(String(keyword).toLowerCase());
  if (index < 0) return '';
  const start = Math.max(0, index - width);
  const end = Math.min(text.length, index + String(keyword).length + width);
  const body = text
    .slice(start, end)
    .replace(/\s+/g, ' ')
    .trim();
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

/**
 * 关键词打分（离线路径，可复现）。
 * enabledLabels 为空表示全部维度参与——由调用方从设置里读出来后传进来，
 * core 不读设置（那要 IO）。
 */
export function scoreStyle(
  {
    brief = '',
    site = '',
    cases = [],
  }: { brief?: string; site?: string; cases?: readonly StyleCase[] } = {},
  enabledLabels: readonly string[] = [],
): StyleResult {
  const sources = corpusSources({ brief, site, cases });
  const dims = STYLE_DIMS.filter((d) => !enabledLabels.length || enabledLabels.includes(d.label));
  const rows: StyleDimScore[] = dims.map((d) => {
    const evidence: StyleScoreEvidence[] = [];
    const seen = new Set<string>();
    for (const source of sources) {
      for (const keyword of d.kw) {
        const key = `${source.label}:${keyword}`;
        if (seen.has(key)) continue;
        if (!source.text.toLowerCase().includes(keyword.toLowerCase())) continue;
        seen.add(key);
        evidence.push({
          source: source.label,
          kind: source.kind,
          keyword,
          text: snippet(source.text, keyword),
        });
        if (evidence.length >= 3) break;
      }
      if (evidence.length >= 3) break;
    }
    const hits = [...new Set(evidence.map((item) => item.keyword))];
    return {
      key: d.key,
      label: d.label,
      hits,
      score: Math.min(10, hits.length * 2.4),
      evidence,
      basis: evidence.length ? 'keyword' : 'none',
    };
  });
  const max = Math.max(0, ...rows.map((r) => r.score));
  if (max === 0) {
    return {
      dims: rows.map((r) => ({ ...r, score: 3 })),
      leading: [],
      note: '任务书与案例里没有出现明显的风格线索，先按中性处理；补充材料描述后重新评估会更准。',
    };
  }
  const sorted = [...rows].sort((a, b) => b.score - a.score);
  return {
    dims: sorted,
    leading: sorted
      .filter((r) => r.score === max && r.score >= 4.8)
      .map((r) => r.label)
      .slice(0, 2),
    note: `依据 ${sorted.reduce((s, r) => s + r.evidence.length, 0)} 处文本线索，按关键词命中计分；这是提示而非结论。`,
  };
}

/** 模型返回的形状（只声明用到的部分）。 */
export interface AiStylePayload {
  dims?: Record<string, number | { score?: number; evidence?: { source?: string; text?: string }[] }>;
  leading?: string[];
  suggestion?: string;
}

/**
 * 把模型的结构化输出翻译成维度分数。
 * 硬规则：**只采信能在原文里找到的证据片段**，模型编的句子一律丢掉；
 * 没有可核对依据的维度标 semantic，不许混进 ai-text。
 */
export function styleFromAi(
  payload: AiStylePayload | null,
  corpus: readonly CorpusSource[],
  enabledLabels: readonly string[] = [],
): StyleResult | null {
  if (!payload?.dims) return null;
  const dims = STYLE_DIMS.filter((d) => !enabledLabels.length || enabledLabels.includes(d.label));
  const rows: StyleDimScore[] = dims
    .map((d) => {
      const raw = payload.dims?.[d.label];
      const score = round(
        clamp(Number(typeof raw === 'number' ? raw : raw?.score) || 0, 0, 10),
        1,
      );
      const claimed = Array.isArray((raw as { evidence?: unknown })?.evidence)
        ? ((raw as { evidence: { source?: string; text?: string }[] }).evidence)
        : [];
      const evidence: StyleScoreEvidence[] = [];
      for (const item of claimed) {
        const text = String(item?.text || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80);
        if (!text) continue;
        // 只采信能在原文里找到的片段；模型编的句子一律丢掉。
        const hit =
          corpus.find((source) => source.text.includes(text)) ||
          corpus.find(
            (source) => source.label === String(item?.source || '') && source.text.includes(text),
          );
        if (!hit) continue;
        evidence.push({ source: hit.label, kind: hit.kind, keyword: '', text });
        if (evidence.length >= 2) break;
      }
      return {
        key: d.key,
        label: d.label,
        hits: [],
        score,
        evidence,
        basis: evidence.length ? ('ai-text' as const) : ('semantic' as const),
      };
    })
    .sort((a, b) => b.score - a.score);
  const semantic = rows.filter((row) => row.basis === 'semantic').length;
  return {
    dims: rows,
    leading: Array.isArray(payload.leading)
      ? payload.leading.filter((l) => dims.some((d) => d.label === l)).slice(0, 2)
      : [],
    suggestion: String(payload.suggestion || '').slice(0, 300),
    note: semantic
      ? `由 AI 按语义评分；其中 ${semantic} 个维度没有可核对的原文依据，已标注「由模型按语义判断」。`
      : '由 AI 按语义评分，证据片段已与任务书/基地/案例原文核对。',
  };
}

/** 离线建议：没有可用的模型时给一条能直接动手的方向。 */
export function offlineSuggestion(leading: readonly string[]): string {
  if (!leading.length) return '先用一张材料板和一组体量草图确定主调，再讨论细节。';
  return `围绕「${leading.join('、')}」先做两组对照：一组用材料与构造表达，一组用体量与开口表达；对比后再决定哪条更值得深化。`;
}
