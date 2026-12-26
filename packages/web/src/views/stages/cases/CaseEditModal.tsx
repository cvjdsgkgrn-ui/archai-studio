import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Button } from '../../../components/Button.js';
import { Input, Label, Textarea } from '../../../components/Field.js';
import { IconClose, IconUpload } from '../../../components/Icons.js';
import { ModalPortal } from '../../../components/ModalPortal.js';
import type { Case } from '../../../lib/types.js';
import { normalizeCaseMeta } from './case-workbench.js';

export interface CaseEditModalProps {
  item: Case;
  shapeDims: string[];
  functionDims: string[];
  saving: boolean;
  uploadingCover: boolean;
  onUploadCover: (file: File) => Promise<string | null>;
  onSave: (patch: Record<string, unknown>) => void;
  onClose: () => void;
}

export function CaseEditModal({
  item,
  shapeDims,
  functionDims,
  saving,
  uploadingCover,
  onUploadCover,
  onSave,
  onClose,
}: CaseEditModalProps) {
  const initialMeta = normalizeCaseMeta(item.external_meta);
  const [title, setTitle] = useState(item.title);
  const [categoryShape, setCategoryShape] = useState(item.category_shape || '');
  const [categoryFunction, setCategoryFunction] = useState(item.category_function || '');
  const [tagsText, setTagsText] = useState((item.tags ?? []).join('、'));
  const [coverUrl, setCoverUrl] = useState(initialMeta.coverUrl);
  const [architect, setArchitect] = useState(initialMeta.architect);
  const [location, setLocation] = useState(initialMeta.location);
  const [area, setArea] = useState(initialMeta.area);
  const [year, setYear] = useState(initialMeta.year);
  const [massingStrategy, setMassingStrategy] = useState(initialMeta.massingStrategy);
  const [circulationStrategy, setCirculationStrategy] = useState(initialMeta.circulationStrategy);
  const [facadeStrategy, setFacadeStrategy] = useState(initialMeta.facadeStrategy);
  const [takeaways, setTakeaways] = useState(initialMeta.takeaways || item.note || '');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleCoverFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const uploadedUrl = await onUploadCover(file);
    if (uploadedUrl) setCoverUrl(uploadedUrl);
  };

  const handleSubmit = () => {
    if (!title.trim()) return;
    const tags = tagsText
      .split(/[,，、;；]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    onSave({
      title: title.trim(),
      category_shape: categoryShape,
      category_function: categoryFunction,
      tags,
      note: takeaways.trim(),
      external_meta: {
        coverUrl: coverUrl.trim(),
        architect: architect.trim(),
        location: location.trim(),
        area: area.trim(),
        year: year.trim(),
        massingStrategy: massingStrategy.trim(),
        circulationStrategy: circulationStrategy.trim(),
        facadeStrategy: facadeStrategy.trim(),
        takeaways: takeaways.trim(),
      },
    });
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-label="编辑案例档案与结构化拆解"
      >
      <div className="flex max-h-[90vh] w-full max-w-[660px] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line bg-surface-2/70 px-4 py-3">
          <div>
            <h2 className="text-[13.5px] font-semibold text-ink">编辑案例档案与结构化拆解</h2>
            <p className="text-[11px] text-muted">
              补齐封面图与体量/流线/立面拆解后，可直接参与横向对比并转译到任务书待办
            </p>
          </div>
          <Button size="sm" variant="ghost" aria-label="关闭编辑弹窗" onClick={onClose}>
            <IconClose size={14} />
          </Button>
        </div>

        <div className="grid gap-3 overflow-y-auto p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>案例标题</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div>
              <Label hint="逗号或顿号分隔">标签</Label>
              <Input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="城市更新、红砖、书店咖啡"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>外形结构</Label>
              <select
                value={categoryShape}
                onChange={(e) => setCategoryShape(e.target.value)}
                className="h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-xs text-ink"
              >
                <option value="">待定</option>
                {shapeDims.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>功能组织</Label>
              <select
                value={categoryFunction}
                onChange={(e) => setCategoryFunction(e.target.value)}
                className="h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-xs text-ink"
              >
                <option value="">待定</option>
                {functionDims.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label hint="支持本地上传封面主图，或粘贴图片地址">封面主图</Label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => void handleCoverFile(e)}
              />
              <Button
                size="sm"
                disabled={uploadingCover}
                onClick={() => fileRef.current?.click()}
              >
                <IconUpload size={13} />
                <span>{uploadingCover ? '上传中…' : '上传本地封面图'}</span>
              </Button>
              <Input
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="或粘贴图片链接（/api/v1/attachments/... 或 https://...）"
                className="flex-1"
              />
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-4">
            <div>
              <Label>建筑师/机构</Label>
              <Input value={architect} onChange={(e) => setArchitect(e.target.value)} />
            </div>
            <div>
              <Label>地点</Label>
              <Input value={location} onChange={(e) => setLocation(e.target.value)} />
            </div>
            <div>
              <Label>建筑面积</Label>
              <Input value={area} onChange={(e) => setArea(e.target.value)} placeholder="如 3200㎡" />
            </div>
            <div>
              <Label>年份</Label>
              <Input value={year} onChange={(e) => setYear(e.target.value)} placeholder="如 2022" />
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            <div>
              <Label>体量原型策略</Label>
              <Textarea
                rows={2}
                value={massingStrategy}
                onChange={(e) => setMassingStrategy(e.target.value)}
                placeholder="例：拆分为多组低层体块，首层架空"
              />
            </div>
            <div>
              <Label>流线组织策略</Label>
              <Textarea
                rows={2}
                value={circulationStrategy}
                onChange={(e) => setCirculationStrategy(e.target.value)}
                placeholder="例：中庭大台阶串联公共展厅"
              />
            </div>
            <div>
              <Label>立面与材质语言</Label>
              <Textarea
                rows={2}
                value={facadeStrategy}
                onChange={(e) => setFacadeStrategy(e.target.value)}
                placeholder="例：保留红砖墙 + 极简玻璃幕墙"
              />
            </div>
          </div>

          <div>
            <Label>本案可直接借鉴的设计要点</Label>
            <Textarea
              rows={2}
              value={takeaways}
              onChange={(e) => setTakeaways(e.target.value)}
              placeholder="例：老烟囱保留作为广场焦点，新建书店咖啡退让其西侧 12m"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button size="sm" variant="ghost" onClick={onClose}>
              取消
            </Button>
            <Button size="sm" variant="primary" disabled={!title.trim() || saving} onClick={handleSubmit}>
              {saving ? '保存中…' : '保存案例档案'}
            </Button>
          </div>
        </div>
      </div>
      </div>
    </ModalPortal>
  );
}
