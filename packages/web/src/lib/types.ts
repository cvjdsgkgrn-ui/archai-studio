// 前端类型：只声明界面用到的字段，不复制后端全套 schema。
//
// 为什么不全量复制：后端加了列而前端没用到时，全量类型会让前端跟着变；
// 这里只写「界面真的读了」的字段，多出来的字段自然被忽略。
import type { ProjectSite, SiteLayer, SiteLayerAsset, StageDef, StageStatus } from '@archai/core';

/** 场地 API 与 core 的 ProjectSite 同形；前端不另造一套字段。 */
export type Site = ProjectSite;

/** 独立底图资产：源单位几何，图层 transform 在外层。 */
export type SiteAsset = SiteLayerAsset;

/** 服务端 DXF 导入结果；layer 已经写进 site.layers。 */
export interface SiteDxfImport {
  layer: SiteLayer;
  report: {
    assetId: string;
    checksum: string;
    byteSize: number;
    entityCount: number;
    pointCount: number;
    units: string;
    unitScale: number;
    bounds: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number } | null;
    vectorLayers: SiteLayer['vectorLayers'];
    warnings: string[];
  };
}

/** 服务端登记 PDF 后的返回；渲染图已经作为独立附件落盘。 */
export interface SitePdfImport {
  layer: SiteLayer;
}

export interface Project {
  id: number;
  name: string;
  brief: string | null;
  site: string | null;
  site_data: Record<string, unknown>;
  archived: number | null;
  created_at: string | null;
  updated_at: string | null;
  case_count?: number;
  zoning_count?: number;
  image_count?: number;
}

export interface StageStaleInfo {
  reasons: string[];
  upstream: string[];
}

export interface ProjectOverview {
  project: Project;
  counts: Record<string, number>;
  latest: {
    zoning: Zoning | null;
    massing: Massing | null;
    debate: Debate | null;
    style: StyleRecord | null;
  };
  stages: Record<string, StageStatus>;
  stale?: Record<string, StageStaleInfo>;
}

export interface Zone {
  id: string;
  label: string;
  kind: string;
  weight: number;
  floors: number;
  x: number;
  y: number;
  w: number;
  h: number;
  area: number;
  color: string;
  note: string;
  polygon?: { x: number; y: number }[];
}

interface ClampAdjustment {
  target: string;
  field: string;
  requested: unknown;
  applied: unknown;
  reason: string;
}

export interface Zoning {
  id: number;
  project_id: number;
  name: string;
  analysis: string;
  zones: Zone[];
  svg: string;
  strategy: string;
  site_w: number;
  site_d: number;
  site_area: number;
  revision: number;
  zone_count: number;
  legacy_note: string;
  site_data?: Record<string, unknown>;
  adjustments?: ClampAdjustment[];
  created_at: string;
}

export type RoofType = 'flat' | 'shed' | 'gable' | 'hip';

export interface MassingRoof {
  type: RoofType;
  height: number;
}

export interface MassingBlock {
  id: string;
  label: string;
  kind?: 'volume' | 'support';
  mW: number;
  mD: number;
  ox: number;
  oy: number;
  layers: number;
  floorH: number;
  heights: number[];
  mH: number;
  baseElev: number;
  color: string;
  note: string;
  levelId?: string;
  levelName?: string;
  polygon?: { x: number; y: number }[];
  insets?: { n: number; s: number; e: number; w: number }[];
  rotDeg?: number;
  roof?: MassingRoof;
}

export interface MassingFormMeta {
  preset?: string;
  preferred?: boolean;
  designNotes?: string;
  facade?: {
    enabled: boolean;
    style: 'fin' | 'eave' | 'louver';
    spacing: number;
    depth: number;
  };
}

export interface Massing {
  id: number;
  project_id: number;
  zoning_id: number | null;
  name: string;
  blocks: MassingBlock[];
  levels: { id: string; name: string; elev: number }[];
  rules: {
    summary?: {
      blocks?: number;
      gfa?: number;
      maxHeight?: number;
      far?: number;
      footprint?: number;
    };
    site?: { width?: number; depth?: number; area?: number };
    tip?: string;
    formMeta?: MassingFormMeta;
  };
  total_floor_area: number;
  revision?: number;
  adjustments?: ClampAdjustment[];
  created_at: string;
}

export interface Case {
  id: number;
  project_id: number;
  title: string;
  url: string;
  source: string;
  content: string;
  note: string;
  tags: string[];
  external_meta?: Record<string, unknown>;
  category_shape: string;
  category_function: string;
  image_count: number;
  cover_image_id?: number | null;
  created_at: string;
}

export interface DebateRoleSpec {
  id: string;
  name: string;
  dimension: string;
  persona: string;
  weight: number;
  color?: string;
  avatar?: string;
  custom?: boolean;
}

export interface DebateChatMessage {
  id: string;
  channel: 'group' | 'private';
  sender: 'user' | 'role' | 'generalist';
  roleId?: string;
  roleName: string;
  content: string;
  stance?: 'support' | 'oppose' | 'neutral';
  offline?: boolean;
  createdAt: string;
}

export interface DebateDecision {
  locked: boolean;
  chosenOption: 'A' | 'B' | 'hybrid' | '';
  spacePrinciples: string[];
  hardConstraints: string[];
  openRisks: string[];
  syncedAt?: string;
}

interface DebateRound {
  dimension: string;
  roleId?: string;
  roleName?: string;
  pro: string;
  con: string;
  stance: 'support' | 'oppose' | 'neutral';
  weight: number;
  offline?: boolean;
}

export interface Debate {
  id: number;
  project_id: number;
  direction: string;
  mode?: 'single' | 'ab';
  optionA?: string;
  optionB?: string;
  roles?: DebateRoleSpec[];
  rounds: DebateRound[];
  groupMessages?: DebateChatMessage[];
  privateMessages?: DebateChatMessage[];
  decision?: DebateDecision | null;
  resolution: string;
  confidence: number;
  model: string;
  case_ids: number[];
  created_at: string;
}

export interface StyleRecord {
  id: number;
  project_id: number;
  dims: { label: string; score: number; hits?: string[] }[];
  leading: string[];
  suggestion: string;
  mode: string;
  created_at: string;
}

export interface ChainEntry {
  id: number;
  project_id: number;
  seq: number;
  kind: string;
  title: string;
  body: string;
  ref_type: string;
  ref_id: number | null;
  created_at: string;
}

export interface Asset {
  id: number;
  project_id: number;
  name: string;
  kind: string;
  path: string;
  url: string;
  note: string;
  tags: string[];
  created_at: string;
}

export interface Attachment {
  id: number;
  project_id: number;
  name: string;
  kind: string;
  url: string;
  size: number;
  note: string;
  mime: string;
  created_at: string;
}

export interface Meta {
  version: string;
  stages: StageDef[];
  styleDims: { key: string; label: string }[];
  shapeDims: string[];
  functionDims: string[];
  zoneKinds: { key: string; label: string }[];
  componentTypes: { key: string; label: string }[];
  imageGroups: { key: string; label: string }[];
  chainKinds: { key: string; label: string }[];
  assetKinds: { key: string; label: string }[];
  debateDimensions: { key: string; label: string; hint: string }[];
}

export interface Health {
  ok: boolean;
  version: string;
  uptime: number;
  ai: { provider: string; offline: boolean; model?: string };
  db: string;
  dataDir: string;
}

interface WalletInfo {
  plan: string;
  balance: number;
  status: string;
  dailyCap: number;
  dailyUsed: number;
  maxConcurrency: number;
}

export interface AuthSession {
  mode: 'guest' | 'gateway';
  loggedIn: boolean;
  email: string;
  displayName: string;
  avatarText: string;
  plan: string;
  activatedAt: string;
  hasToken: boolean;
  gatewayUrl: string;
  machineId: string;
  wallet: WalletInfo | null;
  walletError: string | null;
}

export interface ImageGenSettings {
  provider: 'disabled' | 'openai' | 'gemini';
  baseUrl: string;
  model: string;
  size: string;
  quality: string;
  useReferenceImage: boolean;
  reuseAiKey: boolean;
  timeoutMs: number;
  hasKey: boolean;
}

export interface PublicSettings {
  ai: {
    provider: string;
    baseUrl: string;
    model: string;
    temperature: number;
    timeoutMs: number;
    maxTokens: number;
    hasKey: boolean;
  };
  gateway: { baseUrl: string; useGatewayKey: boolean; model: string; hasKey: boolean };
  account: { baseUrl: string; plan: string; activatedAt: string; hasToken: boolean; mode?: string; email?: string; displayName?: string };
  ui: { theme: string; density: string; showGrid: boolean };
  style: { enabledDims: string[] };
  map?: { customTileUrl: string };
  imageGen?: ImageGenSettings;
  backcheck?: {
    areaPct: number;
    heightPct: number;
    coveragePct: number;
    elevationMm: number;
    redrawPct: number;
  };
  worker?: {
    enabled: boolean;
    url: string;
    timeoutMs: number;
    hasToken: boolean;
  };
}

interface AgentTool {
  name: string;
  description: string;
  tier: 'read' | 'compute' | 'write-data';
  parameters: { type: string; properties: Record<string, unknown>; required: string[] };
}

export interface AgentToolsResponse {
  tools: AgentTool[];
  forbidden: { what: string; examples: string[]; reason: string }[];
  ai: { provider: string; model: string; hasKey: boolean; ready: boolean; hint: string };
}

export interface AgentStep {
  round: number;
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  result: unknown;
  blocked?: boolean;
}

interface AgentResult {
  reply: string;
  steps: AgentStep[];
  rounds: number;
  offline: boolean;
  model: string;
  sessionId?: number;
}

export interface AgentSessionSummary {
  id: number;
  project_id: number | null;
  title: string;
  allow_write: number;
  pinned: number;
  created_at: string;
  updated_at: string;
  message_count?: number;
  last_preview?: string;
}

interface AgentMessage {
  id: number;
  session_id: number;
  role: 'user' | 'assistant';
  content: string;
  steps: AgentStep[];
  rounds: number;
  offline: boolean;
  model: string;
  created_at: string;
}

export interface AgentSessionDetail extends AgentSessionSummary {
  messages: AgentMessage[];
}

export type AgentStreamEvent =
  | { type: 'start'; sessionId?: number; offline: boolean; model: string }
  | { type: 'step'; step: AgentStep }
  | { type: 'done'; result: AgentResult }
  | { type: 'error'; error: string };
