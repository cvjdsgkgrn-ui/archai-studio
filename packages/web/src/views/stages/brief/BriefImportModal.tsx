import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent } from 'react';
import { Button } from '../../../components/Button.js';
import { Textarea } from '../../../components/Field.js';
import { IconClose, IconUpload } from '../../../components/Icons.js';
import {
  extractBriefFile,
  type BriefExtractEngine,
} from '../../../lib/api.js';
import { renderPdfPage } from '../../../lib/pdf.js';
import {
  FORMAT_BY_ID,
  parseRequirementsText,
  type ParsedRequirementsResult,
} from './brief-spec.js';

export interface BriefImportModalProps {
  projectId: number;
  open: boolean;
  onClose: () => void;
  onApply: (parsed: ParsedRequirementsResult, rawText: string, mode: 'replace' | 'merge') => void;
}

const SAMPLE_ROUGH =
  '想把基地上的老厂房改造成城市更新复合空间：保留红砖烟囱做广场地标，植入独立书店咖啡 220㎡、文创工作室 4间 每间80㎡、公共展厅 380㎡，再配 8间 精品民宿客房 每间40㎡，总建面约 1800㎡，限高 16m。';

const ENGINE_LABELS: Record<BriefExtractEngine, string> = {
  'plain-text': '纯文本导入',
  'pdf-text': 'PDF 文字层抽取',
  'pdf-scan': '扫描件 PDF 逐页 OCR',
  'docx-xml': 'Word (DOCX) 解析',
  'vision-ai': '多模态视觉 OCR',
  tesseract: '本机 Tesseract OCR',
};

const TEXT_FILE_RE = /\.(txt|md|markdown|csv|json)$/i;
const PDF_FILE_RE = /\.pdf$/i;
const IMAGE_FILE_RE = /\.(png|jpe?g|webp|gif)$/i;

export function BriefImportModal({
  projectId,
  open,
  onClose,
  onApply,
}: BriefImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [engineBadge, setEngineBadge] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsed = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseRequirementsText(rawText);
  }, [rawText]);

  if (!open) return null;

  const processFile = async (file: File) => {
    setFileError(null);
    setStatusNote(null);
    setEngineBadge(null);

    if (file.size > 20 * 1024 * 1024) {
      setFileError('文件超过 20 MB，请先拆分或压缩后再导入。');
      return;
    }

    // 纯文本类直接本地读取，零延迟
    if (TEXT_FILE_RE.test(file.name) || file.type.startsWith('text/')) {
      try {
        const text = await file.text();
        if (!text.trim()) {
          setFileError('文件内容为空，请检查后重试。');
          return;
        }
        setRawText(text.slice(0, 16000));
        setEngineBadge(ENGINE_LABELS['plain-text']);
      } catch {
        setFileError('读取文本文件失败，请直接复制文本粘贴到下方。');
      }
      return;
    }

    // PDF / DOCX / 图片走后端文档抽取与 OCR 接口
    setExtracting(true);
    setStatusNote(
      IMAGE_FILE_RE.test(file.name) || file.type.startsWith('image/')
        ? `正在对「${file.name}」执行图片文字识别（OCR）…`
        : `正在解析「${file.name}」文档正文…`,
    );

    try {
      const res = await extractBriefFile(projectId, file, {
        name: file.name,
        hint: '建筑设计任务书、功能房间数量与面积、规划控制指标与设计要求',
      });

      // 扫描件 PDF（无内置文字层）：在浏览器渲染前 3 页成 PNG，逐页调用后端 OCR
      if (res.needsPageOcr && (PDF_FILE_RE.test(file.name) || file.type === 'application/pdf')) {
        setStatusNote('检测到扫描件 PDF，正在渲染页面并逐页执行文字识别（最多前 3 页）…');
        const pageTexts: string[] = [];
        let lastEngine: BriefExtractEngine = 'pdf-scan';
        let lastModel: string | undefined;

        const first = await renderPdfPage(file, 1, 2048);
        const totalPages = Math.min(first.pageCount, 3);

        for (let p = 1; p <= totalPages; p += 1) {
          setStatusNote(`正在对扫描件 PDF 第 ${p}/${totalPages} 页执行文字识别…`);
          const rendered = p === 1 ? first : await renderPdfPage(file, p, 2048);
          const pageRes = await extractBriefFile(projectId, rendered.blob, {
            name: `${file.name.replace(/\.pdf$/i, '')}-p${p}.png`,
            hint: `扫描件任务书第 ${p} 页，提取全部文字、房间面积表与指标`,
          });
          if (pageRes.text.trim()) {
            pageTexts.push(
              totalPages > 1 ? `--- 第 ${p} 页 ---\n${pageRes.text.trim()}` : pageRes.text.trim(),
            );
          }
          lastEngine = pageRes.engine;
          lastModel = pageRes.model ?? lastModel;
        }

        const combined = pageTexts.join('\n\n').trim();
        if (!combined) {
          setFileError('扫描件 PDF 未能识别出有效文字，请确认图片清晰度或改贴文字。');
          return;
        }
        setRawText(combined.slice(0, 20000));
        setEngineBadge(
          `${ENGINE_LABELS[lastEngine]}${lastModel ? ` · ${lastModel}` : ''}（扫描 PDF 共识别 ${totalPages} 页）`,
        );
        if (first.pageCount > 3) {
          setStatusNote(`该 PDF 共 ${first.pageCount} 页，已自动识别前 3 页；其余页面可截图后继续粘贴识别。`);
        } else {
          setStatusNote(null);
        }
        return;
      }

      if (!res.text.trim()) {
        setFileError(res.warning || '未从文件中提取到文字，请检查文件或改贴文本。');
        return;
      }

      setRawText((prev) =>
        prev.trim() ? `${prev.trim()}\n\n${res.text.trim()}`.slice(0, 20000) : res.text.slice(0, 20000),
      );
      setEngineBadge(
        `${ENGINE_LABELS[res.engine]}${res.model ? ` · ${res.model}` : ''}`,
      );
      setStatusNote(res.warning ?? null);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : '文档提取/文字识别失败，请稍后重试。');
      setStatusNote(null);
    } finally {
      setExtracting(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processFile(file);
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (!imgItem) return;
    const blob = imgItem.getAsFile();
    if (!blob) return;
    e.preventDefault();
    const ext = blob.type.split('/')[1] || 'png';
    const file = new File([blob], `clipboard-brief-${Date.now()}.${ext}`, {
      type: blob.type || 'image/png',
    });
    void processFile(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="导入设计要求与智能拆解"
    >
      <div className="flex w-full max-w-[680px] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line bg-surface-2/70 px-4 py-3">
          <div>
            <h2 className="text-[13.5px] font-semibold text-ink">
              导入设计要求（PDF / Word / 图片 OCR / 文本粘贴）
            </h2>
            <p className="text-[11px] text-muted">
              支持上传 PDF（含扫描件逐页 OCR）、DOCX、任务书截图/照片（亦可在下方直接 ⌘V 粘贴截图），自动识别文字并拆解房间清单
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
                accept=".txt,.md,.markdown,.csv,.json,.pdf,.docx,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
                className="hidden"
                onChange={(e) => void handleFileChange(e)}
              />
              <Button
                size="sm"
                disabled={extracting}
                onClick={() => fileInputRef.current?.click()}
              >
                <IconUpload size={13} />
                <span>{extracting ? '识别/解析中…' : '上传 PDF / DOCX / 图片 / 文本'}</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={extracting}
                onClick={() => {
                  setRawText(SAMPLE_ROUGH);
                  setFileError(null);
                  setEngineBadge(null);
                  setStatusNote(null);
                }}
              >
                填入多业态示例
              </Button>
            </div>
            <div className="flex items-center gap-2">
              {engineBadge ? (
                <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-accent-strong">
                  {engineBadge}
                </span>
              ) : null}
              {rawText ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={extracting}
                  onClick={() => {
                    setRawText('');
                    setEngineBadge(null);
                    setStatusNote(null);
                  }}
                >
                  清空
                </Button>
              ) : null}
            </div>
          </div>

          {statusNote ? (
            <p className="rounded-md bg-accent-soft/60 px-2.5 py-1.5 text-[11px] text-accent-strong">
              {statusNote}
            </p>
          ) : null}

          {fileError ? (
            <p className="rounded-md bg-warning-soft/60 px-2.5 py-1.5 text-[11px] text-warning">
              {fileError}
            </p>
          ) : null}

          <Textarea
            rows={6}
            aria-label="粘贴设计要求文本"
            placeholder="可直接粘贴甲方文字、在此按 ⌘V 粘贴任务书截图触发 OCR，或只写一句大概想法（如：老厂房改造+书店咖啡+文创办公）…"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            onPaste={handlePaste}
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
              disabled={!parsed || extracting}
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
              disabled={!parsed || extracting}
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
