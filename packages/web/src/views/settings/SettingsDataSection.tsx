import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Pane } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { api } from '../../lib/api.js';
import { useProjects } from '../../lib/queries.js';

export interface BackupCheckResult {
  ok: boolean;
  problems: string[];
  counts: { uploads: number; siteAssets: number };
  sqliteBytes: number;
  sha256: string;
}

export interface BackupRestoreResult {
  ok: boolean;
  safetyBackup: string;
  restored: {
    projects: number;
    uploads: number;
    siteAssets: number;
    sqliteBytes: number;
  };
}

export interface DataSectionState {
  backupCheck: BackupCheckResult | null;
  backupCheckErr: unknown;
  restoreResult: BackupRestoreResult | null;
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = typeof reader.result === 'string' ? reader.result : '';
      const idx = s.indexOf('base64,');
      resolve(idx >= 0 ? s.slice(idx + 7) : s);
    };
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

export function SettingsDataSection({
  db,
  dataDir,
  state,
  onStateChange,
}: {
  db?: string;
  dataDir?: string;
  state: DataSectionState;
  onStateChange: (next: DataSectionState) => void;
}) {
  const qc = useQueryClient();
  const projects = useProjects(true);
  const { notify } = useWorkspaceUi();
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [backupChecking, setBackupChecking] = useState(false);
  const [backupRestoring, setBackupRestoring] = useState(false);
  const [pathCopied, setPathCopied] = useState(false);
  const { askConfirm, dialog } = useConfirmDialog();

  const totalProjects = projects.data?.length ?? 0;
  const archivedProjects = (projects.data ?? []).filter((p) => Boolean(p.archived)).length;

  const copyDataDir = () => {
    if (!dataDir) return;
    void navigator.clipboard.writeText(dataDir).catch(() => {});
    setPathCopied(true);
    notify({ tone: 'ok', title: '已复制数据目录路径' });
    window.setTimeout(() => setPathCopied(false), 1500);
  };

  const { backupCheck, backupCheckErr, restoreResult } = state;

  const checkBackupFile = async (file: File) => {
    setBackupChecking(true);
    onStateChange({ backupCheck: null, backupCheckErr: null, restoreResult: null });
    try {
      const dataBase64 = await readAsBase64(file);
      const res = await api.post<BackupCheckResult>('/backup/check', { dataBase64 });
      onStateChange({ backupCheck: res, backupCheckErr: null, restoreResult: null });
    } catch (err) {
      onStateChange({ backupCheck: null, backupCheckErr: err, restoreResult: null });
    } finally {
      setBackupChecking(false);
      if (backupInputRef.current) backupInputRef.current.value = '';
    }
  };

  const restoreBackupFile = async (file: File) => {
    setBackupRestoring(true);
    onStateChange({ backupCheck: null, backupCheckErr: null, restoreResult: null });
    try {
      const dataBase64 = await readAsBase64(file);
      const check = await api.post<BackupCheckResult>('/backup/check', { dataBase64 });
      if (!check.ok) {
        onStateChange({ backupCheck: check, backupCheckErr: null, restoreResult: null });
        return;
      }
      const ok = await askConfirm({
        title: '还原整库备份',
        message:
          `确认从「${file.name}」还原整库？\n` +
          `含数据库 ${Math.round(check.sqliteBytes / 1024)} KB、附件 ${check.counts.uploads} 份、底图资产 ${check.counts.siteAssets} 份。\n` +
          '系统会先自动备份当前数据库到 backups/ 目录，再替换当前全部项目与资产。',
        confirmLabel: '开始还原',
        tone: 'primary',
      });
      if (!ok) return;
      const res = await api.post<BackupRestoreResult>('/backup/restore', { dataBase64 });
      onStateChange({ backupCheck: null, backupCheckErr: null, restoreResult: res });
      await qc.invalidateQueries();
    } catch (err) {
      onStateChange({ backupCheck: null, backupCheckErr: err, restoreResult: null });
    } finally {
      setBackupRestoring(false);
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

  return (
    <>
      <Pane
        role="supporting"
        eyebrow="LOCAL STORAGE"
        title="本地存储位置"
        note="数据目录是真实路径，不上传云端"
        bodyClassName="grid gap-2 p-4 text-xs text-muted"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>数据库引擎</span>
          <span className="font-mono text-ink">{db ?? '—'}</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>项目数量</span>
          <span className="num text-ink">
            {projects.data
              ? `共 ${totalProjects} 个项目（含 ${archivedProjects} 个已归档）`
              : '—'}
          </span>
        </div>
        <div className="grid gap-1">
          <div className="flex items-center justify-between gap-2">
            <span>数据目录</span>
            {dataDir ? (
              <Button variant="ghost" size="sm" onClick={copyDataDir}>
                {pathCopied ? '已复制' : '复制路径'}
              </Button>
            ) : null}
          </div>
          <div className="break-all rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 font-mono text-[11px] text-ink">
            {dataDir ?? '—'}
          </div>
        </div>
      </Pane>

      <Pane
        role="primary"
        eyebrow="BACKUP & RESTORE"
        title="整库备份与安全还原"
        note="不含 API Key；还原前会自动热备份当前库到 backups/ 目录"
        bodyClassName="grid gap-3 p-4 text-xs text-muted"
      >
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/v1/backup"
            download
            className="inline-flex h-8 items-center justify-center rounded-[8px] border border-accent bg-accent px-3 text-[11px] font-medium text-surface hover:border-accent-strong hover:bg-accent-strong"
          >
            备份整库（zip）
          </a>
          <input
            ref={backupInputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            aria-label="选择备份 zip 文件"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void checkBackupFile(file);
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={backupChecking || backupRestoring}
            onClick={() => backupInputRef.current?.click()}
          >
            {backupChecking ? '校验中…' : '校验备份包'}
          </Button>
          <input
            ref={restoreInputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            aria-label="选择要还原的备份 zip 文件"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void restoreBackupFile(file);
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={backupChecking || backupRestoring}
            onClick={() => restoreInputRef.current?.click()}
          >
            {backupRestoring ? '还原中…' : '从备份还原'}
          </Button>
        </div>

        {backupCheckErr ? <ErrorNote error={backupCheckErr} /> : null}
        {restoreResult ? (
          <Callout tone="ok" title="整库已安全还原">
            <div className="grid gap-1">
              <span>
                已还原 {restoreResult.restored.projects} 个项目 · 附件 {restoreResult.restored.uploads} 份 · 底图资产{' '}
                {restoreResult.restored.siteAssets} 份
              </span>
              <span className="break-all text-[10.5px] opacity-80">
                还原前自动保护备份：{restoreResult.safetyBackup}
              </span>
            </div>
          </Callout>
        ) : null}
        {backupCheck ? (
          <Callout
            tone={backupCheck.ok ? 'ok' : 'warn'}
            title={backupCheck.ok ? '备份包完整可用' : '备份包存在问题'}
          >
            {backupCheck.ok ? (
              <span>
                数据库 {Math.round(backupCheck.sqliteBytes / 1024)} KB · 附件 {backupCheck.counts.uploads} 份 · 底图资产{' '}
                {backupCheck.counts.siteAssets} 份 · SHA256 {backupCheck.sha256.slice(0, 12)}…
              </span>
            ) : (
              <ul className="list-disc pl-4">
                {backupCheck.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </Callout>
        ) : null}
        <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[11px] leading-relaxed text-muted">
          <div>
            <strong className="text-ink">包含：</strong>
            <span className="font-mono">archai.sqlite</span>（全部项目与阶段产物）、
            <span className="font-mono">uploads/</span>、<span className="font-mono">site-assets/</span>。
          </div>
          <div>
            <strong className="text-ink">不含：</strong>
            <span className="font-mono">secrets.json</span>（AI API Key、生图密钥与 Windows Worker 令牌）。
          </div>
        </div>
        <p className="text-[11px] text-faint">
          手动恢复步骤详见备份 zip 内的 README.md（退出应用 → 覆盖 archai.sqlite / uploads/ / site-assets/）。
        </p>
      </Pane>
      {dialog}
    </>
  );
}
