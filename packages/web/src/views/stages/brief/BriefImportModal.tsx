import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent } from 'react';
import { Button } from '../../../components/Button.js';
import { Input, Textarea } from '../../../components/Field.js';
import { IconClose, IconUpload } from '../../../components/Icons.js';
import { ModalPortal } from '../../../components/ModalPortal.js';
import {
  extractBriefFile,
  getOcrStatus,
  type BriefExtractEngine,
  type OcrStatusResult,
} from '../../../lib/api.js';
import { renderPdfPage, type PdfPageRender } from '../../../lib/pdf.js';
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

interface ScanPdfSession {
  file: File;
  pageCount: number;
  donePages: number[];
}

const SAMPLE_ROUGH =
  '想把基地上的老厂房改造成城市更新复合空间：保留红砖烟囱做广场地标，植入独立书店咖啡 220㎡、文创工作室 4间 每间80㎡、公共展厅 380㎡，再配 8间 精品民宿客房 每间40㎡，总建面约 1800㎡，限高 16m。';

const ENGINE_LABELS: Record<BriefExtractEngine, string> = {
  'plain-text': '纯文本导入',
  'pdf-text': 'PDF 文字层抽取',
  'pdf-scan': '扫描件 PDF 逐页 OCR',
  'docx-xml': 'Word (DOCX) 解析',
  'vision-ai': '多模态视觉 OCR',
  'macos-vision': 'macOS 原生离线 OCR',
  tesseract: '本机 Tesseract OCR',
};

const OCR_STATUS_LABELS: Record<OcrStatusResult['preferredEngine'], string> = {
  'vision-ai': '多模态视觉 AI',
  'macos-vision': 'macOS 原生离线 OCR',
  tesseract: '本机 Tesseract OCR',
  none: '未就绪',
};

const DEFAULT_SCAN_BATCH = 5;
const MAX_RAW_CHARS = 30000;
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
  const [ocrStatus, setOcrStatus] = useState<OcrStatusResult | null>(null);
  const [scanPdf, setScanPdf] = useState<ScanPdfSession | null>(null);
  const [rangeStart, setRangeStart] = useState('1');
  const [rangeEnd, setRangeEnd] = useState('5');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void getOcrStatus()
      .then((res) => {
        if (active) setOcrStatus(res);
      })
      .catch(() => {
        /* 探测失败不阻塞弹窗正常使用 */
      });
    return () => {
      active = false;
    };
  }, [open]);

  const parsed = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseRequirementsText(rawText);
  }, [rawText]);

  if (!open) return null;

  const runScanPdfPages = async (
    file: File,
    pageCount: number,
    startPage: number,
    endPage: number,
    existingDone: number[],
    firstRendered?: PdfPageRender,
  ) => {
    const clampedStart = Math.max(1, Math.min(pageCount, Math.trunc(startPage)));
    const clampedEnd = Math.max(clampedStart, Math.min(pageCount, Math.trunc(endPage)));
    const totalInBatch = clampedEnd - clampedStart + 1;

    cancelRef.current = false;
    setExtracting(true);
    setFileError(null);

    const newPageTexts: string[] = [];
    const newlyDone: number[] = [];
    let lastEngine: BriefExtractEngine = 'pdf-scan';
    let lastModel: string | undefined;
    let cancelled = false;

    try {
      for (let p = clampedStart; p <= clampedEnd; p += 1) {
        if (cancelRef.current) {
          cancelled = true;
          break;
        }
        setStatusNote(
          `正在对扫描件 PDF 第 ${p} 页执行文字识别（本批 ${p - clampedStart + 1}/${totalInBatch}，全文档共 ${pageCount} 页）…`,
        );
        const rendered =
          p === 1 && firstRendered ? firstRendered : await renderPdfPage(file, p, 2048);
        if (cancelRef.current) {
          cancelled = true;
          break;
        }
        const pageRes = await extractBriefFile(projectId, rendered.blob, {
          name: `${file.name.replace(/\.pdf$/i, '')}-p${p}.png`,
          hint: `扫描件任务书第 ${p} 页，提取全部文字、房间面积表与指标`,
        });
        if (pageRes.text.trim()) {
          newPageTexts.push(
            pageCount > 1 ? `--- 第 ${p} 页 ---\n${pageRes.text.trim()}` : pageRes.text.trim(),
          );
        }
        newlyDone.push(p);
        lastEngine = pageRes.engine;
        lastModel = pageRes.model ?? lastModel;
      }

      const mergedDone = Array.from(new Set([...existingDone, ...newlyDone])).sort((a, b) => a - b);
      setScanPdf({ file, pageCount, donePages: mergedDone });

      const maxDone = mergedDone[mergedDone.length - 1] ?? 0;
      const nextStart = Math.min(pageCount, maxDone + 1);
      const nextEnd = Math.min(pageCount, nextStart + DEFAULT_SCAN_BATCH - 1);
      setRangeStart(String(nextStart));
      setRangeEnd(String(nextEnd));

      const added = newPageTexts.join('\n\n').trim();
      if (added) {
        setRawText((prev) =>
          prev.trim()
            ? `${prev.trim()}\n\n${added}`.slice(0, MAX_RAW_CHARS)
            : added.slice(0, MAX_RAW_CHARS),
        );
      } else if (mergedDone.length === 0 && !cancelled) {
        setFileError('扫描件 PDF 未能识别出有效文字，请确认图片清晰度或改贴文字。');
      }

      if (mergedDone.length > 0) {
        setEngineBadge(
          `${ENGINE_LABELS[lastEngine]}${lastModel ? ` · ${lastModel}` : ''}（已识别 ${mergedDone.length}/${pageCount} 页）`,
        );
      }

      if (cancelled) {
        setStatusNote(`已手动停止，保留已识别的 ${mergedDone.length} 页内容；可随时继续识别其余页面。`);
      } else if (mergedDone.length < pageCount) {
        setStatusNote(
          `已完成第 ${clampedStart}–${clampedEnd} 页（共 ${pageCount} 页），可点击下方「继续识别」或指定页码范围追加。`,
        );
      } else {
        setStatusNote(`扫描件 PDF 全部 ${pageCount} 页已识别完成。`);
      }
    } catch (err) {
      setFileError(err instanceof Error ? err.message : '扫描件 PDF 逐页 OCR 失败，请稍后重试。');
      setStatusNote(null);
    } finally {
      setExtracting(false);
    }
  };

  const processFile = async (file: File) => {
    setFileError(null);
    setStatusNote(null);
    setEngineBadge(null);
    setScanPdf(null);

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
        setRawText(text.slice(0, MAX_RAW_CHARS));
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

      // 扫描件 PDF（无内置文字层）：渲染首批（最多 5 页）并提供续识与任意页码范围选择
      if (res.needsPageOcr && (PDF_FILE_RE.test(file.name) || file.type === 'application/pdf')) {
        setStatusNote('检测到扫描件 PDF，正在统计页数并渲染首批页面…');
        const first = await renderPdfPage(file, 1, 2048);
        const batchEnd = Math.min(first.pageCount, DEFAULT_SCAN_BATCH);
        await runScanPdfPages(file, first.pageCount, 1, batchEnd, [], first);
        return;
      }

      if (!res.text.trim()) {
        setFileError(res.warning || '未从文件中提取到文字，请检查文件或改贴文本。');
        return;
      }

      setRawText((prev) =>
        prev.trim()
          ? `${prev.trim()}\n\n${res.text.trim()}`.slice(0, MAX_RAW_CHARS)
          : res.text.slice(0, MAX_RAW_CHARS),
      );
      setEngineBadge(`${ENGINE_LABELS[res.engine]}${res.model ? ` · ${res.model}` : ''}`);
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

  const maxDonePage = scanPdf?.donePages[scanPdf.donePages.length - 1] ?? 0;
  const remainingStart = scanPdf ? Math.min(scanPdf.pageCount, maxDonePage + 1) : 1;
  const remainingEnd = scanPdf
    ? Math.min(scanPdf.pageCount, remainingStart + DEFAULT_SCAN_BATCH - 1)
    : 1;
  const hasMoreScanPages = Boolean(scanPdf && maxDonePage < scanPdf.pageCount);
  const nextBatchCount = hasMoreScanPages ? remainingEnd - remainingStart + 1 : 0;

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-label="导入设计要求与智能拆解"
      >
      <div className="flex max-h-[92vh] w-full max-w-[700px] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line bg-surface-2/70 px-4 py-3">
          <div>
            <h2 className="text-[13.5px] font-semibold text-ink">
              导入设计要求（PDF / Word / 图片 OCR / 文本粘贴）
            </h2>
            <p className="text-[11px] text-muted">
              支持上传 PDF（含扫描件分段/指定页码 OCR）、DOCX、任务书截图/照片（亦可在下方直接 ⌘V 粘贴截图）
            </p>
          </div>
          <Button size="sm" variant="ghost" aria-label="关闭导入弹窗" onClick={onClose}>
            <IconClose size={14} />
          </Button>
        </div>

        <div className="grid gap-3 overflow-y-auto p-4">
          {ocrStatus ? (
            <div
              className={
                ocrStatus.ready
                  ? 'flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface-2/70 px-2.5 py-1.5 text-[11px]'
                  : 'flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning-soft/40 px-2.5 py-1.5 text-[11px]'
              }
            >
              <span className="font-medium text-ink">
                OCR 引擎：{OCR_STATUS_LABELS[ocrStatus.preferredEngine]}
              </span>
              <span className="text-muted">{ocrStatus.hint}</span>
            </div>
          ) : null}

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
              {extracting ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    cancelRef.current = true;
                  }}
                >
                  停止识别
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                disabled={extracting}
                onClick={() => {
                  setRawText(SAMPLE_ROUGH);
                  setFileError(null);
                  setEngineBadge(null);
                  setStatusNote(null);
                  setScanPdf(null);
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
                    setScanPdf(null);
                  }}
                >
                  清空
                </Button>
              ) : null}
            </div>
          </div>

          {scanPdf && scanPdf.pageCount > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-ink">
                  扫描 PDF 分段续识（已识 {scanPdf.donePages.length}/{scanPdf.pageCount} 页）
                </span>
                {hasMoreScanPages ? (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={extracting}
                    onClick={() =>
                      void runScanPdfPages(
                        scanPdf.file,
                        scanPdf.pageCount,
                        remainingStart,
                        remainingEnd,
                        scanPdf.donePages,
                      )
                    }
                  >
                    继续识别下 {nextBatchCount} 页（第 {remainingStart}–{remainingEnd} 页）
                  </Button>
                ) : null}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-muted">指定页码</span>
                <Input
                  type="number"
                  min={1}
                  max={scanPdf.pageCount}
                  aria-label="起始页码"
                  className="h-7 w-14 text-center text-[11px]"
                  value={rangeStart}
                  onChange={(e) => setRangeStart(e.target.value)}
                />
                <span className="text-muted">至</span>
                <Input
                  type="number"
                  min={1}
                  max={scanPdf.pageCount}
                  aria-label="结束页码"
                  className="h-7 w-14 text-center text-[11px]"
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(e.target.value)}
                />
                <Button
                  size="sm"
                  disabled={extracting}
                  onClick={() => {
                    const s = Number(rangeStart) || 1;
                    const e = Number(rangeEnd) || s;
                    void runScanPdfPages(scanPdf.file, scanPdf.pageCount, s, e, scanPdf.donePages);
                  }}
                >
                  识别该段
                </Button>
              </div>
            </div>
          ) : null}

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
                setScanPdf(null);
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
                setScanPdf(null);
                onClose();
              }}
            >
              替换为新任务书清单
            </Button>
          </div>
        </div>
      </div>
      </div>
    </ModalPortal>
  );
}
