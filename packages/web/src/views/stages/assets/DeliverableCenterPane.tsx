import { useMemo, useState } from 'react';
import { Pane } from '../../../components/AdaptiveLayout.js';
import { Button } from '../../../components/Button.js';
import { openAgentDrawerWithPrompt } from '../../../lib/agent-stage-prompts.js';
import { fileUrl } from '../../../lib/api.js';
import {
  auditFullChainDeliverables,
  buildDeliverableFiles,
  buildDesignDossierMarkdown,
  buildMaterialScheduleCsv,
  classifyAttachmentFolder,
  collectAttachmentDeliverableEntries,
  downloadDeliverableZip,
  type FullChainDeliverableContext,
} from '../../../lib/deliverable-bundle.js';
import { buildInitialFacadeSpec } from '../../../lib/facade-elevation.js';
import { downloadTextFile } from '../../../lib/floor-plan-export.js';
import { formatBytes } from '../../../lib/massing-export.js';

export interface DeliverableCenterPaneProps extends FullChainDeliverableContext {
  projectId: number;
}

export function DeliverableCenterPane({
  projectId,
  project,
  zonings,
  massings,
  styles,
  assets,
  attachments,
}: DeliverableCenterPaneProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [packingZip, setPackingZip] = useState(false);

  const ctx = useMemo<FullChainDeliverableContext>(
    () => ({ project, zonings, massings, styles, assets, attachments }),
    [project, zonings, massings, styles, assets, attachments],
  );

  const audit = useMemo(() => auditFullChainDeliverables(ctx), [ctx]);
  const files = useMemo(() => buildDeliverableFiles(ctx), [ctx]);

  const planFileCount = files.filter((f) => f.path.startsWith('01_平面施工底图_CAD/')).length;
  const elevFileCount = files.filter((f) => f.path.startsWith('02_五立面与剖面_CAD/')).length;
  const renderAttachmentCount = attachments.filter(
    (a) => classifyAttachmentFolder(a) === '04_AI效果图与视口渲染',
  ).length;
  const otherAttachmentCount = attachments.length - renderAttachmentCount;
  const totalPackCount = files.length + attachments.length;

  const projectStem = `project-${projectId}`;
  const projectName = project?.name?.trim() || projectStem;

  const handleDownloadZip = async () => {
    setPackingZip(true);
    try {
      const collected =
        attachments.length > 0
          ? await collectAttachmentDeliverableEntries(attachments, async (att) => {
              const res = await fetch(fileUrl.attachment(att.id), { credentials: 'same-origin' });
              if (!res.ok) return null;
              return new Uint8Array(await res.arrayBuffer());
            })
          : { entries: [], renderCount: 0, otherCount: 0, skipped: [] };

      const allFiles = [...files, ...collected.entries];
      const res = downloadDeliverableZip(allFiles, `${projectStem}-full-chain-deliverables.zip`);
      const extraParts: string[] = [];
      if (collected.renderCount > 0) extraParts.push(`${collected.renderCount} 张渲染/视口图`);
      if (collected.otherCount > 0) extraParts.push(`${collected.otherCount} 个项目附件`);
      const extraText = extraParts.length > 0 ? `，并已打入 ${extraParts.join('、')}` : '';
      const skipText =
        collected.skipped.length > 0
          ? `；跳过 ${collected.skipped.length} 个不可读取或超限附件`
          : '';
      setNotice(
        `已打包下载全链路交付包（${res.fileCount} 个文件 · ${formatBytes(res.bytes)}，含平面/五立面/剖面分图层 DXF、设计说明书与主材表${extraText}${skipText}）`,
      );
    } finally {
      setPackingZip(false);
    }
  };

  const handleDownloadDossier = () => {
    const md = buildDesignDossierMarkdown(ctx);
    downloadTextFile(md, `${projectStem}-设计交付说明书.md`, 'text/markdown;charset=utf-8');
    setNotice('已导出全链路《设计交付说明书.md》');
  };

  const handleDownloadCsv = () => {
    const spec = buildInitialFacadeSpec(project, styles[0] ?? null);
    const csv = buildMaterialScheduleCsv(spec, projectName);
    downloadTextFile(csv, `${projectStem}-建筑与客装主材表.csv`, 'text/csv;charset=utf-8');
    setNotice('已导出《建筑与客装主材表.csv》（UTF-8 BOM，可直接用 Excel / Numbers 打开）');
  };

  const handleAgentReview = () => {
    const missingText =
      audit.missingLabels.length > 0
        ? `当前尚未完全就绪的环节：${audit.missingLabels.join('、')}。`
        : '当前 8 项核心环节已全部就绪。';
    openAgentDrawerWithPrompt(
      `请对当前项目「${projectName}」的全链路交付成果做一次总控审校（当前完备度 ${audit.scorePct}%）。${missingText}请按建筑方案与客装一体化交付标准，指出最优先补齐的缺漏项、规范风险与深化建议。`,
      { autoRun: true },
    );
  };

  return (
    <Pane
      role="primary"
      eyebrow="DELIVERABLE CENTER · 第 9 阶段 · 全链路成果交付与一键打包中心"
      title={`全链路交付完备度 ${audit.scorePct}%（${audit.readyCount} / ${audit.totalCount} 项就绪）`}
      note={`当前可一键打包 ${totalPackCount} 个交付文件：设计说明书 + 全链路 JSON + ${planFileCount} 层平面 DXF + ${elevFileCount} 张五立面/剖面 DXF + 客装主材表 CSV${attachments.length > 0 ? ` + ${attachments.length} 个项目附件/渲染图` : ''}`}
      actions={
        <>
          <Button size="sm" variant="secondary" onClick={handleAgentReview}>
            让 Agent 审校交付缺漏
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={packingZip}
            onClick={() => void handleDownloadZip()}
          >
            {packingZip ? '正在打包…' : '一键打包全链路成果（.ZIP）'}
          </Button>
        </>
      }
      bodyClassName="grid gap-3.5 p-4"
    >
      {/* 1. 全链路完备度进度条 */}
      <div className="grid gap-1.5">
        <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${audit.scorePct}%` }}
          />
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {audit.checks.map((c) => {
            const badgeStyle =
              c.status === 'ready'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : c.status === 'partial'
                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  : 'border-line bg-surface-2 text-faint';
            const badgeLabel =
              c.status === 'ready' ? '已就绪' : c.status === 'partial' ? '部分完成' : '待补充';
            return (
              <div
                key={c.key}
                className="grid gap-1 rounded-lg border border-line bg-surface-2/40 px-3 py-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{c.label}</span>
                  <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${badgeStyle}`}>
                    {badgeLabel}
                  </span>
                </div>
                <span className="line-clamp-2 text-[11px] leading-snug text-muted">{c.summary}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. 交付包目录结构预览与单项快捷导出 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/45 px-3 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
          <span className="font-semibold text-ink">交付包分目录：</span>
          <span className="rounded border border-line bg-surface px-1.5 py-0.5">
            00_设计说明与指标汇总（2）
          </span>
          <span className="rounded border border-line bg-surface px-1.5 py-0.5">
            01_平面施工底图_CAD（{planFileCount}）
          </span>
          <span className="rounded border border-line bg-surface px-1.5 py-0.5">
            02_五立面与剖面_CAD（{elevFileCount}）
          </span>
          <span className="rounded border border-line bg-surface px-1.5 py-0.5">
            03_客装与立面材质表（1）
          </span>
          {renderAttachmentCount > 0 ? (
            <span className="rounded border border-accent/35 bg-accent-soft/60 px-1.5 py-0.5 text-accent-strong">
              04_AI效果图与视口渲染（{renderAttachmentCount}）
            </span>
          ) : null}
          {otherAttachmentCount > 0 ? (
            <span className="rounded border border-line bg-surface px-1.5 py-0.5">
              05_项目附件与参考资料（{otherAttachmentCount}）
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="secondary" onClick={handleDownloadDossier}>
            导出说明书（.MD）
          </Button>
          <Button size="sm" variant="secondary" onClick={handleDownloadCsv}>
            导出客装主材表（.CSV）
          </Button>
        </div>
      </div>

      {notice ? <p className="text-[11px] font-medium text-accent">{notice}</p> : null}
    </Pane>
  );
}
