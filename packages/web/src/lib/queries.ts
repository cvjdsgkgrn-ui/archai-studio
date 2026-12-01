// 数据钩子：所有读写集中在这里，视图不直接碰 fetch。
//
// 约定：
//   - 每个写操作都在成功后 invalidate 相关 query，界面自动刷新
//   - key 用数组形式（['zonings', projectId]），失效时按前缀批量刷
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api.js';
import type {
  AgentResult,
  AgentToolsResponse,
  Asset,
  Attachment,
  Case,
  ChainEntry,
  Debate,
  Health,
  Massing,
  Meta,
  Project,
  ProjectOverview,
  StyleRecord,
  Zoning,
} from './types.js';

const qk = {
  meta: ['meta'] as const,
  health: ['health'] as const,
  projects: (includeArchived: boolean) => ['projects', includeArchived] as const,
  project: (id: number) => ['project', id] as const,
  overview: (id: number) => ['overview', id] as const,
  cases: (id: number) => ['cases', id] as const,
  debates: (id: number) => ['debates', id] as const,
  zonings: (id: number) => ['zonings', id] as const,
  massings: (id: number) => ['massings', id] as const,
  styles: (id: number) => ['styles', id] as const,
  chain: (id: number) => ['chain', id] as const,
  assets: (id: number) => ['assets', id] as const,
  attachments: (id: number) => ['attachments', id] as const,
  agentTools: ['agentTools'] as const,
};

export function useMeta() {
  return useQuery({ queryKey: qk.meta, queryFn: () => api.get<Meta>('/meta'), staleTime: Infinity });
}

export function useHealth() {
  return useQuery({ queryKey: qk.health, queryFn: () => api.get<Health>('/health'), refetchInterval: 30_000 });
}

export function useProjects(includeArchived = false) {
  return useQuery({
    queryKey: qk.projects(includeArchived),
    queryFn: () => api.get<Project[]>(`/projects${includeArchived ? '?archived=1' : ''}`),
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
    mutationFn: (input: { name: string; brief?: string; site?: string; site_data?: Record<string, unknown> }) =>
      api.post<Project>('/projects', input),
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
    mutationFn: (input: { brief?: string; site?: string; site_data?: Record<string, unknown>; name?: string }) =>
      api.post<Zoning>(`/projects/${projectId}/zonings`, input),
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
      if (projectId) void qc.invalidateQueries({ queryKey: qk.zonings(projectId) });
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
      if (projectId) void qc.invalidateQueries({ queryKey: qk.massings(projectId) });
    },
  });
}

export function useCreateCase(projectId: number | null) {
  const invalidate = useInvalidateProject(projectId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { title: string; content?: string; url?: string; note?: string; classify?: boolean }) =>
      api.post<Case>(`/projects/${projectId}/cases`, input),
    onSuccess: () => {
      invalidate();
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.cases(projectId) });
        void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
      }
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
    mutationFn: (id: number) => api.post<Case & { classification: unknown }>(`/cases/${id}/classify`),
    onSuccess: () => {
      if (projectId) void qc.invalidateQueries({ queryKey: qk.cases(projectId) });
    },
  });
}

export function useCreateDebate(projectId: number | null) {
  const invalidate = useInvalidateProject(projectId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { direction: string; case_ids?: number[] }) =>
      api.post<Debate>(`/projects/${projectId}/debates`, input),
    onSuccess: () => {
      invalidate();
      if (projectId) {
        void qc.invalidateQueries({ queryKey: qk.debates(projectId) });
        void qc.invalidateQueries({ queryKey: qk.chain(projectId) });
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
    mutationFn: (input: { name: string; kind?: string; path?: string; url?: string; note?: string; tags?: string[] }) =>
      api.post<Asset>(`/projects/${projectId}/assets`, input),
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
      // 后端接受 base64（走 JSON 路径）：大文件应该改走 raw body，那是后续优化项。
      const buffer = await file.arrayBuffer();
      const base64 = btoa(String.fromCharCode(...new Uint8Array(buffer)));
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

export function useRunAgent() {
  return useMutation({
    mutationFn: (input: {
      projectId: number | null;
      question: string;
      allowWrite?: boolean;
      history?: { role: 'user' | 'assistant'; content: string }[];
    }) => api.post<AgentResult>('/agent/run', input),
  });
}