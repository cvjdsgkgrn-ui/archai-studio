import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Button } from '../../../components/Button.js';
import { Textarea } from '../../../components/Field.js';
import { IconClose, IconUpload } from '../../../components/Icons.js';
import {
  FORMAT_BY_ID,
  parseRequirementsText,
  type ParsedRequirementsResult,
} from './brief-spec.js';

export interface BriefImportModalProps {
  open: boolean;
  onClose: () => void;
  onApply: (parsed: ParsedRequirementsResult, rawText: string, mode: 'replace' | 'merge') => void;
}

const SAMPLE_ROUGH =
  '想把基地上的老厂房改造成城市更新复合空间：保留红砖烟囱做广场地标，植入独立书店咖啡 220㎡、文创工作室 4间 每间80㎡、公共展厅 380㎡，再配 8间 精品民宿客房 每间40㎡，总建面约 1800㎡，限高 16m。';

export function BriefImportModal({ open, onClose, onApply }: BriefImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsed = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseRequirementsText(rawText);
  }, [rawText]);

  if (!open) return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileError(null);
    if (file.size > 2 * 1024 * 1024) {
      setFileError('文件超过 2 MB，请先节选设计要求正文再导入。');
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        setFileError('文件内容为空，请检查后重试。');
        return;
      }
      setRawText(text.slice(0, 12000));
    } catch {
      setFileError('读取文件失败，请直接复制文本粘贴到下方。');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="导入设计要求与智能拆解"
    >
      <div className="flex w-full max-w-[660px] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line bg-surface-2/70 px-4 py-3">
          <div>
            <h2 className="text-[13.5px] font-semibold text-ink">导入设计要求 / 粘贴文本拆解</h2>
            <p className="text-[11px] text-muted">
              支持直接粘贴甲方任务书、上传文本文件，或只写一句大概想法先生成初始房间草案，后面再慢慢完善
            </p>
          </div>
          <Button size="sm" variant="ghost" aria-label="关闭导入弹窗" onClick={onClose}>
            <IconClose size={14} />
          </Button>
        </div>

        <div className="grid gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.markdown,.csv,.json,text/plain,text/markdown"
                className="hidden"
                onChange={(e) => void handleFileChange(e)}
              />
              <Button size="sm" onClick={() => fileInputRef.current?.click()}>
                <IconUpload size={13} />
                <span>选择本地文本（TXT / MD / CSV）</span>
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRawText(SAMPLE_ROUGH)}>
                填入多业态示例
              </Button>
            </div>
            {rawText ? (
              <Button size="sm" variant="ghost" onClick={() => setRawText('')}>
                清空
              </Button>
            ) : null}
          </div>

          {fileError ? (
            <p className="rounded-md bg-warning-soft/60 px-2.5 py-1.5 text-[11px] text-warning">
              {fileError}
            </p>
          ) : null}

          <Textarea
            rows={6}
            aria-label="粘贴设计要求文本"
            placeholder="例如：想做一个城市更新老厂房改造，结合书店咖啡与文创办公；或直接粘贴甲方任务书（如：主展厅 400㎡、工作室 4间 每间80㎡、限高 18m）…"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
          />

          {parsed ? (
            <div className="grid gap-2 rounded-lg border border-line bg-surface-2/60 p-3 text-[11.5px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-ink">
                  实时解析预览 · 识别到 {parsed.formats.length} 类业态 / {parsed.rooms.length} 项空间
                </span>
                {parsed.usedTemplateFallback ? (
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] text-accent">
                    按粗略想法自动补全初始房间草案，导入后可逐项微调
                  </span>
                ) : null}
              </div>

              {parsed.formats.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted">业态标签：</span>
                  {parsed.formats.map((id) => (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[10.5px] text-ink"
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: FORMAT_BY_ID[id]?.color ?? '#64748b' }}
                      />
                      {FORMAT_BY_ID[id]?.label ?? id}
                    </span>
                  ))}
                </div>
              ) : null}

              {parsed.rooms.length > 0 ? (
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-auto">
                  {parsed.rooms.map((r) => (
                    <span
                      key={r.id}
                      className="rounded-md border border-line bg-surface px-2 py-0.5 text-[10.5px] text-ink"
                    >
                      {r.name}{' '}
                      <span className="num text-muted">
                        {r.count > 1 ? `${r.count}间×${r.unitArea}㎡` : `${r.unitArea}㎡`}
                      </span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-muted">
                  未检测到具体房间或业态关键词，导入后将作为设计定位草稿写入任务书，可再叠加模板完善。
                </p>
              )}

              {Object.values(parsed.constraints).some((v) => v !== null && v !== undefined) ? (
                <div className="flex flex-wrap gap-2 text-[10.5px] text-muted">
                  <span>规划指标：</span>
                  {parsed.constraints.targetGfa ? <span>总建面 {parsed.constraints.targetGfa}㎡</span> : null}
                  {parsed.constraints.maxFar ? <span>容积率 ≤ {parsed.constraints.maxFar}</span> : null}
                  {parsed.constraints.maxCoverage ? <span>密度 ≤ {parsed.constraints.maxCoverage}%</span> : null}
                  {parsed.constraints.maxHeight ? <span>限高 {parsed.constraints.maxHeight}m</span> : null}
                  {parsed.constraints.basementFloors ? <span>地下 {parsed.constraints.basementFloors} 层</span> : null}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
            <Button size="sm" variant="ghost" onClick={onClose}>
              取消
            </Button>
            <Button
              size="sm"
              disabled={!parsed}
              onClick={() => {
                if (!parsed) return;
                onApply(parsed, rawText, 'merge');
                setRawText('');
                onClose();
              }}
            >
              叠加合并到当前清单
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!parsed}
              onClick={() => {
                if (!parsed) return;
                onApply(parsed, rawText, 'replace');
                setRawText('');
                onClose();
              }}
            >
              替换为新任务书清单
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
