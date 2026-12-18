import { useState } from 'react';
import { Button } from '../../components/Button.js';
import { Card, CardHead, Empty } from '../../components/Card.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label, Select, Textarea } from '../../components/Field.js';
import {
  useAssets,
  useAttachments,
  useCreateAsset,
  useDeleteAsset,
  useDeleteAttachment,
  useMeta,
  useUploadAttachment,
} from '../../lib/queries.js';
import { fileUrl } from '../../lib/api.js';

/** 素材：登记的模型/图纸/参考，以及上传的附件（附件能抽文本）。 */
export function AssetsStage({ projectId }: { projectId: number }) {
  const assets = useAssets(projectId);
  const attachments = useAttachments(projectId);
  const meta = useMeta();
  const create = useCreateAsset(projectId);
  const removeAsset = useDeleteAsset(projectId);
  const upload = useUploadAttachment(projectId);
  const removeAttachment = useDeleteAttachment(projectId);
  const { askConfirm, dialog } = useConfirmDialog();

  const [name, setName] = useState('');
  const [kind, setKind] = useState('image');
  const [path, setPath] = useState('');
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');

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
        },
      },
    );
  };

  return (
    <div className="grid max-w-4xl gap-4">
      <Card>
        <CardHead title="登记素材" note="本地路径或链接都可以；图片类可以只填名字占位" />
        <div className="grid gap-3 p-4">
          <div className="flex gap-2">
            <div className="flex-1">
              <Label>名称</Label>
              <Input aria-label="素材名称" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            </div>
            <div className="w-36">
              <Label>类型</Label>
              <Select
                value={kind}
                onChange={(e) => setKind((e.target as HTMLSelectElement).value)}
                options={(meta.data?.assetKinds ?? []).map((k) => ({ value: k.key, label: k.label }))}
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
            <Textarea aria-label="备注" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div>
            <Button variant="primary" onClick={submit} disabled={!name.trim() || create.isPending}>
              {create.isPending ? '登记中…' : '登记'}
            </Button>
          </div>
          {create.error ? <ErrorNote error={create.error} /> : null}
        </div>
      </Card>

      <Card>
        <CardHead title="上传附件" note="文本 / 文字型 PDF / docx 可以直接抽正文；HTML 与脚本类会被拒收" />
        <div className="grid gap-2 p-4">
          <input
            type="file"
            aria-label="选择附件文件"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) upload.mutate(file);
              e.target.value = '';
            }}
            className="text-xs"
          />
          {upload.isPending ? <p className="text-xs text-neutral-500">上传中…</p> : null}
          {upload.error ? <ErrorNote error={upload.error} /> : null}
        </div>
      </Card>

      {assets.isPending || attachments.isPending ? (
        <p className="py-8 text-center text-sm text-neutral-400">读取中…</p>
      ) : assets.error || attachments.error ? (
        <ErrorNote error={assets.error ?? attachments.error} />
      ) : (
        <>
          <Card>
            <CardHead title="素材" note={`${assets.data?.length ?? 0} 条`} />
            {assets.data?.length ? (
              <ul className="divide-y divide-neutral-100">
                {assets.data.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 px-4 py-2">
                    <span className="rounded bg-neutral-100 px-1 text-[10px] leading-4 text-neutral-600">
                      {meta.data?.assetKinds.find((k) => k.key === a.kind)?.label ?? a.kind}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm">{a.name}</span>
                    {a.url ? (
                      <a href={a.url} target="_blank" rel="noreferrer" className="text-xs text-accent underline-offset-2 hover:underline">
                        打开
                      </a>
                    ) : null}
                    {a.path ? <span className="max-w-48 truncate text-[10px] text-neutral-400">{a.path}</span> : null}
                    {a.path ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="复制路径"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(a.path);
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
                <p className="text-[11px] text-muted">素材是第 9 阶段：登记要复用的模型、图纸、参考。</p>
              </>
            )}
          </Card>

          <Card>
            <CardHead title="附件" note={`${attachments.data?.length ?? 0} 个`} />
            {attachments.data?.length ? (
              <ul className="divide-y divide-neutral-100">
                {attachments.data.map((f) => (
                  <li key={f.id} className="flex items-center gap-3 px-4 py-2">
                    <span className="rounded bg-neutral-100 px-1 text-[10px] leading-4 text-neutral-600">{f.kind}</span>
                    <a
                      href={fileUrl.attachment(f.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 truncate text-sm text-accent hover:underline"
                    >
                      {f.name}
                    </a>
                    <span className="text-[10px] text-neutral-400">{(f.size / 1024).toFixed(0)} KB</span>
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
                <p className="text-[11px] text-muted">任务书附的图片 / PDF 会出现在这里。</p>
              </>
            )}
          </Card>
        </>
      )}
      {removeAsset.error ? <ErrorNote error={removeAsset.error} /> : null}
      {removeAttachment.error ? <ErrorNote error={removeAttachment.error} /> : null}
      {dialog}
    </div>
  );
}
