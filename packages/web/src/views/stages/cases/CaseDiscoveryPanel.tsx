import { useEffect, useMemo, useState } from 'react';
import { Button } from '../../../components/Button.js';
import { Input, Label } from '../../../components/Field.js';
import {
  adoptCasesApi,
  discoverCasesApi,
  fileUrl,
  type CaseDiscoveryCandidate,
  type DiscoverySourceId,
  type SourceCrawlStatus,
} from '../../../lib/api.js';
import type { Project } from '../../../lib/types.js';
import {
  extractCaseKeywords,
  translateZhKeywordToEn,
  type BilingualKeyword,
} from './case-workbench.js';

export interface CaseDiscoveryPanelProps {
  projectId: number;
  project?: Project | null;
  onAdopted: (count: number, skipped: number) => void;
  onStylePromptToAgent: (prompt: string) => void;
}

const SOURCE_OPTIONS: { id: DiscoverySourceId; label: string; tag: string }[] = [
  { id: 'archdaily-cn', label: 'ArchDaily 中文', tag: '中' },
  { id: 'archdaily-en', label: 'ArchDaily 国际', tag: 'EN' },
  { id: 'gooood', label: '谷德 gooood', tag: '中' },
  { id: 'dezeen', label: 'Dezeen', tag: 'EN' },
  { id: 'architizer', label: 'Architizer', tag: 'EN' },
  { id: 'builtin', label: '内置建筑原型库', tag: '离线' },
];

const KEYWORD_SOURCE_LABEL: Record<BilingualKeyword['source'], string> = {
  site: '场地',
  brief: '任务书',
  innovation: '创新',
  custom: '自填',
};

export function CaseDiscoveryPanel({
  projectId,
  project,
  onAdopted,
  onStylePromptToAgent,
}: CaseDiscoveryPanelProps) {
  const inheritedKeywords = useMemo(() => extractCaseKeywords(project), [project]);
  const [keywords, setKeywords] = useState<BilingualKeyword[]>(inheritedKeywords);
  const [customKw, setCustomKw] = useState('');
  const [stylePrompt, setStylePrompt] = useState('');
  const [sources, setSources] = useState<DiscoverySourceId[]>([
    'archdaily-cn',
    'gooood',
    'builtin',
  ]);
  const [customUrlsText, setCustomUrlsText] = useState('');
  const [searching, setSearching] = useState(false);
  const [adopting, setAdopting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<CaseDiscoveryCandidate[]>([]);
  const [sourceStatuses, setSourceStatuses] = useState<SourceCrawlStatus[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [brokenCovers, setBrokenCovers] = useState<Set<string>>(new Set());

  useEffect(() => {
    setKeywords((prev) => {
      const customOnly = prev.filter((k) => k.source === 'custom');
      return [...inheritedKeywords, ...customOnly];
    });
  }, [inheritedKeywords]);

  const activeKeywords = keywords.filter((k) => k.selected);

  const toggleKeyword = (id: string) => {
    setKeywords((prev) =>
      prev.map((k) => (k.id === id ? { ...k, selected: !k.selected } : k)),
    );
  };

  const addCustomKeyword = () => {
    const clean = customKw.trim();
    if (!clean) return;
    setKeywords((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        zh: clean,
        en: translateZhKeywordToEn(clean),
        source: 'custom',
        selected: true,
      },
    ]);
    setCustomKw('');
  };

  const toggleSource = (id: DiscoverySourceId) => {
    setSources((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id],
    );
  };

  const runDiscovery = async () => {
    setError(null);
    setSearching(true);
    setBrokenCovers(new Set());
    try {
      const customUrls = customUrlsText
        .split(/[\n,;，；]+/)
        .map((s) => s.trim())
        .filter((s) => /^https?:\/\//i.test(s));
      const res = await discoverCasesApi(projectId, {
        keywordsZh: activeKeywords.map((k) => k.zh),
        keywordsEn: activeKeywords.map((k) => k.en),
        stylePrompt: stylePrompt.trim(),
        sources: sources.length > 0 ? sources : ['builtin'],
        customUrls,
      });
      setCandidates(res.candidates);
      setSourceStatuses(res.sourceStatuses);
      // 默认预选前 2 个尚未采纳的高分候选，方便用户直接微调
      const preselected = res.candidates
        .filter((c) => !c.alreadyAdopted)
        .slice(0, 2)
        .map((c) => c.id);
      setSelectedIds(new Set(preselected));
    } catch (err) {
      setError(err instanceof Error ? err.message : '案例抓取与初筛失败，请稍后重试');
    } finally {
      setSearching(false);
    }
  };

  const toggleSelectCandidate = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const adoptSelected = async () => {
    const picked = candidates.filter((c) => selectedIds.has(c.id) && !c.alreadyAdopted);
    if (picked.length === 0) return;
    setAdopting(true);
    setError(null);
    try {
      const res = await adoptCasesApi(projectId, picked);
      const adoptedKeys = new Set(picked.map((p) => p.id));
      setCandidates((prev) =>
        prev.map((c) => (adoptedKeys.has(c.id) ? { ...c, alreadyAdopted: true } : c)),
      );
      setSelectedIds(new Set());
      onAdopted(res.adopted.length, res.skipped);
    } catch (err) {
      setError(err instanceof Error ? err.message : '采纳入库失败');
    } finally {
      setAdopting(false);
    }
  };

  const selectableCount = candidates.filter((c) => selectedIds.has(c.id) && !c.alreadyAdopted).length;

  return (
    <div className="grid gap-3.5">
      {/* 01 · 上游承接双语关键词 */}
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label hint="自动承接阶段 1 场地与阶段 2 任务书，点击可勾选/取消，英文站将自动匹配对应专业词">
            双语检索关键词
          </Label>
          <span className="text-[11px] text-muted">
            已选 <strong className="num text-ink">{activeKeywords.length}</strong> 个
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {keywords.map((kw) => (
            <button
              key={kw.id}
              type="button"
              onClick={() => toggleKeyword(kw.id)}
              className={
                kw.selected
                  ? 'inline-flex items-center gap-1 rounded-full border border-accent/60 bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent-strong transition-colors'
                  : 'inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-muted transition-colors hover:border-line-strong hover:text-ink'
              }
            >
              <span className="text-[9.5px] opacity-70">[{KEYWORD_SOURCE_LABEL[kw.source]}]</span>
              <span>{kw.zh}</span>
              <span className="text-[10px] opacity-65">· {kw.en}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Input
            value={customKw}
            onChange={(e) => setCustomKw(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCustomKeyword();
              }
            }}
            placeholder="补充自定义关键词（如：清水混凝土、退台、水岸广场）…"
            className="max-w-xs"
          />
          <Button size="sm" variant="ghost" onClick={addCustomKeyword} disabled={!customKw.trim()}>
            + 添加关键词
          </Button>
        </div>
      </div>

      {/* 02 · 目标来源与风格意象 */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label hint="可多选；被反爬拦截的站点会提供一键浏览器直达链接">目标案例来源</Label>
          <div className="flex flex-wrap gap-1.5">
            {SOURCE_OPTIONS.map((opt) => {
              const checked = sources.includes(opt.id);
              return (
                <label
                  key={opt.id}
                  className={
                    checked
                      ? 'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-accent/60 bg-accent-soft/70 px-2.5 py-1 text-[11px] font-medium text-accent-strong'
                      : 'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] text-muted hover:border-line-strong'
                  }
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSource(opt.id)}
                    className="accent-accent"
                  />
                  <span>{opt.label}</span>
                  <span className="rounded bg-surface/80 px-1 text-[9.5px] text-faint">{opt.tag}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="grid gap-1.5">
          <Label hint="可选，描述想要的空间气质/立面感觉，参与初筛打分或交给 AI 推荐">
            向 AI 描述想要的风格 / 意象
          </Label>
          <div className="flex gap-1.5">
            <Input
              value={stylePrompt}
              onChange={(e) => setStylePrompt(e.target.value)}
              placeholder="例：克制低干预、红砖与木构结合、首层完全向市民开放"
            />
            <Button
              size="sm"
              variant="ghost"
              disabled={!stylePrompt.trim()}
              onClick={() => onStylePromptToAgent(stylePrompt.trim())}
            >
              问 AI
            </Button>
          </div>
        </div>
      </div>

      {/* 自定义站点/网址输入 */}
      <div className="grid gap-1.5">
        <Label hint="可选，粘贴 1–5 个自定义案例网址（换行或逗号分隔），直接提取主图与正文进入初筛池">
          自定义站点 / 指定网址
        </Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={customUrlsText}
            onChange={(e) => setCustomUrlsText(e.target.value)}
            placeholder="https://…（支持粘贴 ArchDaily / 谷德 / 任意公开建筑文章页）"
            className="flex-1"
          />
          <Button
            size="sm"
            variant="primary"
            disabled={searching}
            onClick={() => void runDiscovery()}
          >
            {searching ? '抓取与初筛中…' : 'AI 抓取并初筛候选'}
          </Button>
        </div>
      </div>

      {error ? (
        <p className="rounded-md bg-warning-soft/60 px-2.5 py-1.5 text-[11px] text-warning">
          {error}
        </p>
      ) : null}

      {/* 03 · 抓取状态与浏览器直达条 */}
      {sourceStatuses.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[11px]">
          {sourceStatuses.map((st) => (
            <div key={st.sourceId} className="flex flex-wrap items-center gap-1.5">
              <span
                className={
                  st.status === 'ok'
                    ? 'rounded-full bg-accent-soft px-2 py-0.5 font-medium text-accent-strong'
                    : 'rounded-full bg-warning-soft/70 px-2 py-0.5 font-medium text-warning'
                }
              >
                {st.label} · {st.status === 'ok' ? `${st.count} 条` : '受限/无静态结果'}
              </span>
              {st.browserUrl ? (
                <a
                  href={st.browserUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[10.5px] text-accent underline underline-offset-2 hover:text-accent-strong"
                >
                  浏览器打开检索 ↗
                </a>
              ) : null}
              {st.message ? <span className="text-[10.5px] text-muted">{st.message}</span> : null}
            </div>
          ))}
        </div>
      ) : null}

      {/* 04 · 候选初筛池（临时态，勾选后正式采纳入库） */}
      {candidates.length > 0 ? (
        <div className="grid gap-2.5 rounded-xl border border-line bg-surface-2/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-ink">
                候选初筛池（共 {candidates.length} 条 · 未污染正式案例库）
              </h3>
              <p className="text-[11px] text-muted">
                已按场地与任务书关键词初筛排序，勾选满意的案例后点「采纳所选」正式入库
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setCandidates([]);
                  setSourceStatuses([]);
                  setSelectedIds(new Set());
                }}
              >
                清空候选池
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={selectableCount === 0 || adopting}
                onClick={() => void adoptSelected()}
              >
                {adopting ? '采纳入库中…' : `采纳所选进入案例库（${selectableCount}）`}
              </Button>
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {candidates.map((cand) => {
              const checked = selectedIds.has(cand.id);
              const coverSrc =
                cand.coverUrl && !brokenCovers.has(cand.id)
                  ? cand.coverUrl.startsWith('/api/')
                    ? cand.coverUrl
                    : fileUrl.caseImageProxy(cand.coverUrl)
                  : '';

              return (
                <label
                  key={cand.id}
                  className={
                    cand.alreadyAdopted
                      ? 'flex flex-col justify-between gap-2 rounded-lg border border-line bg-surface/60 p-3 opacity-75'
                      : checked
                        ? 'flex cursor-pointer flex-col justify-between gap-2 rounded-lg border border-accent bg-surface p-3 shadow-sm'
                        : 'flex cursor-pointer flex-col justify-between gap-2 rounded-lg border border-line bg-surface p-3 hover:border-line-strong'
                  }
                >
                  <div className="grid gap-2">
                    {coverSrc ? (
                      <div className="aspect-[16/9] w-full overflow-hidden rounded-md border border-line bg-surface-2">
                        <img
                          src={coverSrc}
                          alt={cand.title}
                          loading="lazy"
                          className="h-full w-full object-cover"
                          onError={() =>
                            setBrokenCovers((prev) => new Set(prev).add(cand.id))
                          }
                        />
                      </div>
                    ) : null}

                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          disabled={cand.alreadyAdopted}
                          checked={checked}
                          onChange={() => toggleSelectCandidate(cand.id)}
                          className="mt-0.5 accent-accent"
                        />
                        <div className="grid gap-0.5">
                          <span className="text-xs font-semibold text-ink">{cand.title}</span>
                          <span className="text-[10.5px] text-faint">
                            {cand.source}
                            {cand.location ? ` · ${cand.location}` : ''}
                            {cand.area ? ` · ${cand.area}` : ''}
                          </span>
                        </div>
                      </div>
                      <span className="num shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] font-semibold text-accent-strong">
                        {cand.alreadyAdopted ? '已入库' : `${cand.score}% 匹配`}
                      </span>
                    </div>

                    <p className="line-clamp-2 text-[11px] leading-relaxed text-muted">
                      {cand.summary}
                    </p>
                    <p className="rounded bg-surface-2/80 px-2 py-1 text-[10.5px] text-ink">
                      初筛理由：{cand.matchReason}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 text-[10.5px] text-muted">
                    <span>
                      外形：{cand.categoryShape} · 功能：{cand.categoryFunction}
                    </span>
                    {cand.url ? (
                      <a
                        href={cand.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-accent underline underline-offset-2"
                      >
                        原链接 ↗
                      </a>
                    ) : null}
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
