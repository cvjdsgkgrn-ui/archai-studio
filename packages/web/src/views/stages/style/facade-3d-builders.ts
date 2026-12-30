// 阶段 08 · 3D 立面与第五立面实时预览纯几何/材质构造器（无 React 依赖，可单测）
// - 支持矩形体块、L形/切角等多边形体块（block.polygon）与逐层退台（block.insets）
// - 生成 5 套程序化无缝建筑主材贴图（清水混凝土板缝/暖白肌理/干挂石材/错缝红砖/铝板幕墙）与屋面贴图
// - 沿每条实际外墙边生成勒脚基座、层间腰线、内凹 3D 门窗（窗框/室内暗背/反光玻璃/窗台/竖梃/主入口拉杆雨棚踏步）
//   与真实 3D 遮阳构件（竖向格栅/肋片/水平百叶/挑檐）
// - 生成真实 3D 第五立面（女儿墙压顶、屋面种植槽/光伏板阵列/格栅花架/采光天窗/雨棚、出屋面梯间与百叶设备围挡）
import * as THREE from 'three';
import {
  OPENING_KIND_META,
  buildInitialFloorPlanModel,
  getBlockFloorPolygonWorld,
  resolveFloorLevels,
  wallLengthM,
  type FloorLevelInfo,
  type FloorPlanModel,
  type PlanOpening,
} from '../../../lib/floor-plan-model.js';
import type { ElevationView, FacadeMaterialSpec } from '../../../lib/facade-elevation.js';
import type { Massing, MassingBlock } from '../../../lib/types.js';

export type Facade3DRenderStyle = 'textured' | 'clay' | 'wire';
export type Facade3DSunPreset = 'morning' | 'noon' | 'golden';

export const FACADE_3D_SUN_PRESETS: Record<
  Facade3DSunPreset,
  { label: string; color: number; intensity: number; dx: number; dy: number; dz: number; bgHex: string }
> = {
  morning: { label: '上午', color: 0xfff8eb, intensity: 1.95, dx: 1.05, dy: 1.15, dz: 0.95, bgHex: '#eaf1f8' },
  noon: { label: '正午', color: 0xffffff, intensity: 2.15, dx: 0.22, dy: 2.05, dz: 0.65, bgHex: '#edf3f9' },
  golden: { label: '黄昏', color: 0xffd2a1, intensity: 2.05, dx: -1.35, dy: 0.62, dz: 1.05, bgHex: '#f5e8da' },
};

export interface Facade3DBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
  cx: number;
  cz: number;
  span: number;
}

function safeHex(hex: string | undefined, fallback: string): string {
  if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
  if (typeof hex === 'string' && /^#[0-9a-fA-F]{8}$/.test(hex)) return hex.slice(0, 7);
  return fallback;
}

function shadeHex(hex: string, factor: number): string {
  const c = new THREE.Color(safeHex(hex, '#e2e8f0'));
  c.multiplyScalar(factor);
  return `#${c.getHexString()}`;
}

/** 释放场景树下所有几何、材质与程序化 CanvasTexture（防内存泄漏）。 */
export function disposeFacade3DGroup(group: THREE.Group): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();
  while (group.children.length > 0) {
    const child = group.children[0]!;
    group.remove(child);
    child.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) geos.add(m.geometry);
      const rawMat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(rawMat)) {
        rawMat.forEach((item) => {
          mats.add(item);
          const sm = item as THREE.MeshStandardMaterial;
          if (sm.map) texs.add(sm.map);
        });
      } else if (rawMat) {
        mats.add(rawMat);
        const sm = rawMat as THREE.MeshStandardMaterial;
        if (sm.map) texs.add(sm.map);
      }
    });
  }
  texs.forEach((t) => t.dispose());
  mats.forEach((m) => m.dispose());
  geos.forEach((g) => g.dispose());
}

function createProceduralWallTexture(spec: FacadeMaterialSpec): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const base = safeHex(spec.exteriorWallColor, '#e2e8f0');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);

  const dark = shadeHex(base, 0.72);
  const darker = shadeHex(base, 0.56);
  const light = shadeHex(base, 1.07);

  if (spec.presetId === 'industrial-loft') {
    // 错缝红砖墙肌理 + 灰浆缝
    const bh = 32;
    const bw = 96;
    ctx.fillStyle = '#d6d3d1';
    ctx.fillRect(0, 0, 512, 512);
    for (let row = 0; row < 512 / bh; row += 1) {
      const off = (row % 2) * (bw / 2);
      for (let col = -1; col < 512 / bw + 1; col += 1) {
        const tone = 0.86 + (((row * 17 + col * 31) & 15) / 15) * 0.24;
        ctx.fillStyle = shadeHex(base, tone);
        ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
      }
    }
  } else if (spec.presetId === 'eco-timber') {
    // 干挂砂岩石材分缝与微色差
    const rh = 64;
    for (let r = 0; r < 512 / rh; r += 1) {
      const off = (r % 2) * 80;
      for (let c = -1; c < 4; c += 1) {
        const tone = 0.94 + (((r * 13 + c * 7) & 7) / 7) * 0.1;
        ctx.fillStyle = shadeHex(base, tone);
        ctx.fillRect(c * 192 + off + 2, r * rh + 2, 188, rh - 4);
      }
    }
    ctx.strokeStyle = dark;
    ctx.lineWidth = 2;
    for (let y = 0; y <= 512; y += rh) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
  } else if (spec.presetId === 'parametric-tech') {
    // 金属蜂窝铝板分格
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 4; c += 1) {
        const g = ctx.createLinearGradient(c * 128, r * 128, (c + 1) * 128, (r + 1) * 128);
        g.addColorStop(0, light);
        g.addColorStop(0.5, base);
        g.addColorStop(1, shadeHex(base, 0.9));
        ctx.fillStyle = g;
        ctx.fillRect(c * 128 + 3, r * 128 + 3, 122, 122);
      }
    }
    ctx.strokeStyle = darker;
    ctx.lineWidth = 3;
    for (let i = 0; i <= 4; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * 128, 0);
      ctx.lineTo(i * 128, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * 128);
      ctx.lineTo(512, i * 128);
      ctx.stroke();
    }
  } else if (spec.presetId === 'regional-courtyard') {
    // 暖白石灰岩肌理
    for (let i = 0; i < 420; i += 1) {
      const x = (i * 97) % 512;
      const y = (i * 193) % 512;
      ctx.fillStyle = i % 2 === 0 ? shadeHex(base, 0.95) : light;
      ctx.globalAlpha = 0.25;
      ctx.fillRect(x, y, 24, 6);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = shadeHex(base, 0.86);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 256);
    ctx.lineTo(512, 256);
    ctx.stroke();
  } else {
    // 清水混凝土模板缝 + 对拉螺栓孔
    ctx.strokeStyle = dark;
    ctx.lineWidth = 3;
    for (let r = 0; r <= 4; r += 1) {
      ctx.beginPath();
      ctx.moveTo(0, r * 128);
      ctx.lineTo(512, r * 128);
      ctx.stroke();
    }
    for (let c = 0; c <= 2; c += 1) {
      ctx.beginPath();
      ctx.moveTo(c * 256, 0);
      ctx.lineTo(c * 256, 512);
      ctx.stroke();
    }
    ctx.fillStyle = darker;
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 2; c += 1) {
        const bx = c * 256;
        const by = r * 128;
        for (const [dx, dy] of [[32, 32], [224, 32], [32, 96], [224, 96]]) {
          ctx.beginPath();
          ctx.arc(bx + dx!, by + dy!, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.22, 0.22);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createProceduralRoofTexture(spec: FacadeMaterialSpec): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (spec.roofFinish === 'green') {
    ctx.fillStyle = '#bbf7d0';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 160; i += 1) {
      const x = (i * 53) % 256;
      const y = (i * 97) % 256;
      ctx.fillStyle = i % 2 === 0 ? '#86efac' : '#4ade80';
      ctx.beginPath();
      ctx.arc(x, y, 6 + (i % 5), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (spec.roofFinish === 'terrace') {
    ctx.fillStyle = '#eadac8';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#c8b198';
    ctx.lineWidth = 2;
    for (let y = 0; y <= 256; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
  } else if (spec.roofFinish === 'solar') {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 2; c += 1) {
        ctx.fillStyle = '#1e3a8a';
        ctx.fillRect(c * 128 + 6, r * 64 + 6, 116, 52);
        ctx.strokeStyle = '#60a5fa';
        ctx.lineWidth = 2;
        ctx.strokeRect(c * 128 + 6, r * 64 + 6, 116, 52);
      }
    }
  } else if (spec.roofFinish === 'pitched-tile') {
    ctx.fillStyle = safeHex(spec.roofColor, '#475569');
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = shadeHex(spec.roofColor, 0.72);
    ctx.lineWidth = 3;
    for (let x = 0; x <= 256; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 220; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? '#94a3b8' : '#e2e8f0';
      ctx.fillRect((i * 71) % 256, (i * 43) % 256, 4, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.28, 0.28);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function signedArea2D(pts: readonly { x: number; y: number }[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

function resolveBlocks(massing: Massing | null, levels: FloorLevelInfo[]): MassingBlock[] {
  if (massing && massing.blocks.length > 0) return massing.blocks;
  return [
    {
      id: 'fallback_block',
      label: '示意主楼',
      mW: 24,
      mD: 16,
      ox: 0,
      oy: 0,
      layers: levels.length,
      floorH: 4.0,
      heights: levels.map((l) => l.floorHeight),
      mH: levels.reduce((s, l) => s + l.floorHeight, 0),
      baseElev: 0,
      color: '#cbd8ec',
      note: '',
    },
  ];
}

function polygonShape(poly: readonly { x: number; y: number }[]): THREE.Shape {
  const shape = new THREE.Shape();
  poly.forEach((p, idx) => {
    if (idx === 0) shape.moveTo(p.x, -p.y);
    else shape.lineTo(p.x, -p.y);
  });
  shape.closePath();
  return shape;
}

function addStylizedTree3D(parent: THREE.Group, x: number, z: number, height: number, clipPlanes: THREE.Plane[]): void {
  const trunkH = height * 0.36;
  const trunkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#6b5e4c'),
    roughness: 0.92,
    clippingPlanes: clipPlanes,
  });
  const crownMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#9ab09b'),
    roughness: 0.88,
    transparent: true,
    opacity: 0.9,
    clippingPlanes: clipPlanes,
  });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, trunkH, 8), trunkMat);
  trunk.position.set(x, trunkH / 2, z);
  trunk.castShadow = true;
  const crown1 = new THREE.Mesh(new THREE.DodecahedronGeometry(height * 0.25, 1), crownMat);
  crown1.position.set(x, trunkH + height * 0.26, z);
  crown1.scale.set(1.0, 1.15, 1.0);
  crown1.castShadow = true;
  const crown2 = new THREE.Mesh(new THREE.DodecahedronGeometry(height * 0.17, 1), crownMat);
  crown2.position.set(x + height * 0.14, trunkH + height * 0.18, z - height * 0.08);
  crown2.castShadow = true;
  parent.add(trunk, crown1, crown2);
}

/** 构造 3D 立面与第五立面完整模型树（支持多边形/退台/真实开窗/遮阳/屋顶构架/剖切面）。 */
export function buildFacade3DScene(params: {
  massing: Massing | null;
  floorPlan: FloorPlanModel | null;
  spec: FacadeMaterialSpec;
  view: ElevationView;
  renderStyle: Facade3DRenderStyle;
  showSuggestedOpenings: boolean;
  showEntourage: boolean;
  sectionClipPlanes?: THREE.Plane[];
}): { root: THREE.Group; bounds: Facade3DBounds } {
  const {
    massing,
    floorPlan,
    spec,
    view,
    renderStyle,
    showSuggestedOpenings,
    showEntourage,
    sectionClipPlanes = [],
  } = params;

  const root = new THREE.Group();
  root.name = 'Facade3D_Root';

  const plan = floorPlan ?? buildInitialFloorPlanModel(undefined, massing, 8, 8);
  const levels = resolveFloorLevels(massing, plan.customLevels);
  const blocks = resolveBlocks(massing, levels);
  const isClay = renderStyle === 'clay';
  const isWire = renderStyle === 'wire';

  const wallTex = renderStyle === 'textured' ? createProceduralWallTexture(spec) : null;
  const roofTex = renderStyle === 'textured' ? createProceduralRoofTexture(spec) : null;

  const wallMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#f1f0ec' : wallTex ? '#ffffff' : safeHex(spec.exteriorWallColor, '#e2e8f0')),
    ...(wallTex ? { map: wallTex } : {}),
    roughness: spec.presetId === 'parametric-tech' ? 0.42 : 0.88,
    metalness: spec.presetId === 'parametric-tech' ? 0.35 : 0.02,
    wireframe: isWire,
    clippingPlanes: sectionClipPlanes,
    side: THREE.DoubleSide,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#d6d3cd' : safeHex(spec.accentColor, '#94a3b8')),
    roughness: 0.56,
    metalness: 0.22,
    wireframe: isWire,
    clippingPlanes: sectionClipPlanes,
  });

  const frameMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#475569' : safeHex(spec.frameColor, '#1e293b')),
    roughness: 0.42,
    metalness: 0.38,
    wireframe: isWire,
    clippingPlanes: sectionClipPlanes,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#cbd5e1' : safeHex(spec.glazingColor, '#bae6fd')),
    roughness: 0.12,
    metalness: 0.35,
    transparent: true,
    opacity: isWire ? 0.25 : 0.72,
    clippingPlanes: sectionClipPlanes,
    side: THREE.DoubleSide,
  });

  const backBoxMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1e293b'),
    roughness: 0.95,
    clippingPlanes: sectionClipPlanes,
  });

  const roofCapMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#94a3b8' : safeHex(spec.roofColor, '#475569')),
    roughness: 0.62,
    metalness: 0.18,
    wireframe: isWire,
    clippingPlanes: sectionClipPlanes,
  });

  const roofDeckMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#e5e7eb' : roofTex ? '#ffffff' : '#cbd5e1'),
    ...(roofTex ? { map: roofTex } : {}),
    roughness: 0.92,
    wireframe: isWire,
    clippingPlanes: sectionClipPlanes,
  });

  const plinthMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#cbd5e1' : shadeHex(spec.roofColor, 0.78)),
    roughness: 0.85,
    wireframe: isWire,
    clippingPlanes: sectionClipPlanes,
  });

  const slabEdgeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#e2e8f0' : '#94a3b8'),
    roughness: 0.78,
    clippingPlanes: sectionClipPlanes,
  });

  const edgeLineMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(isWire ? '#334155' : '#1e293b'),
    transparent: true,
    opacity: isWire ? 0.85 : 0.28,
    clippingPlanes: sectionClipPlanes,
  });

  const wallById = new Map(plan.walls.map((w) => [w.id, w]));
  const realOpenings = (plan.openings ?? []).filter((o) => wallById.has(o.wallId));
  const isSectionView = view === 'section-aa' || view === 'section-bb';

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let maxY = 4.5;

  // 查找最南侧最高体块作为主入口立面候选
  let entryBlockId = blocks[0]?.id;
  let bestSouthZ = -Infinity;
  for (const b of blocks) {
    const zEdge = b.oy + b.mD;
    if (zEdge > bestSouthZ) {
      bestSouthZ = zEdge;
      entryBlockId = b.id;
    }
  }

  for (const block of blocks) {
    const z0 = Number(block.baseElev) || 0;
    const layers = Math.max(1, Number(block.layers) || 1);
    const heights =
      Array.isArray(block.heights) && block.heights.length >= layers
        ? block.heights
        : Array.from({ length: layers }, () => Math.max(3, Number(block.floorH) || 4.0));
    const totalH = heights.slice(0, layers).reduce((s, h) => s + Math.max(2.2, h), 0);
    const topY = z0 + totalH;
    maxY = Math.max(maxY, topY + (block.roof?.type && block.roof.type !== 'flat' ? block.roof.height ?? 2.0 : spec.parapetHeightM + (spec.terraceCanopy !== 'none' ? spec.canopyHeightM : 0)));

    const poly0 = getBlockFloorPolygonWorld(block, 0);
    if (poly0.length < 3) continue;
    for (const p of poly0) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.y);
      maxZ = Math.max(maxZ, p.y);
    }

    const blkGrp = new THREE.Group();
    blkGrp.name = `Block_${block.id}`;

    // 逐层挤出（自动支持多边形与退台！）
    let curY = z0;
    let mainEntryPlaced = false;
    for (let li = 0; li < layers; li += 1) {
      const fh = Math.max(2.2, Number(heights[li]) || 3.6);
      const rawPoly = getBlockFloorPolygonWorld(block, li);
      if (rawPoly.length < 3) {
        curY += fh;
        continue;
      }
      // 统一为逆时针 (Y向下屏幕坐标中 signedArea < 0 对应数学 CCW，使外法线恒朝外)
      const poly = signedArea2D(rawPoly) > 0 ? [...rawPoly].reverse() : rawPoly;
      const shape = polygonShape(poly);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: fh, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, wallMat);
      mesh.position.y = curY;
      mesh.castShadow = !isWire;
      mesh.receiveShadow = !isWire;
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 22), edgeLineMat));
      blkGrp.add(mesh);

      // 剖面模式补充真实楼板实体切片
      if (isSectionView && li > 0) {
        const slabGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.24, bevelEnabled: false });
        slabGeo.rotateX(-Math.PI / 2);
        const slab = new THREE.Mesh(slabGeo, slabEdgeMat);
        slab.position.y = curY - 0.12;
        blkGrp.add(slab);
      }

      // 沿每条实际外墙边挂载：勒脚、层间腰线、门窗洞口、3D 遮阳构件
      for (let ei = 0; ei < poly.length; ei += 1) {
        const a = poly[ei]!;
        const bPt = poly[(ei + 1) % poly.length]!;
        const segLen = Math.hypot(bPt.x - a.x, bPt.y - a.y);
        if (segLen < 1.2) continue;

        const dirX = (bPt.x - a.x) / segLen;
        const dirZ = (bPt.y - a.y) / segLen;
        // 数学 CCW 环在 Three.js (x, z=y) 中右侧即外法线
        const normX = -dirZ;
        const normZ = dirX;
        const angle = Math.atan2(dirZ, dirX);

        const wallFrame = new THREE.Group();
        wallFrame.position.set(a.x, curY, a.y);
        wallFrame.rotation.y = -angle;
        // 确保本地 +Z 指向外法线
        const testOutZ = Math.sin(angle) * normX + Math.cos(angle) * normZ;
        const zSign = testOutZ >= 0 ? 1 : -1;

        // 首层深灰勒脚基座
        if (li === 0 && curY < 0.2) {
          const plinth = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.08, 0.48, 0.06), plinthMat);
          plinth.position.set(segLen / 2, 0.24, zSign * 0.03);
          plinth.castShadow = !isWire;
          plinth.receiveShadow = !isWire;
          wallFrame.add(plinth);
        }

        // 层间结构腰线 / 挑檐
        if (li > 0) {
          const isEave = spec.shadingStyle === 'eave';
          const projD = isEave ? 0.65 : 0.09;
          const bandH = isEave ? 0.26 : 0.2;
          const band = new THREE.Mesh(new THREE.BoxGeometry(segLen + (isEave ? 0.5 : 0.08), bandH, projD), accentMat);
          band.position.set(segLen / 2, 0, zSign * (projD / 2));
          band.castShadow = !isWire;
          band.receiveShadow = !isWire;
          wallFrame.add(band);
        }

        // 水平遮阳百叶（每层窗头上方）
        if (spec.shadingStyle === 'louver-h') {
          const blade = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.24, 0.08, 0.44), accentMat);
          blade.position.set(segLen / 2, fh - 0.52, zSign * 0.22);
          blade.castShadow = !isWire;
          wallFrame.add(blade);
          const blade2 = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.24, 0.06, 0.32), accentMat);
          blade2.position.set(segLen / 2, fh - 0.78, zSign * 0.16);
          blade2.castShadow = !isWire;
          wallFrame.add(blade2);
        }

        // 收集落在当前外墙边的 Stage 10 真实门窗
        const matchedOps: Array<{ op: PlanOpening; s: number }> = [];
        for (const op of realOpenings) {
          const w = wallById.get(op.wallId)!;
          if (w.floor !== li + 1) continue;
          const wl = wallLengthM(w);
          if (wl < 0.2) continue;
          const cx = w.x1 + ((w.x2 - w.x1) / wl) * op.offsetM;
          const cy = w.y1 + ((w.y2 - w.y1) / wl) * op.offsetM;
          const projS = (cx - a.x) * dirX + (cy - a.y) * dirZ;
          const perp = Math.abs((cx - a.x) * normX + (cy - a.y) * normZ);
          if (perp <= 0.65 && projS >= 0.4 && projS <= segLen - 0.4) {
            matchedOps.push({ op, s: projS });
          }
        }

        const doorSpans: Array<[number, number, number]> = [];
        const placeWindow3D = (sCenter: number, winW: number, sillH: number, winH: number) => {
          const yC = sillH + winH / 2;
          // 暗色室内背景衬板（消除贴片感）
          const back = new THREE.Mesh(new THREE.BoxGeometry(winW - 0.08, winH - 0.08, 0.04), backBoxMat);
          back.position.set(sCenter, yC, zSign * 0.02);
          // 玻璃面板
          const pane = new THREE.Mesh(new THREE.BoxGeometry(winW - 0.12, winH - 0.12, 0.025), glassMat);
          pane.position.set(sCenter, yC, zSign * 0.055);
          // 四周窗框
          const t = 0.08;
          const fD = 0.13;
          const topBar = new THREE.Mesh(new THREE.BoxGeometry(winW, t, fD), frameMat);
          topBar.position.set(sCenter, sillH + winH - t / 2, zSign * (fD / 2));
          const botBar = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.16, 0.11, 0.24), roofCapMat);
          botBar.position.set(sCenter, sillH + 0.02, zSign * 0.12);
          const leftBar = new THREE.Mesh(new THREE.BoxGeometry(t, winH, fD), frameMat);
          leftBar.position.set(sCenter - winW / 2 + t / 2, yC, zSign * (fD / 2));
          const rightBar = new THREE.Mesh(new THREE.BoxGeometry(t, winH, fD), frameMat);
          rightBar.position.set(sCenter + winW / 2 - t / 2, yC, zSign * (fD / 2));
          wallFrame.add(back, pane, topBar, botBar, leftBar, rightBar);
          // 竖梃
          const mullions = winW >= 3.2 ? 3 : winW >= 2.0 ? 2 : winW >= 1.1 ? 1 : 0;
          for (let mi = 1; mi <= mullions; mi += 1) {
            const mx = sCenter - winW / 2 + (winW * mi) / (mullions + 1);
            const mul = new THREE.Mesh(new THREE.BoxGeometry(0.055, winH - t, 0.1), frameMat);
            mul.position.set(mx, yC, zSign * 0.07);
            wallFrame.add(mul);
          }
          // 上亮子横梃
          if (winH >= 1.65) {
            const trans = new THREE.Mesh(new THREE.BoxGeometry(winW - t, 0.055, 0.1), frameMat);
            trans.position.set(sCenter, sillH + winH - 0.45, zSign * 0.07);
            wallFrame.add(trans);
          }
        };

        const placeDoorCanopy3D = (sCenter: number, doorW: number, doorH: number) => {
          doorSpans.push([sCenter - doorW / 2 - 0.2, sCenter + doorW / 2 + 0.2, doorH + 0.25]);
          const surround = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.22, doorH + 0.14, 0.18), frameMat);
          surround.position.set(sCenter, doorH / 2 + 0.07, zSign * 0.09);
          const dGlass = new THREE.Mesh(new THREE.BoxGeometry(doorW - 0.18, doorH - 0.18, 0.04), glassMat);
          dGlass.position.set(sCenter, doorH / 2, zSign * 0.17);
          const mull = new THREE.Mesh(new THREE.BoxGeometry(0.07, doorH - 0.16, 0.08), frameMat);
          mull.position.set(sCenter, doorH / 2, zSign * 0.18);
          const canopy = new THREE.Mesh(new THREE.BoxGeometry(doorW + 1.35, 0.18, 1.45), roofCapMat);
          canopy.position.set(sCenter, doorH + 0.22, zSign * 0.72);
          canopy.castShadow = !isWire;
          // 双钢斜拉杆
          for (const side of [-1, 1]) {
            const start = new THREE.Vector3(sCenter + side * (doorW * 0.45 + 0.35), doorH + 0.3, zSign * 1.15);
            const end = new THREE.Vector3(sCenter + side * (doorW * 0.45 + 0.35), doorH + 0.95, zSign * 0.06);
            const dir = new THREE.Vector3().subVectors(end, start);
            const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, dir.length(), 8), frameMat);
            rod.position.copy(start).add(end).multiplyScalar(0.5);
            rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
            wallFrame.add(rod);
          }
          // 双级踏步
          const step1 = new THREE.Mesh(new THREE.BoxGeometry(doorW + 1.0, 0.15, 0.9), plinthMat);
          step1.position.set(sCenter, 0.075, zSign * 0.45);
          const step2 = new THREE.Mesh(new THREE.BoxGeometry(doorW + 1.4, 0.08, 1.25), plinthMat);
          step2.position.set(sCenter, 0.04, zSign * 0.625);
          wallFrame.add(surround, dGlass, mull, canopy, step1, step2);
        };

        if (matchedOps.length > 0) {
          for (const { op, s } of matchedOps) {
            if (OPENING_KIND_META[op.kind].category === 'door') {
              placeDoorCanopy3D(s, op.widthM, Math.min(fh - 0.5, op.heightM));
            } else {
              placeWindow3D(s, op.widthM, op.sillHeightM, Math.min(fh - op.sillHeightM - 0.3, op.heightM));
            }
          }
        } else if (showSuggestedOpenings && segLen >= 4.2) {
          const margin = Math.max(0.9, Math.min(1.6, segLen * 0.06));
          const usable = segLen - margin * 2;
          const bayTarget = Math.max(2.8, Math.min(5.2, spec.moduleM * (spec.moduleM < 2.2 ? 2 : 1.5)));
          const bayCount = Math.max(1, Math.floor(usable / bayTarget));
          const bayPitch = usable / bayCount;
          const isSouthFace = Math.abs(dirX) > 0.7 && normZ > 0.5;
          const wantEntry = !mainEntryPlaced && li === 0 && block.id === entryBlockId && isSouthFace && segLen >= 8;
          const entryIdx = wantEntry ? Math.floor(bayCount / 2) : -1;
          const wwrRatio = Math.max(0.22, Math.min(0.66, spec.targetWwrPct / 100));

          for (let bi = 0; bi < bayCount; bi += 1) {
            const sCenter = margin + (bi + 0.5) * bayPitch;
            if (bi === entryIdx) {
              mainEntryPlaced = true;
              placeDoorCanopy3D(sCenter, Math.min(3.2, bayPitch * 0.7), Math.min(fh - 0.75, 2.9));
              continue;
            }
            const sill = li === 0 ? 0.45 : Math.max(0.85, fh * 0.22);
            const head = fh - Math.max(0.5, fh * 0.14);
            const winH = Math.max(1.2, head - sill);
            const winW = Math.max(1.15, bayPitch * Math.max(0.4, Math.min(0.76, (wwrRatio * fh) / winH)));
            placeWindow3D(sCenter, winW, sill, winH);
          }
        }

        // 竖向格栅 / 建筑肋片（自动避开首层主入口门洞）
        if (spec.shadingStyle === 'louver-v' || spec.shadingStyle === 'fin') {
          const step = Math.max(0.85, spec.moduleM);
          const finDepth = spec.shadingStyle === 'fin' ? 0.36 : 0.2;
          const finThick = spec.shadingStyle === 'fin' ? 0.12 : 0.06;
          for (let s = step; s < segLen - 0.25; s += step) {
            const hit = doorSpans.find(([d0, d1]) => s >= d0 && s <= d1);
            const y0 = hit ? Math.min(fh, hit[2]) : 0.05;
            const finH = fh - y0;
            if (finH < 0.35) continue;
            const fin = new THREE.Mesh(new THREE.BoxGeometry(finThick, finH, finDepth), accentMat);
            fin.position.set(s, y0 + finH / 2, zSign * (finDepth / 2));
            fin.castShadow = !isWire;
            wallFrame.add(fin);
          }
        }

        blkGrp.add(wallFrame);
      }

      curY += fh;
    }

    // ── 第五立面 3D 屋顶系统（平屋面女儿墙+压顶+种植/光伏/构架 OR 坡屋顶） ──
    const topPolyRaw = getBlockFloorPolygonWorld(block, Math.max(0, layers - 1));
    const topPoly = signedArea2D(topPolyRaw) > 0 ? [...topPolyRaw].reverse() : topPolyRaw;
    const roofType = block.roof?.type ?? 'flat';
    if (topPoly.length >= 3) {
      if (roofType === 'flat') {
        const deckShape = polygonShape(topPoly);
        const deckGeo = new THREE.ExtrudeGeometry(deckShape, { depth: 0.18, bevelEnabled: false });
        deckGeo.rotateX(-Math.PI / 2);
        const deckMesh = new THREE.Mesh(deckGeo, roofDeckMat);
        deckMesh.position.y = topY - 0.02;
        deckMesh.receiveShadow = !isWire;
        blkGrp.add(deckMesh);

        // 女儿墙与金属压顶
        const ph = Math.max(0.25, spec.parapetHeightM);
        for (let ei = 0; ei < topPoly.length; ei += 1) {
          const a = topPoly[ei]!;
          const bPt = topPoly[(ei + 1) % topPoly.length]!;
          const len = Math.hypot(bPt.x - a.x, bPt.y - a.y);
          if (len < 0.3) continue;
          const ang = Math.atan2(bPt.y - a.y, bPt.x - a.x);
          const pWall = new THREE.Mesh(new THREE.BoxGeometry(len + 0.24, ph, 0.24), wallMat);
          pWall.position.set((a.x + bPt.x) / 2, topY + ph / 2, (a.y + bPt.y) / 2);
          pWall.rotation.y = -ang;
          pWall.castShadow = !isWire;
          pWall.receiveShadow = !isWire;
          const coping = new THREE.Mesh(new THREE.BoxGeometry(len + 0.32, 0.09, 0.34), roofCapMat);
          coping.position.set((a.x + bPt.x) / 2, topY + ph + 0.045, (a.y + bPt.y) / 2);
          coping.rotation.y = -ang;
          blkGrp.add(pWall, coping);
        }

        // 计算顶层中心与安全范围放置构架 / 绿化 / 光伏阵列
        const xs = topPoly.map((p) => p.x);
        const ys = topPoly.map((p) => p.y);
        const rMinX = Math.min(...xs);
        const rMaxX = Math.max(...xs);
        const rMinZ = Math.min(...ys);
        const rMaxZ = Math.max(...ys);
        const rW = rMaxX - rMinX;
        const rD = rMaxZ - rMinZ;
        const rCx = (rMinX + rMaxX) / 2;
        const rCz = (rMinZ + rMaxZ) / 2;

        if (spec.terraceCanopy !== 'none' && rW >= 5 && rD >= 5) {
          const cw = rW * 0.48;
          const cd = rD * 0.44;
          const ch = Math.max(1.2, spec.canopyHeightM);
          if (spec.terraceCanopy === 'skylight') {
            const skyGeo = new THREE.ConeGeometry(Math.min(cw, cd) * 0.62, Math.min(2.2, ch), 4);
            skyGeo.rotateY(Math.PI / 4);
            const sky = new THREE.Mesh(skyGeo, glassMat);
            sky.position.set(rCx, topY + Math.min(2.2, ch) / 2 + 0.16, rCz);
            sky.add(new THREE.LineSegments(new THREE.EdgesGeometry(skyGeo), frameMat));
            blkGrp.add(sky);
          } else {
            for (const sx of [-1, 1]) {
              for (const sz of [-1, 1]) {
                const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, ch, 0.18), frameMat);
                post.position.set(rCx + sx * (cw / 2 - 0.18), topY + ch / 2 + 0.16, rCz + sz * (cd / 2 - 0.18));
                post.castShadow = !isWire;
                blkGrp.add(post);
              }
            }
            if (spec.terraceCanopy === 'pavilion') {
              const lid = new THREE.Mesh(new THREE.BoxGeometry(cw + 0.5, 0.22, cd + 0.5), accentMat);
              lid.position.set(rCx, topY + ch + 0.24, rCz);
              lid.castShadow = !isWire;
              blkGrp.add(lid);
            } else {
              const count = Math.max(4, Math.floor(cw / 0.85));
              for (let i = 0; i < count; i += 1) {
                const rx = rCx - cw / 2 + (cw * i) / Math.max(1, count - 1);
                const slat = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, cd + 0.3), accentMat);
                slat.position.set(rx, topY + ch + 0.22, rCz);
                slat.castShadow = !isWire;
                blkGrp.add(slat);
              }
            }
          }
        }

        if (spec.roofFinish === 'solar' && rW >= 6 && rD >= 6) {
          const pvMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color('#1e3a8a'),
            roughness: 0.25,
            metalness: 0.65,
            clippingPlanes: sectionClipPlanes,
          });
          for (let rz = rMinZ + 1.8; rz < rMaxZ - 1.6; rz += 2.6) {
            const panel = new THREE.Mesh(new THREE.BoxGeometry(rW * 0.6, 0.06, 1.3), pvMat);
            panel.position.set(rCx, topY + 0.55, rz);
            panel.rotation.x = 0.26;
            panel.castShadow = !isWire;
            blkGrp.add(panel);
          }
        } else if (spec.roofFinish === 'green' && rW >= 6 && rD >= 6) {
          for (const [ox, oz] of [[-rW * 0.28, -rD * 0.22], [rW * 0.28, rD * 0.22]]) {
            const planter = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.45, 2.2), plinthMat);
            planter.position.set(rCx + ox!, topY + 0.36, rCz + oz!);
            const shrub = new THREE.Mesh(
              new THREE.DodecahedronGeometry(0.85, 0),
              new THREE.MeshStandardMaterial({ color: new THREE.Color('#65a30d'), roughness: 0.9, clippingPlanes: sectionClipPlanes }),
            );
            shrub.position.set(rCx + ox!, topY + 1.0, rCz + oz!);
            blkGrp.add(planter, shrub);
          }
        }
      } else {
        // 坡屋面（双坡 / 四坡 / 单坡）
        const xs = topPoly.map((p) => p.x);
        const ys = topPoly.map((p) => p.y);
        const rMinX = Math.min(...xs);
        const rMaxX = Math.max(...xs);
        const rMinZ = Math.min(...ys);
        const rMaxZ = Math.max(...ys);
        const rh = Math.max(0.8, block.roof?.height ?? 2.2);
        const rw = rMaxX - rMinX + 0.6;
        const rd = rMaxZ - rMinZ + 0.6;
        const tri = new THREE.Shape();
        if (roofType === 'shed') {
          tri.moveTo(-rd / 2, 0);
          tri.lineTo(rd / 2, rh);
          tri.lineTo(rd / 2, 0);
        } else {
          tri.moveTo(-rd / 2, 0);
          tri.lineTo(0, rh);
          tri.lineTo(rd / 2, 0);
        }
        tri.closePath();
        const roofGeo = new THREE.ExtrudeGeometry(tri, { depth: rw, bevelEnabled: false });
        roofGeo.translate(0, 0, -rw / 2);
        roofGeo.rotateY(Math.PI / 2);
        const pitched = new THREE.Mesh(roofGeo, roofCapMat);
        pitched.position.set((rMinX + rMaxX) / 2, topY, (rMinZ + rMaxZ) / 2);
        pitched.castShadow = !isWire;
        pitched.add(new THREE.LineSegments(new THREE.EdgesGeometry(roofGeo, 20), edgeLineMat));
        blkGrp.add(pitched);
      }
    }

    root.add(blkGrp);
  }

  // 出屋面楼梯间塔楼 + 百叶设备屏风
  const maxFloor = levels.length;
  for (const st of plan.stairs) {
    if (st.endFloor < maxFloor) continue;
    const host = blocks.find(
      (b) => (b.roof?.type ?? 'flat') === 'flat' && st.x >= b.ox - 0.5 && st.x <= b.ox + b.mW + 0.5 && st.y >= b.oy - 0.5 && st.y <= b.oy + b.mD + 0.5,
    );
    if (!host) continue;
    const topY = (Number(host.baseElev) || 0) + (Number(host.mH) || maxFloor * 3.6);
    const bh = new THREE.Mesh(new THREE.BoxGeometry(st.width, 2.5, st.depth * 0.72), wallMat);
    bh.position.set(st.x, topY + 1.25, st.y);
    bh.castShadow = !isWire;
    bh.add(new THREE.LineSegments(new THREE.EdgesGeometry(bh.geometry), edgeLineMat));
    const cap = new THREE.Mesh(new THREE.BoxGeometry(st.width + 0.2, 0.12, st.depth * 0.72 + 0.2), roofCapMat);
    cap.position.set(st.x, topY + 2.56, st.y);
    const hvac = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.45, 2.1), accentMat);
    hvac.position.set(st.x + st.width / 2 + 1.35, topY + 0.725, st.y);
    root.add(bh, cap, hvac);
  }

  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const span = Math.max(20, maxX - minX, maxZ - minZ, maxY * 1.4);

  // 场地铺装与极简配景树
  const groundMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isClay ? '#efede8' : '#e5e9ef'),
    roughness: 1,
    metalness: 0,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(span * 3.2, span * 3.2), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(cx, -0.02, cz);
  ground.receiveShadow = true;
  root.add(ground);

  const plaza = new THREE.Mesh(
    new THREE.BoxGeometry(maxX - minX + 10, 0.06, maxZ - minZ + 10),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(isClay ? '#f4f2ee' : '#e9e4db'), roughness: 0.96 }),
  );
  plaza.position.set(cx, -0.01, cz);
  plaza.receiveShadow = true;
  root.add(plaza);

  if (showEntourage && !isWire) {
    addStylizedTree3D(root, minX - 4.2, maxZ + 2.4, Math.min(8.2, maxY * 0.56), sectionClipPlanes);
    addStylizedTree3D(root, minX - 3.6, minZ - 2.2, Math.min(6.8, maxY * 0.48), sectionClipPlanes);
    addStylizedTree3D(root, maxX + 4.0, maxZ + 1.8, Math.min(7.4, maxY * 0.52), sectionClipPlanes);
    addStylizedTree3D(root, maxX + 3.5, minZ - 2.6, Math.min(6.2, maxY * 0.44), sectionClipPlanes);
  }

  return {
    root,
    bounds: { minX, maxX, minZ, maxZ, maxY, cx, cz, span },
  };
}
