import { useRef, useState } from 'react';
import { Pane, SinglePaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Empty } from '../../components/Card.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Select, Textarea } from '../../components/Field.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { fileUrl } from '../../lib/api.js';
import {
  useAssets,
  useAttachments,
  useCreateAsset,
  useDeleteAsset,
  useDeleteAttachment,
  useMassings,
  useMeta,
  useProject,
  useStyles,
  useUploadAttachment,
  useZonings,
} from '../../lib/queries.js';
import { DeliverableCenterPane } from './assets/DeliverableCenterPane.js';

/** 素材：登记的模型/图纸/参考，以及上传的附件（支持拖拽入库并一键交给 Agent 解析）。 */
export function AssetsStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const project = useProject(projectId);
  const zonings = useZonings(projectId);
  const massings = useMassings(projectId);
  const styles = useStyles(projectId);
  const assets = useAssets(projectId);
  const attachments = useAttachments(projectId);
  const meta = useMeta();
  const create = useCreateAsset(projectId);
  const removeAsset = useDeleteAsset(projectId);
  const upload = useUploadAttachment(projectId);
  const removeAttachment = useDeleteAttachment(projectId);
  const { askConfirm, dialog } = useConfirmDialog();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState('');
  const [kind, setKind] = useState('image');
  const [path, setPath] = useState('');
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [dragging, setDragging] = useState(false);

  const submit = () => {
    const clean = name.trim();
    if (!clean) return;
    create.mutate(
      { name: clean, kind, path, url, note },
      {
        onSuccess: () => {
          setName('');
          setPath('');
          setUrl('');
          setNote('');
          notify({ tone: 'ok', title: `已登记素材「${clean}」` });
        },
      },
    );
  };

  const handleUploadFiles = async (files: File[]) => {
    if (!files.length) return;
    let okCount = 0;
    for (const file of files) {
      try {
        await upload.mutateAsync(file);
        okCount += 1;
      } catch {
        // 错误由 upload.error 展示
      }
    }
    if (okCount > 0) {
      notify({
        tone: 'ok',
        title: okCount === 1 ? `已上传附件「${files[0]!.name}」` : `已上传 ${okCount} 个附件`,
      });
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <SinglePaneLayout>
      <DeliverableCenterPane
        projectId={projectId}
        project={project.data}
        zonings={zonings.data ?? []}
        massings={massings.data ?? []}
        styles={styles.data ?? []}
        assets={assets.data ?? []}
        attachments={attachments.data ?? []}
      />
      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        <Pane
          role="toolbar"
          eyebrow="素材登记"
          title="登记素材"
          note="本地路径或链接都可以；图片类可以只填名字占位"
          className="flex h-full flex-col"
          bodyClassName="flex flex-1 flex-col justify-between gap-3 p-4"
        >
          <div className="grid gap-3">
            <div className="flex gap-2">
              <div className="flex-1">
                <Label>名称</Label>
                <Input
                  aria-label="素材名称"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={120}
                />
              </div>
              <div className="w-36">
                <Label>类型</Label>
                <Select
                  value={kind}
                  onChange={(e) => setKind((e.target as HTMLSelectElement).value)}
                  options={(meta.data?.assetKinds ?? []).map((k) => ({
                    value: k.key,
                    label: k.label,
                  }))}
                />
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <Label hint="可选">本地路径</Label>
                <Input aria-label="本地路径" value={path} onChange={(e) => setPath(e.target.value)} />
              </div>
              <div>
                <Label hint="可选">链接</Label>
                <Input aria-label="链接" value={url} onChange={(e) => setUrl(e.target.value)} />
              </div>
            </div>
            <div>
              <Label hint="可选">备注</Label>
              <Textarea
                aria-label="备注"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>
          <div className="grid gap-2">
            <div>
              <Button variant="primary" onClick={submit} disabled={!name.trim() || create.isPending}>
                {create.isPending ? '登记中…' : '登记'}
              </Button>
            </div>
            {create.error ? <ErrorNote error={create.error} /> : null}
          </div>
        </Pane>

        <Pane
          role="supporting"
          eyebrow="文件入库"
          title="拖拽上传附件"
          note="文本 / 文字型 PDF / DOCX 可自动抽正文供 Agent 直接阅读；HTML 与脚本类会被拒收"
          className="flex h-full flex-col"
          bodyClassName="flex flex-1 flex-col justify-between gap-3 p-4"
        >
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!dragging) setDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const files = Array.from(e.dataTransfer?.files ?? []);
              if (files.length) void handleUploadFiles(files);
            }}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`flex min-h-[168px] flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors ${
              dragging
                ? 'border-accent bg-accent-soft/70 text-accent'
                : 'border-line-strong bg-surface-2/50 text-muted hover:border-accent/60 hover:bg-surface-2'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              aria-label="选择附件文件"
              onChange={(e) => void handleUploadFiles(Array.from(e.target.files ?? []))}
              className="hidden"
            />
            <span className="text-[13px] font-semibold text-ink">
              {upload.isPending ? '正在上传…' : dragging ? '松手立即上传' : '拖入图纸 / PDF / DOCX，或点击选择'}
            </span>
            <span className="mt-1 text-[11px] text-faint">
              支持多文件批量上传，文本与文字型 PDF 会自动提取正文
            </span>
          </div>
          {upload.error ? <ErrorNote error={upload.error} /> : null}
        </Pane>
      </div>

      {assets.isPending || attachments.isPending ? (
        <p className="py-8 text-center text-sm text-faint">读取中…</p>
      ) : assets.error || attachments.error ? (
        <ErrorNote error={assets.error ?? attachments.error} />
      ) : (
        <>
          <Pane role="primary" eyebrow="复用清单" title="素材" note={`${assets.data?.length ?? 0} 条`}>
            {assets.data?.length ? (
              <ul className="divide-y divide-line">
                {assets.data.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 px-4 py-2">
                    <span className="rounded bg-surface-2 px-1 text-[10px] leading-4 text-muted">
                      {meta.data?.assetKinds.find((k) => k.key === a.kind)?.label ?? a.kind}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm text-ink">{a.name}</span>
                    {a.url ? (
                      <a
                        href={a.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-accent underline-offset-2 hover:underline"
                      >
                        打开
                      </a>
                    ) : null}
                    {a.path ? (
                      <span className="max-w-48 truncate text-[10px] text-faint">{a.path}</span>
                    ) : null}
                    {a.path ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="复制路径"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(a.path);
                            notify({ tone: 'ok', title: '已复制路径' });
                          } catch {
                            /* 剪贴板不可用静默 */
                          }
                        }}
                      >
                        复制
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      title="删除素材"
                      onClick={async () => {
                        const ok = await askConfirm({
                          title: '删除素材',
                          message: `删除素材「${a.name}」？删后不可恢复。`,
                          confirmLabel: '删除',
                          tone: 'danger',
                        });
                        if (ok) removeAsset.mutate(a.id);
                      }}
                    >
                      ×
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <Empty>还没有登记素材。</Empty>
                <p className="px-4 pb-5 text-center text-[11px] text-muted">
                  素材是第 9 阶段：登记要复用的模型、图纸、参考。
                </p>
              </>
            )}
          </Pane>

          <Pane
            role="primary"
            eyebrow="项目附件"
            title="附件"
            note={`${attachments.data?.length ?? 0} 个`}
          >
            {attachments.data?.length ? (
              <ul className="divide-y divide-line">
                {attachments.data.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center gap-2.5 px-4 py-2">
                    <span className="rounded bg-surface-2 px-1 text-[10px] leading-4 text-muted">
                      {f.kind}
                    </span>
                    <a
                      href={fileUrl.attachment(f.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 truncate text-sm text-accent hover:underline"
                    >
                      {f.name}
                    </a>
                    <span className="num text-[10px] text-faint">
                      {(f.size / 1024).toFixed(0)} KB
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      title="删除附件"
                      onClick={async () => {
                        const ok = await askConfirm({
                          title: '删除附件',
                          message: `删除附件「${f.name}」？磁盘原文件也会清理。`,
                          confirmLabel: '删除',
                          tone: 'danger',
                        });
                        if (ok) removeAttachment.mutate(f.id);
                      }}
                    >
                      ×
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <Empty>还没有附件。</Empty>
                <p className="px-4 pb-5 text-center text-[11px] text-muted">
                  任务书附的图片 / PDF 会出现在这里。
                </p>
              </>
            )}
          </Pane>
        </>
      )}
      {removeAsset.error ? <ErrorNote error={removeAsset.error} /> : null}
      {removeAttachment.error ? <ErrorNote error={removeAttachment.error} /> : null}
      {dialog}
    </SinglePaneLayout>
  );
}
