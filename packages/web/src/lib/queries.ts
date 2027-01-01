// 数据钩子：所有读写集中在这里，视图不直接碰 fetch。
//
// 约定：
//   - 每个写操作都在成功后 invalidate 相关 query，界面自动刷新
//   - key 用数组形式（['zonings', projectId]），失效时按前缀批量刷
import { useContext, useMemo } from 'react';
import {
  QueryClientContext,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api, fetchSiteLayerAsset, type ImageGenStatus } from './api.js';
import type {
  AgentSessionDetail,
  AgentSessionSummary,
  AgentToolsResponse,
  Asset,
  Attachment,
  AuthSession,
  Case,
  ChainEntry,
  Debate,
  Health,
  Massing,
  Meta,
  Project,
  ProjectOverview,
  PublicSettings,
  Site,
  SiteAsset,
  SiteDxfImport,
  SitePdfImport,
  StyleRecord,
  Zone,
  Zoning,
} from './types.js';
import { isVectorLayer, type SiteLayer } from '@archai/core';

const qk = {
  meta: ['meta'] as const,
  health: ['health'] as const,
  projects: (includeArchived: boolean) => ['projects', includeArchived] as const,
  project: (id: number) => ['project', id] as const,
  overview: (id: number) => ['overview', id] as const,
  site: (id: number) => ['site', id] as const,
  siteAsset: (projectId: number, layerId: string, checksum: string | null) =>
    ['siteAsset', projectId, layerId, checksum ?? ''] as const,
  cases: (id: number) => ['cases', id] as const,
  debates: (id: number) => ['debates', id] as const,
  zonings: (id: number) => ['zonings', id] as const,
  massings: (id: number) => ['massings', id] as const,
  styles: (id: number) => ['styles', id] as const,
  chain: (id: number) => ['chain', id] as const,
  assets: (id: number) => ['assets', id] as const,
  attachments: (id: number) => ['attachments', id] as const,
  agentTools: ['agentTools'] as const,
  agentSessions: (projectId: number | null) => ['agentSessions', projectId] as const,
  agentSession: (sessionId: number) => ['agentSession', sessionId] as const,
  settings: ['settings'] as const,
  imageGenStatus: ['imageGenStatus'] as const,
  authSession: ['authSession'] as const,
};

export function useMeta() {
  return useQuery({
    queryKey: qk.meta,
    queryFn: () => api.get<Meta>('/meta'),
    staleTime: Infinity,
  });
}

export function useHealth() {
  return useQuery({
    queryKey: qk.health,
    queryFn: () => api.get<Health>('/health'),
    refetchInterval: 30_000,
  });
}

export function useProjects(includeArchived = false, enabled = true) {
  return useQuery({
    queryKey: qk.projects(includeArchived),
    queryFn: () => api.get<Project[]>(`/projects${includeArchived ? '?archived=1' : ''}`),
    enabled,
  });
}

export function useProject(id: number | null) {
  return useQuery({
    queryKey: qk.project(id ?? 0),
    queryFn: () => api.get<Project>(`/projects/${id}`),
    enabled: Boolean(id),
  });
}

export function useOverview(id: number | null) {
  return useQuery({
    queryKey: qk.overview(id ?? 0),
    queryFn: () => api.get<ProjectOverview>(`/projects/${id}/overview`),
    enabled: Boolean(id),
  });
}

export function useSite(projectId: number | null) {
  return useQuery({
    queryKey: qk.site(projectId ?? 0),
    queryFn: () => api.get<Site>(`/projects/${projectId}/site`),
    enabled: Boolean(projectId),
  });
}

/**
 * 只拉当前可见的矢量（DXF / SVG）几何资产；隐藏图层不请求，图层一显示才会挂上 query。
 * 资产 key 带 checksum，服务端换版本时前端会自动重新取，而不是继续画旧几何。
 */
export function useSiteLayerAssets(projectId: number | null, layers: SiteLayer[]) {
  const targets = layers.filter(
    (layer) => layer.visible && isVectorLayer(layer) && Boolean(layer.assetId),
  );
  const results = useQueries({
    queries: targets.map((layer) => ({
      queryKey: qk.siteAsset(projectId ?? 0, layer.id, layer.assetChecksum),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchSiteLayerAsset<SiteAsset>(projectId ?? 0, layer.id, signal),
      enabled: Boolean(projectId),
      staleTime: Infinity,
      gcTime: 5 * 60_000,
      retry: 1,
    })),
  });

  return useMemo(() => {
    const byLayer = new Map<string, SiteAsset>();
    const errors = new Map<string, Error>();
    const loading = new Set<string>();
    results.forEach((result, index) => {
      const layer = targets[index];
      if (!layer) return;
      if (result.data) byLayer.set(layer.id, result.data);
      if (result.error) errors.set(layer.id, result.error as Error);
      if (result.isLoading) loading.add(layer.id);
    });
    return { byLayer, errors, loading };
  }, [results, targets]);
}

export function useImportSiteDxf(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { attachmentId: number; name?: string; fit?: boolean }) =>
      api.post<SiteDxfImport>(`/projects/${projectId}/site/layers/import`, {
        ...input,
        kind: 'dxf',
        fit: input.fit ?? true,
      }),
    onSuccess: () => {
      if (!projectId) return;
      void qc.invalidateQueries({ queryKey: qk.site(projectId) });
      void qc.invalidateQueries({ queryKey: qk.overview(projectId) });
      void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      void qc.invalidateQueries({ queryKey: qk.project(projectId) });
      void qc.invalidateQueries({ queryKey: ['projects'] });
    },
  });
}

export function useImportSiteSvg(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { svgText: string; name?: string; fit?: boolean }) =>
      api.post<SiteDxfImport>(`/projects/${projectId}/site/layers/svg`, {
        ...input,
        fit: input.fit ?? true,
      }),
    onSuccess: () => {
      if (!projectId) return;
      void qc.invalidateQueries({ queryKey: qk.site(projectId) });
      void qc.invalidateQueries({ queryKey: qk.overview(projectId) });
      void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      void qc.invalidateQueries({ queryKey: qk.project(projectId) });
      void qc.invalidateQueries({ queryKey: ['projects'] });
    },
  });
}

export function useImportSitePdf(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      attachmentId: number;
      renderAttachmentId: number;
      page: number;
      pageCount: number;
      width: number;
      height: number;
      pageRotation: 0 | 90 | 180 | 270;
      name?: string;
      fit?: boolean;
    }) =>
      api.post<SitePdfImport>(`/projects/${projectId}/site/layers/pdf`, {
        ...input,
        fit: input.fit ?? true,
      }),
    onSuccess: () => {
      if (!projectId) return;
      void qc.invalidateQueries({ queryKey: qk.site(projectId) });
      void qc.invalidateQueries({ queryKey: qk.overview(projectId) });
      void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      void qc.invalidateQueries({ queryKey: qk.project(projectId) });
      void qc.invalidateQueries({ queryKey: ['projects'] });
    },
  });
}

export function useUpdateSitePdfPage(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      layerId: string;
      renderAttachmentId: number;
      page: number;
      width: number;
      height: number;
      pageRotation: 0 | 90 | 180 | 270;
    }) =>
      api.post<SitePdfImport>(
        `/projects/${projectId}/site/layers/${encodeURIComponent(input.layerId)}/pdf-page`,
        {
          renderAttachmentId: input.renderAttachmentId,
          page: input.page,
          width: input.width,
          height: input.height,
          pageRotation: input.pageRotation,
        },
      ),
    onSuccess: () => {
      if (!projectId) return;
      void qc.invalidateQueries({ queryKey: qk.site(projectId) });
      void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      void qc.invalidateQueries({ queryKey: qk.project(projectId) });
    },
  });
}

export function useCases(projectId: number | null) {
  return useQuery({
    queryKey: qk.cases(projectId ?? 0),
    queryFn: () => api.get<Case[]>(`/projects/${projectId}/cases`),
    enabled: Boolean(projectId),
  });
}

export function useDebates(projectId: number | null) {
  return useQuery({
    queryKey: qk.debates(projectId ?? 0),
    queryFn: () => api.get<Debate[]>(`/projects/${projectId}/debates`),
    enabled: Boolean(projectId),
  });
}

export function useZonings(projectId: number | null) {
  return useQuery({
    queryKey: qk.zonings(projectId ?? 0),
    queryFn: () => api.get<Zoning[]>(`/projects/${projectId}/zonings`),
    enabled: Boolean(projectId),
  });
}

export function useMassings(projectId: number | null) {
  return useQuery({
    queryKey: qk.massings(projectId ?? 0),
    queryFn: () => api.get<Massing[]>(`/projects/${projectId}/massings`),
    enabled: Boolean(projectId),
  });
}

export function useStyles(projectId: number | null) {
  return useQuery({
    queryKey: qk.styles(projectId ?? 0),
    queryFn: () => api.get<StyleRecord[]>(`/projects/${projectId}/styles`),
    enabled: Boolean(projectId),
  });
}

export function useChain(projectId: number | null) {
  return useQuery({
    queryKey: qk.chain(projectId ?? 0),
    queryFn: () => api.get<ChainEntry[]>(`/projects/${projectId}/chain`),
    enabled: Boolean(projectId),
  });
}

export function useAssets(projectId: number | null) {
  return useQuery({
    queryKey: qk.assets(projectId ?? 0),
    queryFn: () => api.get<Asset[]>(`/projects/${projectId}/assets`),
    enabled: Boolean(projectId),
  });
}

export function useAttachments(projectId: number | null) {
  return useQuery({
    queryKey: qk.attachments(projectId ?? 0),
    queryFn: () => api.get<Attachment[]>(`/projects/${projectId}/attachments`),
    enabled: Boolean(projectId),
  });
}

export function useAgentTools() {
  return useQuery({
    queryKey: qk.agentTools,
    queryFn: () => api.get<AgentToolsResponse>('/agent/tools'),
    staleTime: Infinity,
  });
}

// ── 写操作 ──

/** 写操作后统一失效：概览与项目列表都会变（counts / updated_at）。 */
function useInvalidateProject(projectId: number | null) {
  const qc = useQueryClient();
  return () => {
    if (projectId) void qc.invalidateQueries({ queryKey: qk.overview(projectId) });
    void qc.invalidateQueries({ queryKey: ['projects'] });
    void qc.invalidateQueries({ queryKey: ['project'] });
  };
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      name: string;
      brief?: string;
      site?: string;
      site_data?: Record<string, unknown>;
    }) => api.post<Project>('/projects', input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['projects'] }),
  });
}

export function useUpdateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: Record<string, unknown> }) =>
      api.patch<Project>(`/projects/${id}`, patch),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: qk.project(vars.id) });
      void qc.invalidateQueries({ queryKey: qk.overview(vars.id) });
      void qc.invalidateQueries({ queryKey: ['projects'] });
      // 任务书改动会写一条链记录
      void qc.invalidateQueries({ queryKey: qk.chain(vars.id) });
    },
  });
}

export function useUpdateSite(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      api.patch<Site>(`/projects/${projectId}/site`, patch),
    onSuccess: (_data) => {
      if (!projectId) return;
      void qc.invalidateQueries({ queryKey: qk.site(projectId) });
      void qc.invalidateQueries({ queryKey: qk.overview(projectId) });
      void qc.invalidateQueries({ queryKey: qk.project(projectId) });
      void qc.invalidateQueries({ queryKey: ['projects'] });
      void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
    },
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ ok: boolean }>(`/projects/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['projects'] }),
  });
}

export function useCreateZoning(projectId: number | null) {
  const invalidate = useInvalidateProject(projectId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      brief?: string;
      site?: string;
      site_data?: Record<string, unknown>;
      name?: string;
      strategy?: string;
      zones?: Zone[];
      analysis?: string;
      program_bindings?: Record<string, string[]>;
    }) => api.post<Zoning>(`/projects/${projectId}/zonings`, input),
    onSuccess: () => {
      invalidate();
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.zonings(projectId) });
        void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      }
    },
  });
}

export function useUpdateZoning(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: Record<string, unknown> }) =>
      api.patch<Zoning>(`/zonings/${id}`, patch),
    onSuccess: () => {
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.zonings(projectId) });
        void qc.invalidateQueries({ queryKey: qk.overview(projectId) });
      }
    },
  });
}

export function useDeleteZoning(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ ok: boolean; deleted: number }>(`/zonings/${id}`),
    onSuccess: () => {
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.zonings(projectId) });
        void qc.invalidateQueries({ queryKey: qk.overview(projectId) });
      }
    },
  });
}

export function useDuplicateZoning(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.post<Zoning>(`/zonings/${id}/duplicate`),
    onSuccess: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: qk.zonings(projectId) });
    },
  });
}

export function useCreateMassing(projectId: number | null) {
  const invalidate = useInvalidateProject(projectId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { zoning_id?: number | null }) =>
      api.post<Massing>(`/projects/${projectId}/massings`, input),
    onSuccess: () => {
      invalidate();
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.massings(projectId) });
        void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      }
    },
  });
}

export function useUpdateMassing(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: Record<string, unknown> }) =>
      api.patch<Massing>(`/massings/${id}`, patch),
    onSuccess: () => {
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.massings(projectId) });
        void qc.invalidateQueries({ queryKey: qk.overview(projectId) });
      }
    },
  });
}

export function useDeleteMassing(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ ok: boolean }>(`/massings/${id}`),
    onSuccess: () => {
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.massings(projectId) });
        void qc.invalidateQueries({ queryKey: qk.overview(projectId) });
      }
    },
  });
}

export function useDuplicateMassing(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.post<Massing>(`/massings/${id}/duplicate`),
    onSuccess: () => {
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.massings(projectId) });
        void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      }
    },
  });
}

export function useCreateCase(projectId: number | null) {
  const invalidate = useInvalidateProject(projectId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      title: string;
      content?: string;
      url?: string;
      source?: string;
      note?: string;
      tags?: string[];
      external_meta?: Record<string, unknown>;
      category_shape?: string;
      category_function?: string;
      coverUrl?: string;
      classify?: boolean;
    }) => api.post<Case>(`/projects/${projectId}/cases`, input),
    onSuccess: () => {
      invalidate();
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.cases(projectId) });
        void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      }
    },
  });
}

export function useFetchCase(projectId: number | null) {
  const invalidate = useInvalidateProject(projectId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (url: string) =>
      api.post<{ case: Case; images: number }>(`/projects/${projectId}/cases/fetch`, { url }),
    onSuccess: () => {
      invalidate();
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.cases(projectId) });
        void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      }
    },
  });
}

export function useUpdateCase(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: Record<string, unknown> }) =>
      api.patch<Case>(`/cases/${id}`, patch),
    onSuccess: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: qk.cases(projectId) });
    },
  });
}

export function useDeleteCase(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ ok: boolean }>(`/cases/${id}`),
    onSuccess: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: qk.cases(projectId) });
    },
  });
}

export function useClassifyCase(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      api.post<Case & { classification: unknown }>(`/cases/${id}/classify`),
    onSuccess: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: qk.cases(projectId) });
    },
  });
}

export function useCreateDebate(projectId: number | null) {
  const invalidate = useInvalidateProject(projectId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      direction: string;
      case_ids?: number[];
      mode?: 'single' | 'ab';
      optionA?: string;
      optionB?: string;
      roles?: {
        id: string;
        name: string;
        dimension: string;
        persona: string;
        weight: number;
        custom?: boolean;
      }[];
    }) => api.post<Debate>(`/projects/${projectId}/debates`, input),
    onSuccess: () => {
      invalidate();
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.debates(projectId) });
        void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      }
    },
  });
}

export function usePostDebateMessage(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      channel,
      content,
      targetRoleId,
    }: {
      id: number;
      channel: 'group' | 'private';
      content: string;
      targetRoleId?: string;
    }) =>
      api.post<Debate>(`/debates/${id}/messages`, {
        channel,
        content,
        targetRoleId,
      }),
    onSuccess: () => {
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.debates(projectId) });
      }
    },
  });
}

export function useUpdateDebate(projectId: number | null) {
  const invalidate = useInvalidateProject(projectId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: number;
      patch: {
        resolution?: string;
        roles?: Debate['roles'];
        rounds?: Debate['rounds'];
        decision?: Debate['decision'];
        syncToProject?: boolean;
        syncToChecklist?: boolean;
      };
    }) => api.patch<Debate>(`/debates/${id}`, patch),
    onSuccess: (_data, vars) => {
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.debates(projectId) });
        if (vars.patch.syncToProject) {
          invalidate();
          void qc.invalidateQueries({ queryKey: qk.project(projectId) });
          void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
        }
      }
    },
  });
}

export function useDeleteDebate(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ ok: boolean }>(`/debates/${id}`),
    onSuccess: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: qk.debates(projectId) });
    },
  });
}

export function useCreateStyle(projectId: number | null) {
  const invalidate = useInvalidateProject(projectId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { enabledDims?: string[] }) =>
      api.post<StyleRecord>(`/projects/${projectId}/styles`, input),
    onSuccess: () => {
      invalidate();
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.styles(projectId) });
        void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      }
    },
  });
}

export function useDeleteStyle(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ ok: boolean }>(`/styles/${id}`),
    onSuccess: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: qk.styles(projectId) });
    },
  });
}

export function useAppendChain(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { kind?: string; title: string; body?: string }) =>
      api.post<ChainEntry>(`/projects/${projectId}/chain`, input),
    onSuccess: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
    },
  });
}

export function useDeleteChain(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ ok: boolean }>(`/chain/${id}`),
    onSuccess: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
    },
  });
}

export function useCreateAsset(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      name: string;
      kind?: string;
      path?: string;
      url?: string;
      note?: string;
      tags?: string[];
    }) => api.post<Asset>(`/projects/${projectId}/assets`, input),
    onSuccess: () => {
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.assets(projectId) });
        void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      }
    },
  });
}

export function useDeleteAsset(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ ok: boolean }>(`/assets/${id}`),
    onSuccess: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: qk.assets(projectId) });
    },
  });
}

export function useUploadAttachment(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      // 用 FileReader 而不是把 Uint8Array 展开进 String.fromCharCode：
      // 后者对 30 MB 的图会直接撞调用栈上限，改成浏览器原生 base64 编码。
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? '');
          const comma = result.indexOf(',');
          resolve(comma >= 0 ? result.slice(comma + 1) : result);
        };
        reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
        reader.readAsDataURL(file);
      });
      return api.post<Attachment>(`/projects/${projectId}/attachments`, {
        name: file.name,
        mime: file.type,
        data: base64,
      });
    },
    onSuccess: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: qk.attachments(projectId) });
    },
  });
}

export function useDeleteAttachment(projectId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ ok: boolean }>(`/attachments/${id}`),
    onSuccess: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: qk.attachments(projectId) });
    },
  });
}

export function useSettings() {
  return useQuery({
    queryKey: qk.settings,
    queryFn: () => api.get<PublicSettings>('/settings'),
    staleTime: 30_000,
  });
}

export function useImageGenStatus() {
  return useQuery({
    queryKey: qk.imageGenStatus,
    queryFn: () => api.get<ImageGenStatus>('/ai/image-gen/status'),
    staleTime: 30_000,
  });
}

export function useAuthSession() {
  return useQuery({
    queryKey: qk.authSession,
    queryFn: () => api.get<AuthSession>('/auth/session'),
    staleTime: 30_000,
    retry: 0,
  });
}

export function useSendCode() {
  return useMutation({
    mutationFn: (input: { email: string; gatewayUrl?: string }) =>
      api.post<{ ok: boolean; sent: boolean; devCode?: string }>('/auth/send-code', input),
  });
}

export function useRegisterAuth() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      email: string;
      password: string;
      code: string;
      termsAccepted: boolean;
      displayName?: string;
      gatewayUrl?: string;
    }) => api.post<AuthSession>('/auth/register', input),
    onSuccess: (session) => {
      qc.setQueryData(qk.authSession, session);
      void qc.invalidateQueries({ queryKey: qk.settings });
      void qc.invalidateQueries({ queryKey: qk.health });
      void qc.invalidateQueries({ queryKey: qk.agentTools });
    },
  });
}

export function useLoginAuth() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string; gatewayUrl?: string }) =>
      api.post<AuthSession>('/auth/login', input),
    onSuccess: (session) => {
      qc.setQueryData(qk.authSession, session);
      void qc.invalidateQueries({ queryKey: qk.settings });
      void qc.invalidateQueries({ queryKey: qk.health });
      void qc.invalidateQueries({ queryKey: qk.agentTools });
    },
  });
}

export function useRedeemCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { code: string; gatewayUrl?: string }) =>
      api.post<AuthSession>('/auth/redeem', input),
    onSuccess: (session) => {
      qc.setQueryData(qk.authSession, session);
      void qc.invalidateQueries({ queryKey: qk.settings });
      void qc.invalidateQueries({ queryKey: qk.health });
      void qc.invalidateQueries({ queryKey: qk.agentTools });
    },
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { displayName?: string; gatewayUrl?: string }) =>
      api.patch<AuthSession>('/auth/profile', input),
    onSuccess: (session) => {
      qc.setQueryData(qk.authSession, session);
      void qc.invalidateQueries({ queryKey: qk.settings });
    },
  });
}

export function useGuestAuth() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { displayName?: string } = {}) =>
      api.post<AuthSession>('/auth/guest', input),
    onSuccess: (session) => {
      qc.setQueryData(qk.authSession, session);
      void qc.invalidateQueries({ queryKey: qk.settings });
      void qc.invalidateQueries({ queryKey: qk.health });
      void qc.invalidateQueries({ queryKey: qk.agentTools });
    },
  });
}

export function useLogoutAuth() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<AuthSession>('/auth/logout', {}),
    onSuccess: (session) => {
      qc.setQueryData(qk.authSession, session);
      void qc.invalidateQueries({ queryKey: qk.settings });
      void qc.invalidateQueries({ queryKey: qk.health });
      void qc.invalidateQueries({ queryKey: qk.agentTools });
    },
  });
}

export function useDuplicateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: number; name?: string }) =>
      api.post<Project>(`/projects/${input.id}/duplicate`, input.name ? { name: input.name } : {}),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['projects'] });
    },
  });
}

export function useAgentSessions(projectId: number | null) {
  return useQuery({
    queryKey: qk.agentSessions(projectId),
    queryFn: () =>
      api.get<AgentSessionSummary[]>(
        `/agent/sessions${projectId ? `?projectId=${projectId}` : ''}`,
      ),
  });
}

export function useAgentSession(sessionId: number | null) {
  return useQuery({
    queryKey: qk.agentSession(sessionId ?? 0),
    queryFn: () => api.get<AgentSessionDetail>(`/agent/sessions/${sessionId}`),
    enabled: Boolean(sessionId),
  });
}

export function useCreateAgentSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { projectId?: number | null; title?: string; allowWrite?: boolean } = {}) =>
      api.post<AgentSessionSummary>('/agent/sessions', input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['agentSessions'] });
    },
  });
}

export function useUpdateAgentSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      id: number;
      patch: { title?: string; pinned?: boolean; allowWrite?: boolean; projectId?: number | null };
    }) => api.patch<AgentSessionSummary>(`/agent/sessions/${input.id}`, input.patch),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ['agentSessions'] });
      void qc.invalidateQueries({ queryKey: qk.agentSession(vars.id) });
    },
  });
}

export function useDeleteAgentSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ deleted: boolean }>(`/agent/sessions/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['agentSessions'] });
    },
  });
}

/**
 * 安全读取 QueryClient：在未包裹 QueryClientProvider 的独立单测中返回 undefined 而非抛错。
 */
export function useOptionalQueryClient(): QueryClient | undefined {
  return useContext(QueryClientContext);
}

const PREFETCH_STALE_MS = 30_000;

export function prefetchProjectEntry(qc: QueryClient | undefined, projectId: number): void {
  if (!qc || !projectId) return;
  void qc.prefetchQuery({
    queryKey: qk.project(projectId),
    queryFn: () => api.get<Project>(`/projects/${projectId}`),
    staleTime: PREFETCH_STALE_MS,
  });
  void qc.prefetchQuery({
    queryKey: qk.overview(projectId),
    queryFn: () => api.get<ProjectOverview>(`/projects/${projectId}/overview`),
    staleTime: PREFETCH_STALE_MS,
  });
  void qc.prefetchQuery({
    queryKey: qk.site(projectId),
    queryFn: () => api.get<Site>(`/projects/${projectId}/site`),
    staleTime: PREFETCH_STALE_MS,
  });
}

export function prefetchProjectStage(
  qc: QueryClient | undefined,
  projectId: number,
  stage: string,
): void {
  if (!qc || !projectId) return;
  switch (stage) {
    case 'site':
      void qc.prefetchQuery({
        queryKey: qk.site(projectId),
        queryFn: () => api.get<Site>(`/projects/${projectId}/site`),
        staleTime: PREFETCH_STALE_MS,
      });
      break;
    case 'cases':
      void qc.prefetchQuery({
        queryKey: qk.cases(projectId),
        queryFn: () => api.get<Case[]>(`/projects/${projectId}/cases`),
        staleTime: PREFETCH_STALE_MS,
      });
      break;
    case 'debate':
      void qc.prefetchQuery({
        queryKey: qk.debates(projectId),
        queryFn: () => api.get<Debate[]>(`/projects/${projectId}/debates`),
        staleTime: PREFETCH_STALE_MS,
      });
      break;
    case 'zoning':
      void qc.prefetchQuery({
        queryKey: qk.zonings(projectId),
        queryFn: () => api.get<Zoning[]>(`/projects/${projectId}/zonings`),
        staleTime: PREFETCH_STALE_MS,
      });
      break;
    case 'massing':
      void qc.prefetchQuery({
        queryKey: qk.massings(projectId),
        queryFn: () => api.get<Massing[]>(`/projects/${projectId}/massings`),
        staleTime: PREFETCH_STALE_MS,
      });
      break;
    case 'style':
      void qc.prefetchQuery({
        queryKey: qk.styles(projectId),
        queryFn: () => api.get<StyleRecord[]>(`/projects/${projectId}/styles`),
        staleTime: PREFETCH_STALE_MS,
      });
      break;
    case 'chain':
      void qc.prefetchQuery({
        queryKey: qk.chain(projectId),
        queryFn: () => api.get<ChainEntry[]>(`/projects/${projectId}/chain`),
        staleTime: PREFETCH_STALE_MS,
      });
      break;
    case 'assets':
      void qc.prefetchQuery({
        queryKey: qk.assets(projectId),
        queryFn: () => api.get<Asset[]>(`/projects/${projectId}/assets`),
        staleTime: PREFETCH_STALE_MS,
      });
      void qc.prefetchQuery({
        queryKey: qk.attachments(projectId),
        queryFn: () => api.get<Attachment[]>(`/projects/${projectId}/attachments`),
        staleTime: PREFETCH_STALE_MS,
      });
      break;
    case 'deepen':
      void qc.prefetchQuery({
        queryKey: qk.project(projectId),
        queryFn: () => api.get<Project>(`/projects/${projectId}`),
        staleTime: PREFETCH_STALE_MS,
      });
      void qc.prefetchQuery({
        queryKey: qk.massings(projectId),
        queryFn: () => api.get<Massing[]>(`/projects/${projectId}/massings`),
        staleTime: PREFETCH_STALE_MS,
      });
      void qc.prefetchQuery({
        queryKey: qk.overview(projectId),
        queryFn: () => api.get<ProjectOverview>(`/projects/${projectId}/overview`),
        staleTime: PREFETCH_STALE_MS,
      });
      break;
    default:
      break;
  }
}
