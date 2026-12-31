// 体块三维工作台视口：真场景 + 轨道相机 + 直接推拉/顶点塑形 + 实时日照阴影 + 剖切面 + 渲染模式。
//
// 为什么单独一个组件：three.js 只在这个阶段加载，首屏不背 150 KB。
// 渲染器与相机生命周期只绑 siteW/siteD，体块增删改只重建动态几何组，编辑时不丢视角。
import {
  buildFacade,
  footprintOf,
  type BuildableRect,
  type FacadeStyle,
  type MassingBlock as CoreMassingBlock,
  type SiteContextBuilding,
} from '@archai/core';
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  blockTotalHeight,
  ensureBlockPolygon,
  insertPolygonVertex,
  moveBlock,
  movePolygonVertex,
  pushPullBlockHeight,
  resizeBlockEdge,
  type ResizeEdge,
  type SnapStep,
} from '../lib/massing-edit.js';
import {
  computeClipPlaneSpec,
  computeSunPosition,
  formatSolarHour,
  SOLAR_TERMS,
  type ClipAxis,
  type RenderStyle,
  type SolarTerm,
} from '../lib/massing-env.js';
import {
  evaluateBlockCompliance,
  formatComplianceBadge,
  type BlockCompliance,
} from '../lib/massing-compliance.js';
import {
  buildPolygonRoofTriangles,
  buildRoofTriangles,
  facadeQuadsToPositions,
  normalizeRotDeg,
} from '../lib/massing-form.js';
import { isAgentDrawerOpen } from '../lib/agent-stage-prompts.js';
import { exportObjectAsGltf } from '../lib/massing-export.js';
import {
  RENDER_ATMOSPHERE_META,
  type SiteEnvironmentSpec,
  type SiteEnvItem,
} from '../lib/site-environment.js';
import type { MassingBlock } from '../lib/types.js';

export type MassingEditMode = 'transform' | 'vertex';

export interface MassingViewerHandle {
  exportModel: (format: 'glb' | 'gltf', filename: string) => Promise<{ bytes: number; filename: string }>;
  capturePng: () => Promise<Blob>;
  captureRenderPng: (titleText?: string) => Promise<Blob>;
}

type ViewPreset = 'axo' | 'top' | 'south';
type GizmoKind =
  | 'move'
  | 'push-pull'
  | `resize:${ResizeEdge}`
  | `vertex:${number}`
  | `insert-vertex:${number}`;

/** 数字键到视角的映射：1 轴测 / 2 顶视 / 3 南立面。 */
const KEY_TO_PRESET: Record<string, ViewPreset> = {
  '1': 'axo',
  '2': 'top',
  '3': 'south',
};

const cssVar = (name: string, fallback: string): string => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!v) return fallback;
  // three.Color 只识别 6 位 hex，不识别 Tailwind/LightningCSS 压出的 8 位 #rrggbbaa
  if (/^#[0-9a-fA-F]{8}$/.test(v)) return v.slice(0, 7);
  return v;
};

function blockVolume(b: MassingBlock): number {
  let vol = 0;
  for (let i = 0; i < b.layers; i += 1) {
    const fp = footprintOf(b, i);
    const fh = b.heights?.[i] ?? b.floorH;
    vol += fp.area * fh;
  }
  return vol;
}

/** 由米制 2D 多边形（X 东、Y→世界 Z）沿 Y 轴向上挤出单层实体。 */
function extrudePolygonFloor(
  polygon: readonly { x: number; y: number }[],
  fh: number,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  polygon.forEach((p, idx) => {
    if (idx === 0) shape.moveTo(p.x, -p.y);
    else shape.lineTo(p.x, -p.y);
  });
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: fh, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/** 每层一条水平轮廓线，体块才看得出楼层，而不是一块实心色。 */
function floorLines(b: MassingBlock, height: number): THREE.BufferGeometry {
  const positions: number[] = [];
  let y = -height / 2;
  const heights =
    b.heights?.length === b.layers ? b.heights : Array.from({ length: b.layers }, () => b.floorH);
  const anchorX = b.ox + b.mW / 2;
  const anchorZ = b.oy + b.mD / 2;
  for (let i = 0; i <= b.layers; i += 1) {
    const fp = footprintOf(b, Math.max(0, Math.min(i, b.layers - 1)));
    const y0 = y + 0.01;
    const corners: [number, number][] =
      fp.polygon && fp.polygon.length >= 3
        ? fp.polygon.map((p) => [p.x - anchorX, p.y - anchorZ])
        : [
            [fp.ox - anchorX, fp.oy - anchorZ],
            [fp.ox + fp.w - anchorX, fp.oy - anchorZ],
            [fp.ox + fp.w - anchorX, fp.oy + fp.d - anchorZ],
            [fp.ox - anchorX, fp.oy + fp.d - anchorZ],
          ];
    corners.forEach(([px, pz], k) => {
      const next = corners[(k + 1) % corners.length] ?? corners[0]!;
      positions.push(px, y0, pz, next[0], y0, next[1]);
    });
    y += heights[i] ?? b.floorH;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

function disposeGroups(groups: THREE.Group[]) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  for (const group of groups) {
    while (group.children.length > 0) {
      const child = group.children[0]!;
      group.remove(child);
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) geometries.add(mesh.geometry);
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) {
          mat.forEach((m) => materials.add(m));
        } else if (mat) {
          materials.add(mat);
        }
      });
    }
  }

  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
}

interface SceneRuntime {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  groundMaterial: THREE.MeshStandardMaterial;
  groundMesh: THREE.Mesh;
  blockGroup: THREE.Group;
  envGroup: THREE.Group;
  gizmoGroup: THREE.Group;
  siteOverlayGroup: THREE.Group;
  clipGroup: THREE.Group;
  blockMeshes: THREE.Mesh[];
  gizmoMeshes: THREE.Mesh[];
  applyView: (kind: ViewPreset) => void;
  syncStaticTheme: (style: RenderStyle) => void;
}

interface DragState {
  kind: GizmoKind;
  blockId: string;
  startBlock: MassingBlock;
  latestBlock: MassingBlock;
  plane: THREE.Plane;
  startHit: THREE.Vector3;
  shiftKey: boolean;
}

/** 程序化生成场地环境 3D 构件（阔叶树/针叶树/灌木/镜面水景/广场/道路/路灯），支持随体块同步导出 GLB。 */
function populateSiteEnvironmentGroup(
  envGroup: THREE.Group,
  siteEnv: SiteEnvironmentSpec,
  renderStyle: RenderStyle,
  clippingPlanes: THREE.Plane[],
) {
  if (!siteEnv.enabled || siteEnv.items.length === 0) return;
  const isClay = siteEnv.atmosphere === 'clay-model' || renderStyle === 'sketch';
  const isWire = renderStyle === 'wireframe';
  const isDusk = siteEnv.atmosphere === 'dusk-blue';

  const trunkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#d6d3d1' : '#785a3a'),
    roughness: 0.92,
    wireframe: isWire,
    clippingPlanes,
  });
  const foliageBroadMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#e7e5e4' : '#4d7c4f'),
    roughness: 0.85,
    wireframe: isWire,
    clippingPlanes,
  });
  const foliageConiferMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#d6d3d1' : '#2f5d46'),
    roughness: 0.88,
    wireframe: isWire,
    clippingPlanes,
  });
  const shrubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#e5e7eb' : '#5e8c54'),
    roughness: 0.9,
    wireframe: isWire,
    clippingPlanes,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#cbd5e1' : isDusk ? '#1e3a5f' : '#5aa6c8'),
    roughness: isClay ? 0.6 : 0.14,
    metalness: isClay ? 0.05 : 0.25,
    transparent: true,
    opacity: isWire ? 0.35 : 0.88,
    clippingPlanes,
  });
  const plazaMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#e7e2d8' : '#d6cfc2'),
    roughness: 0.92,
    wireframe: isWire,
    clippingPlanes,
  });
  const roadMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#cbd5e1' : '#475569'),
    roughness: 0.95,
    wireframe: isWire,
    clippingPlanes,
  });
  const stripeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#f8fafc'),
    clippingPlanes,
  });
  const lampPoleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#94a3b8' : '#334155'),
    roughness: 0.5,
    metalness: 0.4,
    clippingPlanes,
  });
  const lampHeadMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#fef3c7'),
    emissive: new THREE.Color('#fde68a'),
    emissiveIntensity: isDusk ? 1.8 : 0.35,
    roughness: 0.3,
    clippingPlanes,
  });

  const buildItem = (item: SiteEnvItem) => {
    const s = Math.max(0.4, Math.min(2.5, Number(item.scale) || 1));
    const node = new THREE.Group();
    node.name = `Env_${item.kind}_${item.id}`;
    node.position.set(item.x, 0, item.y);
    if (item.rotDeg) node.rotation.y = (item.rotDeg * Math.PI) / 180;

    if (item.kind === 'tree-broadleaf') {
      const trunkH = 2.6 * s;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * s, 0.26 * s, trunkH, 7), trunkMat);
      trunk.position.y = trunkH / 2;
      trunk.castShadow = !isWire;
      trunk.receiveShadow = !isWire;
      node.add(trunk);

      const crown1 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.85 * s, 1), foliageBroadMat);
      crown1.position.set(0, trunkH + 1.35 * s, 0);
      crown1.scale.set(1.05, 0.9, 1.05);
      crown1.castShadow = !isWire;
      crown1.receiveShadow = !isWire;
      node.add(crown1);

      const crown2 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25 * s, 1), foliageBroadMat);
      crown2.position.set(0.75 * s, trunkH + 1.85 * s, -0.45 * s);
      crown2.castShadow = !isWire;
      node.add(crown2);
    } else if (item.kind === 'tree-conifer') {
      const trunkH = 1.6 * s;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * s, 0.22 * s, trunkH, 7), trunkMat);
      trunk.position.y = trunkH / 2;
      trunk.castShadow = !isWire;
      node.add(trunk);

      const cone1 = new THREE.Mesh(new THREE.ConeGeometry(1.55 * s, 3.6 * s, 8), foliageConiferMat);
      cone1.position.y = trunkH + 1.7 * s;
      cone1.castShadow = !isWire;
      cone1.receiveShadow = !isWire;
      node.add(cone1);

      const cone2 = new THREE.Mesh(new THREE.ConeGeometry(1.15 * s, 2.8 * s, 8), foliageConiferMat);
      cone2.position.y = trunkH + 3.4 * s;
      cone2.castShadow = !isWire;
      node.add(cone2);
    } else if (item.kind === 'shrub') {
      const b1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.85 * s, 1), shrubMat);
      b1.position.set(0, 0.55 * s, 0);
      b1.scale.set(1.25, 0.72, 1.1);
      b1.castShadow = !isWire;
      b1.receiveShadow = !isWire;
      node.add(b1);
    } else if (item.kind === 'water') {
      const w = Math.max(2, item.width ?? 14);
      const d = Math.max(2, item.depth ?? 6);
      const pool = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), waterMat);
      pool.position.y = 0.05;
      pool.receiveShadow = !isWire;
      node.add(pool);
    } else if (item.kind === 'plaza') {
      const w = Math.max(2, item.width ?? 18);
      const d = Math.max(2, item.depth ?? 10);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), plazaMat);
      pad.position.y = 0.06;
      pad.receiveShadow = !isWire;
      node.add(pad);
    } else if (item.kind === 'road') {
      const w = Math.max(4, item.width ?? 40);
      const d = Math.max(3, item.depth ?? 6);
      const road = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), roadMat);
      road.position.y = 0.04;
      road.receiveShadow = !isWire;
      node.add(road);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.02, 0.16), stripeMat);
      stripe.position.y = 0.09;
      node.add(stripe);
    } else if (item.kind === 'lamp') {
      const poleH = 3.8 * s;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * s, 0.09 * s, poleH, 6), lampPoleMat);
      pole.position.y = poleH / 2;
      pole.castShadow = !isWire;
      node.add(pole);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.24 * s, 10, 10), lampHeadMat);
      head.position.y = poleH + 0.18 * s;
      node.add(head);
    }
    envGroup.add(node);
  };

  for (const item of siteEnv.items) {
    buildItem(item);
  }
}

export function MassingViewer({
  blocks,
  siteW,
  siteD,
  siteBoundary = undefined,
  siteHoles = undefined,
  contextBuildings = undefined,
  buildableRect = null,
  complianceById = undefined,
  fallbackSrc,
  selectedId: controlledSelectedId,
  onSelect,
  multiSelectedIds = undefined,
  onToggleMultiSelect = undefined,
  editable = false,
  editMode = 'transform',
  snap = 0.5,
  renderStyle = 'solid',
  sunEnabled = false,
  latitude = 32,
  solarTerm = 'equinox',
  solarHour = 14,
  clipAxis = 'none',
  clipRatio = 0.6,
  facadeEnabled = false,
  facadeStyle = 'fin',
  facadeSpacing = 1.55,
  facadeDepth = 1.2,
  siteEnv = null,
  viewerRef,
  onPreviewBlock,
  onCommitBlock,
}: {
  blocks: MassingBlock[];
  siteW: number;
  siteD: number;
  siteBoundary?: { x: number; y: number }[];
  siteHoles?: { x: number; y: number }[][];
  contextBuildings?: SiteContextBuilding[];
  buildableRect?: BuildableRect | null;
  complianceById?: Record<string, BlockCompliance>;
  fallbackSrc: string;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  multiSelectedIds?: string[];
  onToggleMultiSelect?: (id: string) => void;
  editable?: boolean;
  editMode?: MassingEditMode;
  snap?: SnapStep;
  renderStyle?: RenderStyle;
  sunEnabled?: boolean;
  latitude?: number;
  solarTerm?: SolarTerm;
  solarHour?: number;
  clipAxis?: ClipAxis;
  clipRatio?: number;
  facadeEnabled?: boolean;
  facadeStyle?: FacadeStyle;
  facadeSpacing?: number;
  facadeDepth?: number;
  siteEnv?: SiteEnvironmentSpec | null;
  viewerRef?: MutableRefObject<MassingViewerHandle | null>;
  onPreviewBlock?: (nextBlock: MassingBlock) => void;
  onCommitBlock?: (nextBlock: MassingBlock, previousBlock: MassingBlock) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<SceneRuntime | null>(null);

  useEffect(() => {
    if (!viewerRef) return;
    viewerRef.current = {
      exportModel: async (format, filename) => {
        const runtime = runtimeRef.current;
        if (!runtime) throw new Error('三维视口尚未就绪');
        if (runtime.envGroup.children.length > 0) {
          const wrapper = new THREE.Group();
          wrapper.name = 'ArchAI_BuildingAndSite';
          try {
            wrapper.add(runtime.blockGroup);
            wrapper.add(runtime.envGroup);
            return await exportObjectAsGltf(wrapper, filename, format === 'glb');
          } finally {
            runtime.scene.add(runtime.blockGroup);
            runtime.scene.add(runtime.envGroup);
          }
        }
        return exportObjectAsGltf(runtime.blockGroup, filename, format === 'glb');
      },
      capturePng: async () => {
        const runtime = runtimeRef.current;
        if (!runtime) throw new Error('三维视口尚未就绪');
        runtime.renderer.render(runtime.scene, runtime.camera);
        return new Promise<Blob>((resolve, reject) => {
          runtime.renderer.domElement.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('视口截图生成失败'));
          }, 'image/png');
        });
      },
      captureRenderPng: async (titleText) => {
        const runtime = runtimeRef.current;
        if (!runtime) throw new Error('三维视口尚未就绪');
        const prevGizmoVisible = runtime.gizmoGroup.visible;
        runtime.gizmoGroup.visible = false;
        try {
          runtime.renderer.render(runtime.scene, runtime.camera);
          const srcCanvas = runtime.renderer.domElement;
          const outCanvas = document.createElement('canvas');
          outCanvas.width = Math.max(1, srcCanvas.width);
          outCanvas.height = Math.max(1, srcCanvas.height);
          const ctx = outCanvas.getContext('2d');
          if (!ctx) throw new Error('无法创建渲染图画布');
          ctx.drawImage(srcCanvas, 0, 0, outCanvas.width, outCanvas.height);
          if (titleText) {
            const barH = Math.max(36, Math.round(outCanvas.height * 0.065));
            ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
            ctx.fillRect(0, outCanvas.height - barH, outCanvas.width, barH);
            ctx.fillStyle = '#f8fafc';
            ctx.font = `600 ${Math.max(13, Math.round(barH * 0.38))}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
            ctx.textBaseline = 'middle';
            ctx.fillText(titleText, 18, outCanvas.height - barH / 2);
          }
          return await new Promise<Blob>((resolve, reject) => {
            outCanvas.toBlob((blob) => {
              if (blob) resolve(blob);
              else reject(new Error('建筑渲染图生成失败'));
            }, 'image/png');
          });
        } finally {
          runtime.gizmoGroup.visible = prevGizmoVisible;
          runtime.renderer.render(runtime.scene, runtime.camera);
        }
      },
    };
    return () => {
      viewerRef.current = null;
    };
  }, [viewerRef]);
  const [unsupported, setUnsupported] = useState(false);
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const [preset, setPreset] = useState<ViewPreset>('axo');
  const [dragHint, setDragHint] = useState<string | null>(null);
  const [themeTick, setThemeTick] = useState(0);

  const selectedId = controlledSelectedId !== undefined ? controlledSelectedId : internalSelectedId;
  const setSelected = useCallback(
    (next: string | null) => {
      if (controlledSelectedId === undefined) setInternalSelectedId(next);
      onSelect?.(next);
    },
    [controlledSelectedId, onSelect],
  );

  const sunState = useMemo(
    () => computeSunPosition(latitude, solarTerm, solarHour, Math.max(siteW, siteD) * 1.45),
    [latitude, solarTerm, solarHour, siteW, siteD],
  );

  // 最新 props 通过 ref 喂给原生指针事件，避免每次拖动重绑 WebGL 事件。
  const propsRef = useRef({
    blocks,
    siteW,
    siteD,
    siteBoundary,
    siteHoles,
    buildableRect,
    editable,
    editMode,
    snap,
    renderStyle,
    selectedId,
    setSelected,
    onToggleMultiSelect,
    onPreviewBlock,
    onCommitBlock,
  });
  propsRef.current = {
    blocks,
    siteW,
    siteD,
    siteBoundary,
    siteHoles,
    buildableRect,
    editable,
    editMode,
    snap,
    renderStyle,
    selectedId,
    setSelected,
    onToggleMultiSelect,
    onPreviewBlock,
    onCommitBlock,
  };

  const applyPreset = useCallback((kind: ViewPreset) => {
    setPreset(kind);
    runtimeRef.current?.applyView(kind);
  }, []);

  // 1/2/3 切视角（Agent 弹窗展开时隔离快捷键，避免误触后台视口）。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isAgentDrawerOpen()) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const kind = KEY_TO_PRESET[e.key];
      if (!kind) return;
      applyPreset(kind);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applyPreset]);

  // 1) 场景与渲染器生命周期：仅依赖基地宽深，体块编辑与环境调节时保持相机与轨道状态不重置。
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
      if (!gl) throw new Error('WebGL unavailable');
      renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });
    } catch {
      setUnsupported(true);
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(cssVar('--color-canvas', '#f0ece1'));

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 2000);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.localClippingEnabled = true;
    host.appendChild(renderer.domElement);
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.inset = '0';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x9aa6b8, 1.9);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffffff, 2.0);
    sunLight.position.set(siteW * 0.6, 60, siteD * 0.5);
    sunLight.target.position.set(siteW / 2, 0, siteD / 2);
    const frustum = Math.max(siteW, siteD) * 0.9;
    sunLight.shadow.camera.left = -frustum;
    sunLight.shadow.camera.right = frustum;
    sunLight.shadow.camera.top = frustum;
    sunLight.shadow.camera.bottom = -frustum;
    sunLight.shadow.camera.near = 1;
    sunLight.shadow.camera.far = Math.max(siteW, siteD) * 4.5;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.bias = -0.0005;
    sunLight.castShadow = false;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const fill = new THREE.DirectionalLight(0xffffff, 0.55);
    fill.position.set(-siteW, 30, -siteD);
    scene.add(fill);

    const groundMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(cssVar('--color-surface-2', '#f5f2e9')),
      roughness: 1,
      metalness: 0,
    });
    const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(siteW, siteD), groundMaterial);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.set(siteW / 2, 0, siteD / 2);
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    const grid: number[] = [];
    const step = siteW >= 60 ? 10 : 5;
    for (let x = 0; x <= siteW + 0.01; x += step) grid.push(x, 0.02, 0, x, 0.02, siteD);
    for (let z = 0; z <= siteD + 0.01; z += step) grid.push(0, 0.02, z, siteW, 0.02, z);
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3));
    const gridMaterial = new THREE.LineBasicMaterial({
      color: new THREE.Color(cssVar('--color-grid', '#d5dce7')),
    });
    scene.add(new THREE.LineSegments(gridGeo, gridMaterial));

    const boundaryMaterial = new THREE.LineBasicMaterial({
      color: new THREE.Color(cssVar('--color-danger', '#e11d48')),
      transparent: true,
      opacity: 0.55,
    });
    const boundary = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0.03, 0),
        new THREE.Vector3(siteW, 0.03, 0),
        new THREE.Vector3(siteW, 0.03, siteD),
        new THREE.Vector3(0, 0.03, siteD),
      ]),
      boundaryMaterial,
    );
    scene.add(boundary);

    const siteOverlayGroup = new THREE.Group();
    const blockGroup = new THREE.Group();
    blockGroup.name = 'Building_Massing';
    const envGroup = new THREE.Group();
    envGroup.name = 'Site_Environment';
    const gizmoGroup = new THREE.Group();
    const clipGroup = new THREE.Group();
    scene.add(siteOverlayGroup);
    scene.add(blockGroup);
    scene.add(envGroup);
    scene.add(gizmoGroup);
    scene.add(clipGroup);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 4;
    controls.maxDistance = Math.max(siteW, siteD) * 6;
    controls.maxPolarAngle = Math.PI * 0.495;

    const applyView = (kind: ViewPreset) => {
      const maxH = Math.max(6, ...propsRef.current.blocks.map(blockTotalHeight));
      const target = new THREE.Vector3(siteW / 2, maxH / 2, siteD / 2);
      const radius = Math.hypot(siteW / 2, siteD / 2, maxH / 2);
      const fov = (camera.fov * Math.PI) / 180;
      const dist = (radius / Math.sin(fov / 2)) * 0.78;
      const dir =
        kind === 'top'
          ? new THREE.Vector3(0, 1, 0.0001)
          : kind === 'south'
            ? new THREE.Vector3(0, 0.18, -1)
            : new THREE.Vector3(1, 0.72, 1.05);
      dir.normalize();
      camera.up.set(0, 1, 0);
      if (kind === 'top') camera.up.set(0, 0, -1);
      camera.position.copy(target).add(dir.multiplyScalar(dist));
      camera.lookAt(target);
      controls.target.copy(target);
      controls.update();
    };

    const syncStaticTheme = (style: RenderStyle) => {
      if (style === 'sketch') {
        scene.background = new THREE.Color('#f7f4ec');
        groundMaterial.color.set('#f2eee4');
        gridMaterial.color.set('#d4cfc2');
      } else {
        scene.background = new THREE.Color(cssVar('--color-canvas', '#f0ece1'));
        groundMaterial.color.set(cssVar('--color-surface-2', '#f5f2e9'));
        gridMaterial.color.set(cssVar('--color-grid', '#d5dce7'));
      }
      boundaryMaterial.color.set(cssVar('--color-danger', '#e11d48'));
    };

    const runtime: SceneRuntime = {
      scene,
      camera,
      renderer,
      controls,
      sunLight,
      hemiLight,
      groundMaterial,
      groundMesh,
      blockGroup,
      envGroup,
      gizmoGroup,
      siteOverlayGroup,
      clipGroup,
      blockMeshes: [],
      gizmoMeshes: [],
      applyView,
      syncStaticTheme,
    };
    runtimeRef.current = runtime;
    applyView('axo');

    const ray = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const hitPoint = new THREE.Vector3();
    let downX = 0;
    let downY = 0;
    let suppressNextClick = false;
    let drag: DragState | null = null;

    const setPointerFromEvent = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      ray.setFromCamera(pointer, camera);
    };

    const handleDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      downX = e.clientX;
      downY = e.clientY;

      const cur = propsRef.current;
      if (!cur.editable || runtime.gizmoMeshes.length === 0) return;

      setPointerFromEvent(e);
      const gizmoHit = ray.intersectObjects(runtime.gizmoMeshes, false)[0];
      if (!gizmoHit) return;

      const kind = gizmoHit.object.userData.gizmoKind as GizmoKind | undefined;
      const blockId = gizmoHit.object.userData.blockId as string | undefined;
      if (!kind || !blockId) return;
      const startBlock = cur.blocks.find((b) => b.id === blockId);
      if (!startBlock) return;

      // 点中边中点圆盘：立即插入一个新顶点并提交 Undo 快照，不进入拖拽状态。
      if (kind.startsWith('insert-vertex:')) {
        const edgeIdx = Number(kind.slice('insert-vertex:'.length));
        const next = insertPolygonVertex(startBlock, edgeIdx);
        e.stopPropagation();
        suppressNextClick = true;
        if (next !== startBlock) {
          cur.onCommitBlock?.(next, startBlock);
        }
        return;
      }

      const plane = new THREE.Plane();
      if (kind === 'push-pull') {
        const camDir = new THREE.Vector3();
        camera.getWorldDirection(camDir);
        camDir.y = 0;
        if (camDir.lengthSq() < 1e-4) camDir.set(0, 0, 1);
        camDir.normalize();
        plane.setFromNormalAndCoplanarPoint(camDir, gizmoHit.point);
      } else {
        plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), gizmoHit.point);
      }

      const startHit = new THREE.Vector3();
      if (!ray.ray.intersectPlane(plane, startHit)) return;

      e.stopPropagation();
      controls.enabled = false;
      renderer.domElement.setPointerCapture?.(e.pointerId);
      drag = {
        kind,
        blockId,
        startBlock,
        latestBlock: startBlock,
        plane,
        startHit,
        shiftKey: e.shiftKey,
      };
      renderer.domElement.style.cursor = kind === 'push-pull' ? 'ns-resize' : 'grabbing';
    };

    const handleMove = (e: PointerEvent) => {
      setPointerFromEvent(e);

      if (!drag) {
        if (propsRef.current.editable && runtime.gizmoMeshes.length > 0) {
          const hover = ray.intersectObjects(runtime.gizmoMeshes, false)[0];
          const kind = hover?.object.userData.gizmoKind as GizmoKind | undefined;
          renderer.domElement.style.cursor = !kind
            ? 'default'
            : kind === 'push-pull'
              ? 'ns-resize'
              : kind === 'move'
                ? 'move'
                : kind.startsWith('insert-vertex:')
                  ? 'copy'
                  : kind.startsWith('vertex:')
                    ? 'grab'
                    : kind === 'resize:east' || kind === 'resize:west'
                      ? 'ew-resize'
                      : 'ns-resize';
        } else {
          renderer.domElement.style.cursor = 'default';
        }
        return;
      }

      if (!ray.ray.intersectPlane(drag.plane, hitPoint)) return;
      const cur = propsRef.current;
      const dx = hitPoint.x - drag.startHit.x;
      const dy = hitPoint.y - drag.startHit.y;
      const dz = hitPoint.z - drag.startHit.z;

      let next = drag.startBlock;
      let baseHint: string | null = null;
      if (drag.kind === 'move') {
        next = moveBlock(drag.startBlock, dx, dz, cur.siteW, cur.siteD, cur.snap);
        baseHint = `移动：基点 (${next.ox}, ${next.oy}) m`;
      } else if (drag.kind === 'push-pull') {
        const mode = e.shiftKey || drag.shiftKey ? 'floorH' : 'layers';
        next = pushPullBlockHeight(drag.startBlock, dy, mode);
        baseHint =
          mode === 'floorH'
            ? `调层高：${next.floorH} m × ${next.layers} 层（总高 ${blockTotalHeight(next)} m）`
            : `推拉高度：${next.layers} 层 · 总高 ${blockTotalHeight(next)} m`;
      } else if (drag.kind.startsWith('resize:')) {
        const edge = drag.kind.slice('resize:'.length) as ResizeEdge;
        const rotRad = (normalizeRotDeg(drag.startBlock.rotDeg) * Math.PI) / 180;
        const localDx = dx * Math.cos(rotRad) - dz * Math.sin(rotRad);
        const localDz = dx * Math.sin(rotRad) + dz * Math.cos(rotRad);
        const delta = edge === 'east' || edge === 'west' ? localDx : localDz;
        next = resizeBlockEdge(drag.startBlock, edge, delta, cur.siteW, cur.siteD, cur.snap);
        baseHint = `缩放尺寸：${next.mW} × ${next.mD} m`;
      } else if (drag.kind.startsWith('vertex:')) {
        const vIdx = Number(drag.kind.slice('vertex:'.length));
        const rotRad = (normalizeRotDeg(drag.startBlock.rotDeg) * Math.PI) / 180;
        const anchorX = drag.startBlock.ox + drag.startBlock.mW / 2;
        const anchorZ = drag.startBlock.oy + drag.startBlock.mD / 2;
        const wx = hitPoint.x - anchorX;
        const wz = hitPoint.z - anchorZ;
        const lx = wx * Math.cos(rotRad) - wz * Math.sin(rotRad) + anchorX;
        const lz = wx * Math.sin(rotRad) + wz * Math.cos(rotRad) + anchorZ;
        next = movePolygonVertex(
          drag.startBlock,
          vIdx,
          lx,
          lz,
          cur.siteW,
          cur.siteD,
          cur.snap,
        );
        const pt = next.polygon?.[vIdx];
        if (pt) baseHint = `移动顶点 #${vIdx + 1}：(${pt.x}, ${pt.y}) m`;
      }
      if (baseHint) {
        const liveComp = evaluateBlockCompliance(next, {
          siteW: cur.siteW,
          siteD: cur.siteD,
          siteBoundary: cur.siteBoundary,
          siteHoles: cur.siteHoles,
          buildableRect: cur.buildableRect,
        });
        const alert = formatComplianceBadge(liveComp);
        setDragHint(alert ? `${baseHint} · ⚠ ${alert}` : baseHint);
      }

      if (next !== drag.latestBlock) {
        drag.latestBlock = next;
        cur.onPreviewBlock?.(next);
      }
    };

    const handleUp = (e: PointerEvent) => {
      if (suppressNextClick) {
        suppressNextClick = false;
        return;
      }
      if (drag) {
        const finished = drag;
        drag = null;
        controls.enabled = true;
        renderer.domElement.style.cursor = 'default';
        setDragHint(null);
        if (finished.latestBlock !== finished.startBlock) {
          propsRef.current.onCommitBlock?.(finished.latestBlock, finished.startBlock);
        }
        return;
      }

      if (Math.abs(e.clientX - downX) > 5 || Math.abs(e.clientY - downY) > 5) return;
      setPointerFromEvent(e);
      const hit = ray.intersectObjects(runtime.blockMeshes, false)[0];
      const id = (hit?.object.userData.blockId as string | undefined) ?? null;
      if (e.shiftKey && id && propsRef.current.onToggleMultiSelect) {
        propsRef.current.onToggleMultiSelect(id);
        return;
      }
      propsRef.current.setSelected(id);
    };

    renderer.domElement.addEventListener('pointerdown', handleDown);
    renderer.domElement.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    let alive = true;
    const themeObserver = new MutationObserver(() => {
      syncStaticTheme(propsRef.current.renderStyle);
      setThemeTick((t) => t + 1);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    renderer.setAnimationLoop(() => {
      if (!alive) return;
      controls.update();
      renderer.render(scene, camera);
    });

    return () => {
      alive = false;
      themeObserver.disconnect();
      ro.disconnect();
      renderer.setAnimationLoop(null);
      renderer.domElement.removeEventListener('pointerdown', handleDown);
      renderer.domElement.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      controls.dispose();
      disposeGroups([siteOverlayGroup, blockGroup, envGroup, gizmoGroup, clipGroup]);
      scene.traverse((obj) => {
        const anyObj = obj as THREE.Mesh;
        anyObj.geometry?.dispose?.();
        const mat = anyObj.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose?.();
      });
      renderer.dispose();
      renderer.domElement.remove();
      runtimeRef.current = null;
    };
  }, [siteW, siteD]);

  // 2) 太阳光照、阴影与建筑渲染氛围同步：不重建体块几何。
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    const atmKey = siteEnv?.atmosphere ?? 'default';
    if (atmKey !== 'default') {
      const atm = RENDER_ATMOSPHERE_META[atmKey];
      runtime.scene.background = new THREE.Color(atm.skyHex);
      runtime.scene.fog = atm.fogDensity > 0 ? new THREE.FogExp2(atm.fogHex, atm.fogDensity) : null;
      runtime.groundMaterial.color.set(atm.groundHex);
      runtime.hemiLight.color.set(atm.hemiSkyHex);
      runtime.hemiLight.groundColor.set(atm.hemiGroundHex);
      runtime.hemiLight.intensity = atm.hemiIntensity;
      if (sunEnabled) {
        runtime.sunLight.position.set(siteW / 2 + sunState.x, sunState.y, siteD / 2 + sunState.z);
      } else {
        runtime.sunLight.position.set(siteW * 0.72, 48, siteD * 0.65);
      }
      runtime.sunLight.castShadow = true;
      runtime.sunLight.color.set(atm.sunHex);
      runtime.sunLight.intensity = atm.sunIntensity;
      return;
    }

    runtime.scene.fog = null;
    runtime.hemiLight.color.set('#ffffff');
    runtime.hemiLight.groundColor.set('#9aa6b8');
    runtime.syncStaticTheme(renderStyle);

    if (sunEnabled) {
      runtime.sunLight.position.set(siteW / 2 + sunState.x, sunState.y, siteD / 2 + sunState.z);
      runtime.sunLight.castShadow = true;
      runtime.sunLight.intensity = sunState.isDaylight ? 2.6 : 0.8;
      runtime.sunLight.color.set(sunState.elevationDeg < 18 ? '#ffe2c2' : '#fffdf8');
      runtime.hemiLight.intensity = sunState.isDaylight ? 1.15 : 0.7;
    } else {
      runtime.sunLight.position.set(siteW * 0.6, 60, siteD * 0.5);
      runtime.sunLight.castShadow = false;
      runtime.sunLight.intensity = 2.0;
      runtime.sunLight.color.set('#ffffff');
      runtime.hemiLight.intensity = 1.9;
    }
  }, [sunEnabled, sunState, renderStyle, siteEnv?.atmosphere, siteW, siteD, themeTick]);

  // 3) 动态几何同步：体块、场地环境模型、渲染模式、剖切面、选中轮廓与 3D 手柄按需重建，不重置相机。
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    disposeGroups([
      runtime.siteOverlayGroup,
      runtime.blockGroup,
      runtime.envGroup,
      runtime.gizmoGroup,
      runtime.clipGroup,
    ]);
    runtime.blockMeshes = [];
    runtime.gizmoMeshes = [];

    const maxSceneH =
      Math.max(
        8,
        ...blocks.map(
          (b) => b.baseElev + blockTotalHeight(b) + (b.roof && b.roof.type !== 'flat' ? b.roof.height : 0),
        ),
      ) + 2;
    const clipSpec = computeClipPlaneSpec(clipAxis, clipRatio, siteW, siteD, maxSceneH);
    const clippingPlanes = clipSpec
      ? [new THREE.Plane(new THREE.Vector3(...clipSpec.normal), clipSpec.constant)]
      : [];

    if (siteEnv) {
      populateSiteEnvironmentGroup(runtime.envGroup, siteEnv, renderStyle, clippingPlanes);
    }

    const useStencilCap = Boolean(clipSpec) && renderStyle !== 'wireframe';

    if (clipSpec) {
      const pw = clipAxis === 'x' ? siteD : siteW;
      const ph = clipAxis === 'y' ? siteD : maxSceneH;

      const placeOnClipPlane = (obj: THREE.Object3D) => {
        if (clipAxis === 'x') {
          obj.rotation.y = Math.PI / 2;
          obj.position.set(clipSpec.valueMeters, maxSceneH / 2, siteD / 2);
        } else if (clipAxis === 'y') {
          obj.rotation.x = -Math.PI / 2;
          obj.position.set(siteW / 2, clipSpec.valueMeters, siteD / 2);
        } else {
          obj.position.set(siteW / 2, maxSceneH / 2, clipSpec.valueMeters);
        }
      };

      // Stencil 实心剖面封口平面（renderOrder = 2，在体块 stencil 计数之后绘制并自动清零）
      if (useStencilCap) {
        const capMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(renderStyle === 'sketch' ? '#1f2937' : '#334155'),
          stencilWrite: true,
          stencilRef: 0,
          stencilFunc: THREE.NotEqualStencilFunc,
          stencilFail: THREE.ReplaceStencilOp,
          stencilZFail: THREE.ReplaceStencilOp,
          stencilZPass: THREE.ReplaceStencilOp,
        });
        const capMesh = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), capMat);
        placeOnClipPlane(capMesh);
        capMesh.renderOrder = 2;
        runtime.clipGroup.add(capMesh);
      }

      // 剖切面半透明范围辅助框（renderOrder = 3，叠加在封口之上）
      const planeMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#0284c7'),
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const frameMat = new THREE.LineBasicMaterial({
        color: new THREE.Color('#0284c7'),
        transparent: true,
        opacity: 0.7,
      });
      const pGeo = new THREE.PlaneGeometry(pw, ph);
      const pMesh = new THREE.Mesh(pGeo, planeMat);
      const pEdges = new THREE.LineSegments(new THREE.EdgesGeometry(pGeo), frameMat);
      placeOnClipPlane(pMesh);
      pMesh.renderOrder = 3;
      pMesh.add(pEdges);
      runtime.clipGroup.add(pMesh);
    }

    const stencilBackMat = useStencilCap
      ? new THREE.MeshBasicMaterial({
          side: THREE.BackSide,
          depthWrite: false,
          depthTest: false,
          colorWrite: false,
          stencilWrite: true,
          stencilFunc: THREE.AlwaysStencilFunc,
          stencilFail: THREE.IncrementWrapStencilOp,
          stencilZFail: THREE.IncrementWrapStencilOp,
          stencilZPass: THREE.IncrementWrapStencilOp,
          clippingPlanes,
        })
      : null;
    const stencilFrontMat = useStencilCap
      ? new THREE.MeshBasicMaterial({
          side: THREE.FrontSide,
          depthWrite: false,
          depthTest: false,
          colorWrite: false,
          stencilWrite: true,
          stencilFunc: THREE.AlwaysStencilFunc,
          stencilFail: THREE.DecrementWrapStencilOp,
          stencilZFail: THREE.DecrementWrapStencilOp,
          stencilZPass: THREE.DecrementWrapStencilOp,
          clippingPlanes,
        })
      : null;

    const setbackHex = cssVar('--mass-setback', '#8a6a2f');
    if (siteBoundary && siteBoundary.length >= 3) {
      const pts = new Float32Array(siteBoundary.length * 3);
      siteBoundary.forEach((p, i) => {
        pts[i * 3] = p.x;
        pts[i * 3 + 1] = 0.04;
        pts[i * 3 + 2] = p.y;
      });
      const bGeo = new THREE.BufferGeometry();
      bGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const setbackMat = new THREE.LineDashedMaterial({
        color: new THREE.Color(setbackHex),
        dashSize: 0.8,
        gapSize: 0.5,
      });
      const lineLoop = new THREE.LineLoop(bGeo, setbackMat);
      lineLoop.computeLineDistances();
      runtime.siteOverlayGroup.add(lineLoop);
    }

    if (siteHoles) {
      for (const hole of siteHoles) {
        if (!hole || hole.length < 3) continue;
        const hPts = new Float32Array(hole.length * 3);
        hole.forEach((p, i) => {
          hPts[i * 3] = p.x;
          hPts[i * 3 + 1] = 0.045;
          hPts[i * 3 + 2] = p.y;
        });
        const hGeo = new THREE.BufferGeometry();
        hGeo.setAttribute('position', new THREE.BufferAttribute(hPts, 3));
        const holeMat = new THREE.LineDashedMaterial({
          color: new THREE.Color(setbackHex),
          dashSize: 0.5,
          gapSize: 0.35,
        });
        const holeLoop = new THREE.LineLoop(hGeo, holeMat);
        holeLoop.computeLineDistances();
        runtime.siteOverlayGroup.add(holeLoop);
      }
    }

    const dangerHex = cssVar('--color-danger', '#e11d48');
    const warningHex = cssVar('--color-warning', '#d97706');
    const anySetbackBreach = Object.values(complianceById ?? {}).some((c) => c.outsideSetback);

    // 退线可建区虚线框（仅在配置了有效退线且小于基地范围时绘制）
    if (
      buildableRect &&
      buildableRect.w > 0 &&
      buildableRect.d > 0 &&
      (buildableRect.x > 0.01 ||
        buildableRect.y > 0.01 ||
        buildableRect.w < siteW - 0.01 ||
        buildableRect.d < siteD - 0.01)
    ) {
      const rx0 = buildableRect.x;
      const rz0 = buildableRect.y;
      const rx1 = buildableRect.x + buildableRect.w;
      const rz1 = buildableRect.y + buildableRect.d;
      const rectGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(rx0, 0.055, rz0),
        new THREE.Vector3(rx1, 0.055, rz0),
        new THREE.Vector3(rx1, 0.055, rz1),
        new THREE.Vector3(rx0, 0.055, rz1),
      ]);
      const rectMat = new THREE.LineDashedMaterial({
        color: new THREE.Color(anySetbackBreach ? warningHex : '#b45309'),
        dashSize: 0.7,
        gapSize: 0.45,
        transparent: true,
        opacity: anySetbackBreach ? 0.95 : 0.75,
      });
      const rectLoop = new THREE.LineLoop(rectGeo, rectMat);
      rectLoop.computeLineDistances();
      runtime.siteOverlayGroup.add(rectLoop);
    }

    // 周边现状建筑环境体块（来自场地阶段描摹，半透明中性灰展示，不参与本案编辑选中）
    if (contextBuildings && contextBuildings.length > 0) {
      const ctxMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(renderStyle === 'sketch' ? '#e5e0d5' : '#cbd5e1'),
        transparent: true,
        opacity: renderStyle === 'wireframe' ? 0.16 : 0.52,
        roughness: 0.92,
        metalness: 0,
        clippingPlanes,
      });
      const ctxEdgeMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(renderStyle === 'sketch' ? '#6b7280' : '#64748b'),
        transparent: true,
        opacity: renderStyle === 'wireframe' ? 0.65 : 0.45,
        clippingPlanes,
      });
      for (const cb of contextBuildings) {
        if (!cb.polygon || cb.polygon.length < 3) continue;
        const ch = Math.max(2, Number(cb.height) || 12);
        const cGeo = extrudePolygonFloor(cb.polygon, ch);
        const cMesh = new THREE.Mesh(cGeo, ctxMat);
        cMesh.castShadow = renderStyle !== 'wireframe';
        cMesh.receiveShadow = renderStyle !== 'wireframe';
        cMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(cGeo), ctxEdgeMat));
        runtime.siteOverlayGroup.add(cMesh);
      }
    }

    const volHex = cssVar('--mass-volume', '#a3b9dc');
    const supHex = cssVar('--mass-support', '#c4b2df');
    const edgeHex = cssVar('--mass-edge', '#5f7899');
    const selectHex = cssVar('--mass-select', '#2563eb');

    for (const b of blocks) {
      const comp = complianceById?.[b.id];
      const isRedlineViolation = comp?.status === 'redline';
      const isSetbackViolation = comp?.status === 'setback';
      const alertHex = isRedlineViolation ? dangerHex : isSetbackViolation ? warningHex : null;
      const h = blockTotalHeight(b);
      const anchorX = b.ox + b.mW / 2;
      const anchorZ = b.oy + b.mD / 2;
      const rotRad = (normalizeRotDeg(b.rotDeg) * Math.PI) / 180;
      const group = new THREE.Group();
      group.position.set(anchorX, 0, anchorZ);
      group.rotation.y = rotRad;
      const clipPivot = stencilBackMat && stencilFrontMat ? new THREE.Group() : null;
      if (clipPivot) {
        clipPivot.position.set(anchorX, 0, anchorZ);
        clipPivot.rotation.y = rotRad;
      }

      const baseColorHex = alertHex
        ? isRedlineViolation
          ? '#fca5a5'
          : '#fcd34d'
        : b.kind === 'support'
          ? supHex
          : volHex;
      const volumeMaterial =
        renderStyle === 'wireframe'
          ? new THREE.MeshStandardMaterial({
              color: new THREE.Color(alertHex ?? (b.kind === 'support' ? supHex : volHex)),
              transparent: true,
              opacity: alertHex ? 0.24 : 0.14,
              roughness: 1,
              metalness: 0,
              depthWrite: false,
              clippingPlanes,
              side: clippingPlanes.length ? THREE.DoubleSide : THREE.FrontSide,
            })
          : renderStyle === 'sketch'
            ? new THREE.MeshStandardMaterial({
                color: new THREE.Color(
                  isRedlineViolation
                    ? '#fee2e2'
                    : isSetbackViolation
                      ? '#fef3c7'
                      : b.kind === 'support'
                        ? '#f3efe6'
                        : '#fbfaf6',
                ),
                roughness: 0.96,
                metalness: 0,
                clippingPlanes,
                side: THREE.FrontSide,
              })
            : new THREE.MeshStandardMaterial({
                color: new THREE.Color(baseColorHex),
                emissive: new THREE.Color(alertHex ?? '#000000'),
                emissiveIntensity: isRedlineViolation ? 0.2 : isSetbackViolation ? 0.15 : 0,
                roughness: 0.86,
                metalness: 0,
                clippingPlanes,
                side: THREE.FrontSide,
              });

      const edgeMaterial = new THREE.LineBasicMaterial({
        color: new THREE.Color(alertHex ?? (renderStyle === 'sketch' ? '#1f2937' : edgeHex)),
        transparent: true,
        opacity: alertHex ? 0.96 : renderStyle === 'sketch' ? 0.88 : renderStyle === 'wireframe' ? 0.9 : 0.55,
        clippingPlanes,
      });

      let layerBase = b.baseElev;
      for (let i = 0; i < b.layers; i += 1) {
        const fp = footprintOf(b, i);
        const fh = b.heights?.[i] ?? b.floorH;
        const hasPoly = Boolean(fp.polygon && fp.polygon.length >= 3);
        const geo: THREE.BufferGeometry = hasPoly
          ? extrudePolygonFloor(fp.polygon!, fh)
          : new THREE.BoxGeometry(fp.w, fh, fp.d);
        const mesh = new THREE.Mesh(geo, volumeMaterial);
        mesh.castShadow = renderStyle !== 'wireframe';
        mesh.receiveShadow = renderStyle !== 'wireframe';
        if (hasPoly) {
          mesh.position.set(-anchorX, layerBase, -anchorZ);
        } else {
          mesh.position.set(fp.ox + fp.w / 2 - anchorX, layerBase + fh / 2, fp.oy + fp.d / 2 - anchorZ);
        }
        mesh.userData.blockId = b.id;
        mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMaterial));
        group.add(mesh);
        runtime.blockMeshes.push(mesh);

        // Stencil 写入 Pass：共享几何体并复用相同的旋转枢轴，由 disposeGroups 统一去重释放
        if (clipPivot && stencilBackMat && stencilFrontMat) {
          const backMesh = new THREE.Mesh(geo, stencilBackMat);
          backMesh.position.copy(mesh.position);
          backMesh.renderOrder = 1;
          clipPivot.add(backMesh);

          const frontMesh = new THREE.Mesh(geo, stencilFrontMat);
          frontMesh.position.copy(mesh.position);
          frontMesh.renderOrder = 1;
          clipPivot.add(frontMesh);
        }

        // 绿色呼吸退台：在上层向南显著收进时，按轮廓类型在露台边缘布置绿化种植槽与低矮生态灌木
        if (renderStyle !== 'wireframe' && i > 0) {
          const prevFp = footprintOf(b, i - 1);
          const exposedSouth = prevFp.oy + prevFp.d - (fp.oy + fp.d);
          if (exposedSouth >= 0.85) {
            const planterMat = new THREE.MeshStandardMaterial({
              color: new THREE.Color(renderStyle === 'sketch' ? '#cbd5e1' : '#78716c'),
              roughness: 0.9,
              clippingPlanes,
            });
            const foliageMat = new THREE.MeshStandardMaterial({
              color: new THREE.Color(renderStyle === 'sketch' ? '#d6d3d1' : '#4d7c4f'),
              roughness: 0.86,
              clippingPlanes,
            });
            const edgeMat2 = new THREE.MeshStandardMaterial({
              color: new THREE.Color(renderStyle === 'sketch' ? '#e7e5e4' : '#65a30d'),
              roughness: 0.84,
              clippingPlanes,
            });
            const planterSegments: Array<{ cx: number; w: number }> = (() => {
              if (b.note?.includes('[U形院]')) {
                const wingW = Math.min(prevFp.w * 0.34, Math.max(2.6, prevFp.w * 0.28));
                const segW = Math.max(1.2, wingW - 0.5);
                return [
                  { cx: prevFp.ox + wingW / 2, w: segW },
                  { cx: prevFp.ox + prevFp.w - wingW / 2, w: segW },
                ];
              }
              if (prevFp.polygon && prevFp.polygon.length >= 12) {
                return [{ cx: fp.ox + fp.w / 2, w: Math.max(1.5, Math.min(prevFp.w, fp.w) * 0.52) }];
              }
              return [{ cx: fp.ox + fp.w / 2, w: Math.max(1.5, Math.min(prevFp.w, fp.w) - 0.6) }];
            })();
            const stripD = Math.min(1.1, Math.max(0.45, exposedSouth * 0.55));
            const stripZ = prevFp.oy + prevFp.d - stripD / 2 - 0.12 - anchorZ;
            for (const seg of planterSegments) {
              const stripX = seg.cx - anchorX;
              const box = new THREE.Mesh(new THREE.BoxGeometry(seg.w, 0.28, stripD), planterMat);
              box.position.set(stripX, layerBase + 0.14, stripZ);
              box.castShadow = true;
              box.receiveShadow = true;
              group.add(box);

              const hedge = new THREE.Mesh(
                new THREE.BoxGeometry(Math.max(1, seg.w - 0.18), 0.22, Math.max(0.3, stripD - 0.16)),
                edgeMat2,
              );
              hedge.position.set(stripX, layerBase + 0.34, stripZ);
              hedge.castShadow = true;
              group.add(hedge);

              const shrubCount = Math.max(2, Math.min(7, Math.floor(seg.w / 2.6)));
              for (let si = 0; si < shrubCount; si += 1) {
                const t = shrubCount === 1 ? 0.5 : si / (shrubCount - 1);
                const sx = stripX - seg.w * 0.42 + t * seg.w * 0.84;
                const sr = 0.28 + ((si + i) % 2) * 0.1;
                const tuft = new THREE.Mesh(new THREE.IcosahedronGeometry(sr, 0), foliageMat);
                tuft.position.set(sx, layerBase + 0.42 + sr * 0.5, stripZ);
                tuft.castShadow = true;
                group.add(tuft);
              }
            }
          }
        }

        layerBase += fh;
      }

      // 屋顶几何（异形多边形贴合轮廓，矩形走单坡/双坡/四坡）
      if (b.roof && b.roof.type !== 'flat' && b.roof.height > 0.05) {
        const topFp = footprintOf(b, Math.max(0, b.layers - 1));
        const roofPositions =
          topFp.polygon && topFp.polygon.length >= 3
            ? buildPolygonRoofTriangles(
                topFp.polygon.map((p) => ({ x: p.x - anchorX, y: p.y - anchorZ })),
                b.baseElev + h,
                b.roof,
              )
            : buildRoofTriangles(
                b.ox - anchorX,
                b.oy - anchorZ,
                b.mW,
                b.mD,
                b.baseElev + h,
                b.roof,
              );
        if (roofPositions.length > 0) {
          const roofGeo = new THREE.BufferGeometry();
          roofGeo.setAttribute('position', new THREE.BufferAttribute(roofPositions, 3));
          roofGeo.computeVertexNormals();
          const roofMat =
            renderStyle === 'wireframe'
              ? volumeMaterial
              : new THREE.MeshStandardMaterial({
                  color: new THREE.Color(
                    renderStyle === 'sketch' ? '#e7e2d5' : b.kind === 'support' ? supHex : '#7e93b3',
                  ),
                  roughness: renderStyle === 'sketch' ? 0.96 : 0.78,
                  metalness: 0.02,
                  clippingPlanes,
                  side: THREE.FrontSide,
                });
          const roofMesh = new THREE.Mesh(roofGeo, roofMat);
          roofMesh.castShadow = renderStyle !== 'wireframe';
          roofMesh.receiveShadow = renderStyle !== 'wireframe';
          roofMesh.userData.blockId = b.id;
          roofMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(roofGeo, 15), edgeMaterial));
          group.add(roofMesh);
          runtime.blockMeshes.push(roofMesh);

          if (clipPivot && stencilBackMat && stencilFrontMat) {
            const backRoof = new THREE.Mesh(roofGeo, stencilBackMat);
            backRoof.renderOrder = 1;
            clipPivot.add(backRoof);

            const frontRoof = new THREE.Mesh(roofGeo, stencilFrontMat);
            frontRoof.renderOrder = 1;
            clipPivot.add(frontRoof);
          }
        }
      }

      // 表皮 3D 实时预览（复用 @archai/core/facade.ts）
      if (facadeEnabled) {
        const facadeRes = buildFacade(b as unknown as CoreMassingBlock, {
          style: facadeStyle,
          sp: facadeSpacing,
          dmax: facadeDepth,
          eaveOut: facadeDepth,
        });
        if (facadeRes.faces.length > 0) {
          const facadePos = facadeQuadsToPositions(facadeRes.faces);
          const facadeGeo = new THREE.BufferGeometry();
          facadeGeo.setAttribute('position', new THREE.BufferAttribute(facadePos, 3));
          facadeGeo.computeVertexNormals();
          const facadeMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(renderStyle === 'sketch' ? '#6b7280' : '#475569'),
            roughness: 0.65,
            metalness: 0.08,
            transparent: true,
            opacity: renderStyle === 'wireframe' ? 0.55 : 0.88,
            clippingPlanes,
            side: THREE.DoubleSide,
          });
          const facadeMesh = new THREE.Mesh(facadeGeo, facadeMat);
          facadeMesh.position.set(-anchorX, 0, -anchorZ);
          facadeMesh.castShadow = renderStyle !== 'wireframe';
          facadeMesh.receiveShadow = renderStyle !== 'wireframe';
          group.add(facadeMesh);
        }
      }

      // 越界体块在地面投影高亮红/橙边界环，便于在轴测和顶视下直观看清越界范围
      if (alertHex) {
        const baseFp = footprintOf(b, 0);
        const loopPts =
          baseFp.polygon && baseFp.polygon.length >= 3
            ? baseFp.polygon.map((p) => new THREE.Vector3(p.x - anchorX, 0.065, p.y - anchorZ))
            : [
                new THREE.Vector3(baseFp.ox - anchorX, 0.065, baseFp.oy - anchorZ),
                new THREE.Vector3(baseFp.ox + baseFp.w - anchorX, 0.065, baseFp.oy - anchorZ),
                new THREE.Vector3(baseFp.ox + baseFp.w - anchorX, 0.065, baseFp.oy + baseFp.d - anchorZ),
                new THREE.Vector3(baseFp.ox - anchorX, 0.065, baseFp.oy + baseFp.d - anchorZ),
              ];
        const footGeo = new THREE.BufferGeometry().setFromPoints(loopPts);
        const footMat = new THREE.LineBasicMaterial({
          color: new THREE.Color(alertHex),
          transparent: true,
          opacity: 0.95,
        });
        group.add(new THREE.LineLoop(footGeo, footMat));
      }

      // 退台收进层边界轻高亮（让分方向退台露台在 3D 视口里更清晰）
      if (comp?.hasFormSetback && !alertHex) {
        let stepY = b.baseElev;
        const stepMat = new THREE.LineBasicMaterial({
          color: new THREE.Color('#0284c7'),
          transparent: true,
          opacity: 0.8,
          clippingPlanes,
        });
        for (let i = 0; i < b.layers; i += 1) {
          const fh = b.heights?.[i] ?? b.floorH;
          if (i > 0) {
            const prevFp = footprintOf(b, i - 1);
            const curFp = footprintOf(b, i);
            if (curFp.area < prevFp.area - 0.1) {
              const stepPts =
                curFp.polygon && curFp.polygon.length >= 3
                  ? curFp.polygon.map((p) => new THREE.Vector3(p.x - anchorX, stepY + 0.03, p.y - anchorZ))
                  : [
                      new THREE.Vector3(curFp.ox - anchorX, stepY + 0.03, curFp.oy - anchorZ),
                      new THREE.Vector3(curFp.ox + curFp.w - anchorX, stepY + 0.03, curFp.oy - anchorZ),
                      new THREE.Vector3(curFp.ox + curFp.w - anchorX, stepY + 0.03, curFp.oy + curFp.d - anchorZ),
                      new THREE.Vector3(curFp.ox - anchorX, stepY + 0.03, curFp.oy + curFp.d - anchorZ),
                    ];
              group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(stepPts), stepMat));
            }
          }
          stepY += fh;
        }
      }

      const floorMaterial = new THREE.LineBasicMaterial({
        color: new THREE.Color(alertHex ?? (renderStyle === 'sketch' ? '#4b5563' : edgeHex)),
        transparent: true,
        opacity: alertHex ? 0.72 : renderStyle === 'wireframe' ? 0.65 : 0.4,
        clippingPlanes,
      });
      const floors = new THREE.LineSegments(floorLines(b, h), floorMaterial);
      floors.position.set(0, b.baseElev + h / 2, 0);
      group.add(floors);
      runtime.blockGroup.add(group);
      if (clipPivot) runtime.clipGroup.add(clipPivot);
    }

    // 多选对齐辅助轮廓（除当前主选体块外的其它已多选体块）
    if (multiSelectedIds && multiSelectedIds.length > 0) {
      const multiOutlineMat = new THREE.LineBasicMaterial({
        color: new THREE.Color('#0891b2'),
        transparent: true,
        opacity: 0.85,
        clippingPlanes,
      });
      for (const mid of multiSelectedIds) {
        if (mid === selectedId) continue;
        const mb = blocks.find((x) => x.id === mid);
        if (!mb) continue;
        const mh = blockTotalHeight(mb);
        const pivot = new THREE.Group();
        pivot.position.set(mb.ox + mb.mW / 2, 0, mb.oy + mb.mD / 2);
        pivot.rotation.y = (normalizeRotDeg(mb.rotDeg) * Math.PI) / 180;
        const box = new THREE.BoxGeometry(mb.mW + 0.08, mh + 0.08, mb.mD + 0.08);
        const wrap = new THREE.LineSegments(new THREE.EdgesGeometry(box), multiOutlineMat);
        box.dispose();
        wrap.position.set(0, mb.baseElev + mh / 2, 0);
        pivot.add(wrap);
        runtime.gizmoGroup.add(pivot);
      }
    }

    // 选中轮廓 + 可编辑 3D 推拉/移动/缩放/顶点手柄
    const selectedBlock = selectedId ? blocks.find((x) => x.id === selectedId) : null;
    if (selectedBlock) {
      const outlineMaterial = new THREE.LineBasicMaterial({
        color: new THREE.Color(selectHex),
        transparent: true,
        opacity: 0.95,
        clippingPlanes,
      });
      const selAnchorX = selectedBlock.ox + selectedBlock.mW / 2;
      const selAnchorZ = selectedBlock.oy + selectedBlock.mD / 2;
      const selPivot = new THREE.Group();
      selPivot.position.set(selAnchorX, 0, selAnchorZ);
      selPivot.rotation.y = (normalizeRotDeg(selectedBlock.rotDeg) * Math.PI) / 180;
      let layerBase = selectedBlock.baseElev;
      for (let i = 0; i < selectedBlock.layers; i += 1) {
        const fp = footprintOf(selectedBlock, i);
        const fh = selectedBlock.heights?.[i] ?? selectedBlock.floorH;
        if (fp.polygon && fp.polygon.length >= 3) {
          const src = extrudePolygonFloor(fp.polygon, fh + 0.04);
          const geo = new THREE.EdgesGeometry(src);
          src.dispose();
          const wrap = new THREE.LineSegments(geo, outlineMaterial);
          wrap.position.set(-selAnchorX, layerBase - 0.02, -selAnchorZ);
          selPivot.add(wrap);
        } else {
          const src = new THREE.BoxGeometry(fp.w + 0.04, fh + 0.04, fp.d + 0.04);
          const geo = new THREE.EdgesGeometry(src);
          src.dispose();
          const wrap = new THREE.LineSegments(geo, outlineMaterial);
          wrap.position.set(
            fp.ox + fp.w / 2 - selAnchorX,
            layerBase + fh / 2,
            fp.oy + fp.d / 2 - selAnchorZ,
          );
          selPivot.add(wrap);
        }
        layerBase += fh;
      }
      runtime.gizmoGroup.add(selPivot);

      if (editable) {
        const totalH = blockTotalHeight(selectedBlock);
        const roofOffset =
          selectedBlock.roof && selectedBlock.roof.type !== 'flat' ? selectedBlock.roof.height : 0;
        const cx = selectedBlock.ox + selectedBlock.mW / 2;
        const cz = selectedBlock.oy + selectedBlock.mD / 2;
        const topY = selectedBlock.baseElev + totalH;
        const handleTopY = topY + roofOffset;
        const midY = selectedBlock.baseElev + Math.max(0.8, totalH / 2);
        const handleScale = Math.max(0.45, Math.min(1.1, Math.min(siteW, siteD) / 45));

        if (editMode === 'vertex') {
          const poly = ensureBlockPolygon(selectedBlock).polygon!;
          const vertexMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color('#0891b2'),
            roughness: 0.3,
          });
          const insertMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color('#38bdf8'),
            roughness: 0.4,
            transparent: true,
            opacity: 0.85,
          });
          const pinMat = new THREE.LineBasicMaterial({
            color: new THREE.Color('#0891b2'),
            transparent: true,
            opacity: 0.65,
          });

          poly.forEach((p, idx) => {
            const pinY = topY + handleScale * 0.42;
            const pinGeo = new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(p.x - selAnchorX, selectedBlock.baseElev, p.y - selAnchorZ),
              new THREE.Vector3(p.x - selAnchorX, pinY, p.y - selAnchorZ),
            ]);
            selPivot.add(new THREE.Line(pinGeo, pinMat));

            const knob = new THREE.Mesh(new THREE.SphereGeometry(handleScale * 0.5, 16, 16), vertexMat);
            knob.position.set(p.x - selAnchorX, pinY, p.y - selAnchorZ);
            knob.userData = {
              gizmoKind: `vertex:${idx}` as GizmoKind,
              blockId: selectedBlock.id,
            };
            selPivot.add(knob);
            runtime.gizmoMeshes.push(knob);

            if (poly.length < 16) {
              const nextP = poly[(idx + 1) % poly.length]!;
              const mx = (p.x + nextP.x) / 2 - selAnchorX;
              const mz = (p.y + nextP.y) / 2 - selAnchorZ;
              const midDisc = new THREE.Mesh(
                new THREE.CylinderGeometry(handleScale * 0.34, handleScale * 0.34, handleScale * 0.16, 16),
                insertMat,
              );
              midDisc.position.set(mx, topY + handleScale * 0.2, mz);
              midDisc.userData = {
                gizmoKind: `insert-vertex:${idx}` as GizmoKind,
                blockId: selectedBlock.id,
              };
              selPivot.add(midDisc);
              runtime.gizmoMeshes.push(midDisc);
            }
          });
        } else {
          // 1) 顶部推拉高度手柄（垂直箭头，避让坡屋顶高度）
          const pullMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(selectHex),
            roughness: 0.35,
          });
          const stem = new THREE.Mesh(
            new THREE.CylinderGeometry(handleScale * 0.16, handleScale * 0.16, handleScale * 1.4, 12),
            pullMat,
          );
          stem.position.set(cx, handleTopY + handleScale * 0.85, cz);
          stem.userData = { gizmoKind: 'push-pull' as GizmoKind, blockId: selectedBlock.id };
          runtime.gizmoGroup.add(stem);
          runtime.gizmoMeshes.push(stem);

          const cone = new THREE.Mesh(
            new THREE.ConeGeometry(handleScale * 0.55, handleScale * 1.1, 16),
            pullMat,
          );
          cone.position.set(cx, handleTopY + handleScale * 1.9, cz);
          cone.userData = { gizmoKind: 'push-pull' as GizmoKind, blockId: selectedBlock.id };
          runtime.gizmoGroup.add(cone);
          runtime.gizmoMeshes.push(cone);

          // 2) 顶面中心 XZ 平面移动圆盘
          const moveMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(cssVar('--color-warning', '#d97706')),
            roughness: 0.4,
          });
          const moveDisc = new THREE.Mesh(
            new THREE.CylinderGeometry(handleScale * 0.85, handleScale * 0.85, handleScale * 0.22, 20),
            moveMat,
          );
          moveDisc.position.set(cx, handleTopY + handleScale * 0.15, cz);
          moveDisc.userData = { gizmoKind: 'move' as GizmoKind, blockId: selectedBlock.id };
          runtime.gizmoGroup.add(moveDisc);
          runtime.gizmoMeshes.push(moveDisc);

          // 3) 四边缩放球柄（挂在 selPivot 上，随体块旋转对齐）
          const edgeMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(cssVar('--color-success', '#059669')),
            roughness: 0.35,
          });
          const edgeSpecs: { edge: ResizeEdge; x: number; z: number }[] = [
            { edge: 'east', x: selectedBlock.mW / 2 + handleScale * 0.45, z: 0 },
            { edge: 'west', x: -selectedBlock.mW / 2 - handleScale * 0.45, z: 0 },
            { edge: 'south', x: 0, z: selectedBlock.mD / 2 + handleScale * 0.45 },
            { edge: 'north', x: 0, z: -selectedBlock.mD / 2 - handleScale * 0.45 },
          ];
          for (const item of edgeSpecs) {
            const knob = new THREE.Mesh(new THREE.SphereGeometry(handleScale * 0.48, 14, 14), edgeMat);
            knob.position.set(item.x, midY, item.z);
            knob.userData = {
              gizmoKind: `resize:${item.edge}` as GizmoKind,
              blockId: selectedBlock.id,
            };
            selPivot.add(knob);
            runtime.gizmoMeshes.push(knob);
          }
        }
      }
    }
  }, [
    blocks,
    selectedId,
    multiSelectedIds,
    siteBoundary,
    siteHoles,
    contextBuildings,
    buildableRect,
    complianceById,
    editable,
    editMode,
    renderStyle,
    clipAxis,
    clipRatio,
    facadeEnabled,
    facadeStyle,
    facadeSpacing,
    facadeDepth,
    siteEnv,
    siteW,
    siteD,
    themeTick,
  ]);

  const selected = blocks.find((b) => b.id === selectedId) ?? null;
  const selectedCompliance = selected ? complianceById?.[selected.id] : undefined;
  const selectedAlert = formatComplianceBadge(selectedCompliance);
  const redlineAlerts = Object.values(complianceById ?? {}).filter((c) => c.status === 'redline').length;
  const setbackAlerts = Object.values(complianceById ?? {}).filter((c) => c.status === 'setback').length;

  return (
    <div className="relative flex flex-col">
      <div
        ref={hostRef}
        className="relative h-[440px] w-full overflow-hidden rounded-lg border border-line bg-surface-2 lg:h-[calc(100vh-460px)] lg:min-h-[400px] lg:max-h-[620px]"
      >
        {unsupported ? (
          <img
            src={fallbackSrc}
            alt="体块轴测图"
            className="h-full w-full bg-white object-contain"
          />
        ) : null}
      </div>

      {!unsupported ? (
        <>
          <div className="absolute right-2 top-2 flex gap-1 rounded-lg border border-line bg-surface/90 p-1 shadow-card backdrop-blur">
            {(
              [
                ['axo', '轴测'],
                ['top', '顶视'],
                ['south', '南立面'],
              ] as [ViewPreset, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                  preset === key ? 'bg-accent text-surface' : 'text-muted hover:bg-surface-2'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => applyPreset('axo')}
              title="回到轴测（快捷键 1）"
              className="ml-1 rounded-md px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-surface-2"
            >
              重置
            </button>
          </div>

          <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1.5">
            {dragHint ? (
              <div className="rounded-lg border border-accent/40 bg-surface/95 px-2.5 py-1 text-[11px] font-medium text-ink shadow-card backdrop-blur">
                {dragHint}
              </div>
            ) : editable && selected ? (
              <div className="rounded-lg border border-line bg-surface/90 px-2.5 py-1 text-[10.5px] text-muted shadow-card backdrop-blur">
                {editMode === 'vertex'
                  ? '拖动青球改轮廓顶点 · 点浅蓝圆盘在边中点加点'
                  : '蓝箭推拉层数（按住 Shift 调层高）· 橙盘平移 · 绿球调宽深'}
              </div>
            ) : null}

            {redlineAlerts > 0 || setbackAlerts > 0 ? (
              <div className="flex flex-wrap gap-1">
                {redlineAlerts > 0 ? (
                  <span className="rounded-md border border-danger/40 bg-danger-soft/95 px-2 py-0.5 text-[10.5px] font-medium text-danger shadow-card backdrop-blur">
                    ⚠ 越红线 {redlineAlerts} 块
                  </span>
                ) : null}
                {setbackAlerts > 0 ? (
                  <span className="rounded-md border border-warning/40 bg-warning-soft/95 px-2 py-0.5 text-[10.5px] font-medium text-warning shadow-card backdrop-blur">
                    ⚠ 超退线 {setbackAlerts} 块
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          {sunEnabled ? (
            <div className="pointer-events-none absolute bottom-2 right-2 rounded-lg border border-line bg-surface/90 px-2.5 py-1 text-[10.5px] text-muted shadow-card backdrop-blur">
              <span className="font-medium text-ink">{SOLAR_TERMS[solarTerm].label}</span>{' '}
              <span className="num">{formatSolarHour(solarHour)}</span> · 高度角{' '}
              <span className="num">{sunState.elevationDeg}°</span> · 方位角{' '}
              <span className="num">{sunState.azimuthDeg}°</span>
            </div>
          ) : null}

          {selected ? (
            <div className="pointer-events-none absolute bottom-2 left-2 rounded-lg border border-line bg-surface/92 px-2.5 py-1.5 shadow-card backdrop-blur">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
                <span>{selected.label}</span>
                {selected.polygon && selected.polygon.length >= 3 ? (
                  <span className="rounded bg-surface-2 px-1 py-0.5 text-[9.5px] font-medium text-muted">
                    多边形 · {selected.polygon.length} 顶点
                  </span>
                ) : null}
                {selectedCompliance?.hasFormSetback ? (
                  <span className="rounded bg-accent-soft px-1 py-0.5 text-[9.5px] font-medium text-accent">
                    退台
                  </span>
                ) : null}
              </div>
              {selectedAlert ? (
                <div
                  className={`mt-0.5 text-[10.5px] font-medium ${
                    selectedCompliance?.status === 'redline' ? 'text-danger' : 'text-warning'
                  }`}
                >
                  ⚠ {selectedAlert}
                </div>
              ) : null}
              <div className="num mt-0.5 text-[10.5px] text-muted">
                占地 {Math.round(footprintOf(selected, 0).area)} ㎡（框 {selected.mW}×{selected.mD} m）·{' '}
                {selected.layers} 层 · 总高 {blockTotalHeight(selected).toFixed(1)} m · 体积{' '}
                {blockVolume(selected).toLocaleString('en-US', {
                  maximumFractionDigits: 0,
                })}{' '}
                m³
              </div>
              <div className="num mt-0.5 text-[10.5px] text-faint">
                基点 ({selected.ox}, {selected.oy}) m · 顶{' '}
                {(selected.baseElev + blockTotalHeight(selected)).toFixed(1)} m
              </div>
            </div>
          ) : (
            <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-surface/85 px-2 py-1 text-[10.5px] text-faint backdrop-blur">
              {editable ? '点选体块后可直接在 3D 中推拉、平移或调宽深' : '点体块查看；拖动旋转，滚轮缩放'}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
