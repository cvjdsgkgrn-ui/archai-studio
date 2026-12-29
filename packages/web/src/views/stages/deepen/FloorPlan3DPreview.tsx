// 2D 平面构件 → 3D 实时同步高精度建筑视口（Three.js，按需懒加载）：
// - 真实建筑细部：窗框/中梃/窗台板、门套/门扇/把手、推拉门导轨、斜梯板+踏步+栏杆（双跑/剪刀/旋转梯）、
//   顶底水平齐平的斜切斜柱、L/T 异形柱同向对齐、结构梁、楼板真实多边形+自由开洞挑空+安全护栏
// - 专业建筑光影与显示模式：PCF 柔光阴影、实体/白模/X-Ray 透视、仅看本层/剖切/整栋三态、专业图层显隐开关
// - 2D ↔ 3D 双向联动：3D 视口直接射线点选构件、双向高亮、聚焦选中构件（F 键）、分组 .GLB / .OBJ 导出
import { type MutableRefObject, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LAYER_3D_LABELS, type Layer3DVisibility } from './floor-plan-layers.js';
import {
  downloadTextFile,
  serializeGroupedObjWithMtl,
  triggerBlobDownload,
} from '../../../lib/floor-plan-export.js';
import {
  BEAM_KIND_META,
  OPENING_KIND_META,
  WALL_KIND_META,
  computeCutElevation,
  computePlanBounds,
  evaluateWallCutStatus,
  getBlockFloorPolygonWorld,
  getSlabVoidCornersWorld,
  getStairCornersWorld,
  pointInPolygon2D,
  polygonsOverlap2D,
  sanitizeWallHoles,
  splitWallByCutOpenings,
  wallLengthM,
  type ColumnShape,
  type FloorLevelInfo,
  type FloorPlanModel,
  type FloorPlanSelection,
  type PlanBeam,
  type PlanColumn,
  type PlanOpening,
  type PlanSlabVoid,
  type PlanStair,
  type PlanWall,
  type WallKind,
} from '../../../lib/floor-plan-model.js';
import { exportObjectAsGltf } from '../../../lib/massing-export.js';
import type { Massing } from '../../../lib/types.js';

export interface FloorPlan3DHandle {
  exportGlb: (filename: string) => Promise<{ bytes: number; filename: string }>;
  exportObj: (filename: string) => { bytes: number; filename: string };
  capturePng: (filename: string) => Promise<void>;
}

export interface FloorPlan3DPreviewProps {
  latestMassing: Massing | null;
  model: FloorPlanModel;
  levels: FloorLevelInfo[];
  currentFloor: number;
  selection?: FloorPlanSelection;
  onSelect?: (sel: FloorPlanSelection) => void;
  viewerRef?: MutableRefObject<FloorPlan3DHandle | null>;
  onReady?: () => void;
  layers?: Layer3DVisibility;
  onToggleLayer?: (key: keyof Layer3DVisibility) => void;
  heightClassName?: string;
}

type CameraPreset = 'axo' | 'top' | 'eye';
type RenderMode = 'solid' | 'clay' | 'xray';
type ClipMode = 'cut' | 'floor' | 'full';
type SunPreset = 'morning' | 'noon' | 'afternoon';

const SUN_PRESETS: Record<
  SunPreset,
  { label: string; color: number; intensity: number; dx: number; dy: number; dz: number }
> = {
  morning: { label: '上午', color: 0xfff7e6, intensity: 1.8, dx: 1.15, dy: 1.35, dz: 0.75 },
  noon: { label: '正午', color: 0xffffff, intensity: 2.0, dx: 0.25, dy: 2.1, dz: 0.55 },
  afternoon: { label: '下午', color: 0xffedd5, intensity: 1.75, dx: -1.15, dy: 1.25, dz: 0.85 },
};

const WALL_GROUP_NAME: Record<WallKind, string> = {
  bearing: 'Bearing_承重墙',
  shear: 'Shear_剪力墙',
  partition: 'Partition_隔墙',
  glass: 'Glass_玻璃幕墙',
  dwarf: 'Dwarf_矮墙',
};

const COLUMN_GROUP_NAME: Record<ColumnShape, string> = {
  square: 'Square_方柱',
  round: 'Round_圆柱',
  'l-shape': 'LShape_L形柱',
  't-shape': 'TShape_T形柱',
  slanted: 'Slanted_斜柱',
  tie: 'Tie_侧拉柱',
};

const SELECT_EMISSIVE = new THREE.Color('#1d4ed8');

function disposeGroup(group: THREE.Group) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  while (group.children.length > 0) {
    const child = group.children[0]!;
    group.remove(child);
    child.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => materials.add(m));
      else if (mat) materials.add(mat);
    });
  }
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
}

function getOrCreateSubgroup(parent: THREE.Group, name: string): THREE.Group {
  const existing = parent.children.find((c) => c.name === name);
  if (existing && existing instanceof THREE.Group) return existing;
  const g = new THREE.Group();
  g.name = name;
  parent.add(g);
  return g;
}

function tagPickable(root: THREE.Object3D, pickTarget: NonNullable<FloorPlanSelection>, bucket: THREE.Mesh[]) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.userData.pickTarget = pickTarget;
      bucket.push(mesh);
    }
  });
}

/** 构造带真实矩形门窗开洞的 3D 墙体 + 高精度门套/门扇/把手、窗框/中梃/窗台板。 */
function buildWallWithOpenings(
  wall: PlanWall,
  wallIndex: number,
  wallOpenings: PlanOpening[],
  baseElev: number,
  clipPlanes: THREE.Plane[],
  renderMode: RenderMode,
  selected: FloorPlanSelection,
  pickables: THREE.Mesh[],
  options: { includeWall: boolean; includeOpenings: boolean },
): {
  wallGroup: THREE.Group;
  doorGroups: THREE.Group[];
  windowGroups: THREE.Group[];
} {
  const wallGroup = new THREE.Group();
  wallGroup.name = `Wall_${wall.floor}F_${String(wallIndex + 1).padStart(2, '0')}`;
  const doorGroups: THREE.Group[] = [];
  const windowGroups: THREE.Group[] = [];

  const len = wallLengthM(wall);
  if (len < 0.05 || (!options.includeWall && !options.includeOpenings)) {
    return { wallGroup, doorGroups, windowGroups };
  }

  const thickness = Math.max(0.08, wall.thicknessMm / 1000);
  const height = Math.max(0.25, wall.height);
  const angle = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1);
  const isWallSelected = selected?.type === 'wall' && selected.id === wall.id;
  const isClay = renderMode === 'clay';
  const isXray = renderMode === 'xray';

  const validOpenings = sanitizeWallHoles(len, height, wallOpenings);

  if (options.includeWall) {
    wallGroup.position.set(wall.x1, baseElev, wall.y1);
    wallGroup.rotation.y = -angle;

    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(len, 0);
    shape.lineTo(len, height);
    shape.lineTo(0, height);
    shape.closePath();

    for (const { s, e, y0, y1 } of validOpenings) {
      const hole = new THREE.Path();
      hole.moveTo(s, y0);
      hole.lineTo(e, y0);
      hole.lineTo(e, y1);
      hole.lineTo(s, y1);
      hole.closePath();
      shape.holes.push(hole);
    }

    const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: false,
    });
    extrudeGeo.translate(0, 0, -thickness / 2);

    const isGlassWall = wall.kind === 'glass';
    const baseColor = isWallSelected
      ? '#93c5fd'
      : isGlassWall
        ? '#bae6fd'
        : isClay
          ? '#f8fafc'
          : WALL_KIND_META[wall.kind].color;

    const wallMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(baseColor),
      emissive: isWallSelected ? SELECT_EMISSIVE : new THREE.Color('#000000'),
      emissiveIntensity: isWallSelected ? 0.22 : 0,
      roughness: isGlassWall ? 0.14 : isClay ? 0.94 : 0.86,
      metalness: isGlassWall ? 0.12 : 0.02,
      transparent: isGlassWall || isXray,
      opacity: isGlassWall ? 0.38 : isXray ? 0.35 : 1,
      clippingPlanes: clipPlanes,
      side: THREE.DoubleSide,
    });
    const wallMesh = new THREE.Mesh(extrudeGeo, wallMat);
    wallMesh.name = `${wallGroup.name}_Body`;
    wallMesh.castShadow = !isGlassWall && !isXray;
    wallMesh.receiveShadow = !isXray;
    wallGroup.add(wallMesh);

    const edgeMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(isWallSelected ? '#1d4ed8' : isGlassWall ? '#0284c7' : '#334155'),
      transparent: true,
      opacity: isWallSelected ? 0.95 : isClay ? 0.65 : 0.42,
      clippingPlanes: clipPlanes,
    });
    wallGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(extrudeGeo, 25), edgeMat));

    // 玻璃幕墙竖向铝型材立挺（~1.5m 模数）与底/顶/中腰横挺
    if (isGlassWall) {
      const mullionMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(isWallSelected ? '#1d4ed8' : '#334155'),
        roughness: 0.42,
        metalness: 0.35,
        clippingPlanes: clipPlanes,
      });
      const md = thickness + 0.03;
      const bays = Math.max(2, Math.round(len / 1.5));
      for (let i = 0; i <= bays; i++) {
        const mx = (len / bays) * i;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, height, md), mullionMat);
        post.position.set(mx, height / 2, 0);
        post.castShadow = !isXray;
        wallGroup.add(post);
      }
      const railYs = height > 2.2 ? [0.04, 1.05, height - 0.04] : [0.04, height - 0.04];
      for (const ry of railYs) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.055, md), mullionMat);
        rail.position.set(len / 2, ry, 0);
        wallGroup.add(rail);
      }
    }

    tagPickable(wallGroup, { type: 'wall', id: wall.id }, pickables);
  }

  if (!options.includeOpenings) {
    return { wallGroup, doorGroups, windowGroups };
  }

  // 为每个洞口生成高精度门窗细部（门套/门扇/把手 或 窗框/中梃/窗台板/玻璃）
  validOpenings.forEach(({ s, e, y0, y1, op }, idx) => {
    const w = e - s;
    const h = y1 - y0;
    const cx = (s + e) / 2;
    const cy = (y0 + y1) / 2;
    const meta = OPENING_KIND_META[op.kind];
    const isOpSelected = selected?.type === 'opening' && selected.id === op.id;

    const opGroup = new THREE.Group();
    opGroup.position.set(wall.x1, baseElev, wall.y1);
    opGroup.rotation.y = -angle;

    const glassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(isOpSelected ? '#60a5fa' : '#bae6fd'),
      transparent: true,
      opacity: isXray ? 0.25 : 0.42,
      roughness: 0.1,
      metalness: 0.18,
      clippingPlanes: clipPlanes,
      side: THREE.DoubleSide,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(isOpSelected ? '#1d4ed8' : isClay ? '#64748b' : '#334155'),
      roughness: 0.48,
      metalness: 0.25,
      clippingPlanes: clipPlanes,
    });
    const sillMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(isOpSelected ? '#2563eb' : isClay ? '#e2e8f0' : '#cbd5e1'),
      roughness: 0.72,
      clippingPlanes: clipPlanes,
    });
    const doorFrameMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(isOpSelected ? '#1d4ed8' : isClay ? '#94a3b8' : '#78350f'),
      roughness: 0.62,
      clippingPlanes: clipPlanes,
    });
    const doorLeafMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(isOpSelected ? '#3b82f6' : isClay ? '#e2e8f0' : '#b45309'),
      roughness: 0.58,
      clippingPlanes: clipPlanes,
    });
    const handleMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#e2e8f0'),
      roughness: 0.25,
      metalness: 0.85,
      clippingPlanes: clipPlanes,
    });

    const fd = thickness + 0.03;
    const fw = 0.055;

    if (meta.category === 'window') {
      opGroup.name = `Window_${wall.floor}F_${String(wallIndex + 1).padStart(2, '0')}_${idx + 1}`;
      // 四周边框
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(w, fw, fd), frameMat);
      topBar.position.set(cx, y1 - fw / 2, 0);
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(w, fw, fd), frameMat);
      botBar.position.set(cx, y0 + fw / 2, 0);
      const leftBar = new THREE.Mesh(new THREE.BoxGeometry(fw, h, fd), frameMat);
      leftBar.position.set(s + fw / 2, cy, 0);
      const rightBar = new THREE.Mesh(new THREE.BoxGeometry(fw, h, fd), frameMat);
      rightBar.position.set(e - fw / 2, cy, 0);
      opGroup.add(topBar, botBar, leftBar, rightBar);

      // 窗台板（常规窗挑出墙面）
      if (y0 >= 0.2) {
        const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.045, thickness + 0.09), sillMat);
        sill.name = `${opGroup.name}_Sill`;
        sill.position.set(cx, y0 - 0.015, 0);
        sill.castShadow = !isXray;
        sill.receiveShadow = !isXray;
        opGroup.add(sill);
      }

      // 竖向中梃分格（宽窗自动 2~3 分格）
      const divCount = w >= 2.2 ? 3 : w >= 1.15 ? 2 : 1;
      for (let d = 1; d < divCount; d++) {
        const mx = s + (w / divCount) * d;
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.038, h - fw * 2, fd * 0.65), frameMat);
        mullion.position.set(mx, cy, 0);
        opGroup.add(mullion);
      }
      // 高窗横梃
      if (h >= 1.8) {
        const transom = new THREE.Mesh(new THREE.BoxGeometry(w - fw * 2, 0.038, fd * 0.65), frameMat);
        transom.position.set(cx, y0 + h * 0.72, 0);
        opGroup.add(transom);
      }

      // 玻璃面
      const pane = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.1, w - fw * 1.8), Math.max(0.1, h - fw * 1.8), 0.024), glassMat);
      pane.name = `${opGroup.name}_Glass`;
      pane.position.set(cx, cy, 0);
      opGroup.add(pane);

      tagPickable(opGroup, { type: 'opening', id: op.id }, pickables);
      windowGroups.push(opGroup);
    } else if (op.kind === 'sliding-door') {
      opGroup.name = `Door_${wall.floor}F_${String(wallIndex + 1).padStart(2, '0')}_${idx + 1}`;
      // 三边门套 + 底部铝轨
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(w, fw, fd), frameMat);
      topBar.position.set(cx, y1 - fw / 2, 0);
      const botTrack = new THREE.Mesh(new THREE.BoxGeometry(w, 0.025, fd), frameMat);
      botTrack.position.set(cx, y0 + 0.0125, 0);
      const leftBar = new THREE.Mesh(new THREE.BoxGeometry(fw, h, fd), frameMat);
      leftBar.position.set(s + fw / 2, cy, 0);
      const rightBar = new THREE.Mesh(new THREE.BoxGeometry(fw, h, fd), frameMat);
      rightBar.position.set(e - fw / 2, cy, 0);
      opGroup.add(topBar, botTrack, leftBar, rightBar);

      const leafW = (w - fw * 1.6) * 0.54;
      const leafH = Math.max(0.4, h - fw - 0.03);
      const makeSlideLeaf = (lx: number, lz: number, tag: string) => {
        const grp = new THREE.Group();
        grp.name = `${opGroup.name}_${tag}`;
        grp.position.set(lx, y0 + 0.025 + leafH / 2, lz);
        const stile = 0.045;
        const pane = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.1, leafW - stile * 2), Math.max(0.2, leafH - stile * 2), 0.02), glassMat);
        const sTop = new THREE.Mesh(new THREE.BoxGeometry(leafW, stile, 0.04), frameMat);
        sTop.position.y = leafH / 2 - stile / 2;
        const sBot = new THREE.Mesh(new THREE.BoxGeometry(leafW, stile * 1.4, 0.04), frameMat);
        sBot.position.y = -leafH / 2 + stile * 0.7;
        const sL = new THREE.Mesh(new THREE.BoxGeometry(stile, leafH, 0.04), frameMat);
        sL.position.x = -leafW / 2 + stile / 2;
        const sR = new THREE.Mesh(new THREE.BoxGeometry(stile, leafH, 0.04), frameMat);
        sR.position.x = leafW / 2 - stile / 2;
        grp.add(pane, sTop, sBot, sL, sR);
        return grp;
      };
      opGroup.add(
        makeSlideLeaf(s + fw + leafW / 2, 0.032, 'Leaf1'),
        makeSlideLeaf(e - fw - leafW / 2, -0.032, 'Leaf2'),
      );
      tagPickable(opGroup, { type: 'opening', id: op.id }, pickables);
      doorGroups.push(opGroup);
    } else {
      opGroup.name = `Door_${wall.floor}F_${String(wallIndex + 1).padStart(2, '0')}_${idx + 1}`;
      // 三边门套
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(w, fw, fd), doorFrameMat);
      topBar.position.set(cx, y1 - fw / 2, 0);
      const leftBar = new THREE.Mesh(new THREE.BoxGeometry(fw, h, fd), doorFrameMat);
      leftBar.position.set(s + fw / 2, cy, 0);
      const rightBar = new THREE.Mesh(new THREE.BoxGeometry(fw, h, fd), doorFrameMat);
      rightBar.position.set(e - fw / 2, cy, 0);
      opGroup.add(topBar, leftBar, rightBar);

      const clearW = Math.max(0.25, w - fw * 2);
      const clearH = Math.max(0.4, h - fw);
      const openAngle = Math.PI * 0.22; // 约 40° 建筑表现开启角

      const addDoorLeafWithHandle = (
        pivotX: number,
        leafWidth: number,
        sideSign: 1 | -1,
        rotSign: number,
        tag: string,
      ) => {
        const pivot = new THREE.Group();
        pivot.position.set(pivotX, y0, 0);
        pivot.rotation.y = rotSign * openAngle;
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafWidth, clearH, 0.045), doorLeafMat);
        leaf.name = `${opGroup.name}_${tag}`;
        leaf.position.set(sideSign * (leafWidth / 2), clearH / 2, 0);
        leaf.castShadow = !isXray;
        leaf.receiveShadow = !isXray;
        pivot.add(leaf);

        // 两侧执手门把手
        const handleY = Math.min(clearH - 0.2, 1.0);
        const handleX = sideSign * Math.max(0.1, leafWidth - 0.11);
        const handleBar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.11), handleMat);
        handleBar.position.set(handleX, handleY, 0);
        pivot.add(handleBar);
        opGroup.add(pivot);
      };

      if (op.kind === 'double-door') {
        const leafW = clearW / 2 - 0.01;
        addDoorLeafWithHandle(s + fw, leafW, 1, op.swingDir, 'LeafL');
        addDoorLeafWithHandle(e - fw, leafW, -1, -op.swingDir, 'LeafR');
      } else {
        addDoorLeafWithHandle(s + fw, clearW, 1, op.swingDir, 'Leaf');
      }
      tagPickable(opGroup, { type: 'opening', id: op.id }, pickables);
      doorGroups.push(opGroup);
    }
  });

  return { wallGroup, doorGroups, windowGroups };
}

/** 构造顶底水平齐平的斜切棱柱几何体（供斜柱使用，顶底严格贴合楼板不戳穿） */
function createShearedColumnGeometry(
  w: number,
  d: number,
  h: number,
  dx: number,
  dz: number,
  rotDeg: number,
): THREE.BufferGeometry {
  const hw = w / 2;
  const hd = d / 2;
  const rad = -(rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rot = (x: number, z: number): [number, number] => [x * cos + z * sin, -x * sin + z * cos];

  const baseCorners: [number, number][] = [
    rot(-hw, -hd),
    rot(hw, -hd),
    rot(hw, hd),
    rot(-hw, hd),
  ];

  // 8 个顶点：0..3 为底面 (y=0)，4..7 为顶面 (y=h, 偏移 dx, dz)
  const v: [number, number, number][] = [
    ...baseCorners.map(([x, z]): [number, number, number] => [x, 0, z]),
    ...baseCorners.map(([x, z]): [number, number, number] => [x + dx, h, z + dz]),
  ];

  const tris: number[] = [
    // 底面
    0, 1, 2, 0, 2, 3,
    // 顶面
    4, 6, 5, 4, 7, 6,
    // 四个侧面
    0, 4, 5, 0, 5, 1,
    1, 5, 6, 1, 6, 2,
    2, 6, 7, 2, 7, 3,
    3, 7, 4, 3, 4, 0,
  ];
  const positions = new Float32Array(tris.length * 3);
  tris.forEach((vi, i) => {
    const p = v[vi]!;
    positions[i * 3] = p[0];
    positions[i * 3 + 1] = p[1];
    positions[i * 3 + 2] = p[2];
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 构造 6 种建筑柱型（修复 L/T 形朝向与斜柱顶底齐平，并补齐轮廓棱线与侧拉锚固节点） */
function buildColumnMesh(
  col: PlanColumn,
  colIndex: number,
  baseElev: number,
  totalHeight: number,
  clipPlanes: THREE.Plane[],
  renderMode: RenderMode,
  selected: FloorPlanSelection,
  pickables: THREE.Mesh[],
): THREE.Group {
  const group = new THREE.Group();
  const refTag = col.axisRef ? col.axisRef.replace(/[^a-zA-Z0-9_-]/g, '') : String(colIndex + 1).padStart(2, '0');
  group.name = `Col_${refTag}_${col.shape}`;
  const w = Math.max(0.25, col.widthMm / 1000);
  const d = Math.max(0.25, col.depthMm / 1000);
  const h = Math.max(0.5, totalHeight);
  const isSelected = selected?.type === 'column' && selected.id === col.id;
  const isClay = renderMode === 'clay';
  const isXray = renderMode === 'xray';

  const colColor = isSelected
    ? '#60a5fa'
    : isClay
      ? '#e2e8f0'
      : col.shape === 'slanted'
        ? '#b45309'
        : col.shape === 'tie'
          ? '#0369a1'
          : '#475569';

  const colMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colColor),
    emissive: isSelected ? SELECT_EMISSIVE : new THREE.Color('#000000'),
    emissiveIntensity: isSelected ? 0.25 : 0,
    roughness: isClay ? 0.9 : 0.72,
    metalness: 0.08,
    transparent: isXray,
    opacity: isXray ? 0.45 : 1,
    clippingPlanes: clipPlanes,
  });
  const edgeMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(isSelected ? '#1d4ed8' : '#1e293b'),
    transparent: true,
    opacity: isSelected ? 0.95 : 0.45,
    clippingPlanes: clipPlanes,
  });

  if (col.shape === 'slanted') {
    const dx = Number(col.slantDx ?? 0.9);
    const dz = Number(col.slantDy ?? 0.4);
    group.position.set(col.x, baseElev, col.y);
    const geo = createShearedColumnGeometry(w, d, h, dx, dz, col.rotDeg);
    const mesh = new THREE.Mesh(geo, colMat);
    mesh.name = `${group.name}_Shaft`;
    mesh.castShadow = !isXray;
    mesh.receiveShadow = !isXray;
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), edgeMat));
    group.add(mesh);
    tagPickable(group, { type: 'column', id: col.id }, pickables);
    return group;
  }

  group.position.set(col.x, baseElev, col.y);
  group.rotation.y = -(col.rotDeg * Math.PI) / 180;

  if (col.shape === 'round') {
    const r = Math.max(w, d) / 2;
    const geo = new THREE.CylinderGeometry(r, r, h, 24);
    const mesh = new THREE.Mesh(geo, colMat);
    mesh.name = `${group.name}_Shaft`;
    mesh.position.y = h / 2;
    mesh.castShadow = !isXray;
    mesh.receiveShadow = !isXray;
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 35), edgeMat));
    group.add(mesh);
  } else if (col.shape === 'l-shape' || col.shape === 't-shape') {
    // 2D SVG 的 (x, y) 映射到 rotateX(-PI/2) 前的 Shape (x, -y)，确保 3D 朝向与 2D 完全一致
    const shape = new THREE.Shape();
    const arm = Math.max(0.18, w * 0.4);
    const pts: [number, number][] =
      col.shape === 'l-shape'
        ? [
            [-w / 2, -d / 2],
            [w / 2, -d / 2],
            [w / 2, -d / 2 + arm],
            [-w / 2 + arm, -d / 2 + arm],
            [-w / 2 + arm, d / 2],
            [-w / 2, d / 2],
          ]
        : [
            [-w / 2, -d / 2],
            [w / 2, -d / 2],
            [w / 2, -d / 2 + arm],
            [arm / 2, -d / 2 + arm],
            [arm / 2, d / 2],
            [-arm / 2, d / 2],
            [-arm / 2, -d / 2 + arm],
            [-w / 2, -d / 2 + arm],
          ];
    pts.forEach(([px, py], i) => {
      if (i === 0) shape.moveTo(px, -py);
      else shape.lineTo(px, -py);
    });
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, colMat);
    mesh.name = `${group.name}_Shaft`;
    mesh.castShadow = !isXray;
    mesh.receiveShadow = !isXray;
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), edgeMat));
    group.add(mesh);
  } else {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, colMat);
    mesh.name = `${group.name}_Shaft`;
    mesh.position.y = h / 2;
    mesh.castShadow = !isXray;
    mesh.receiveShadow = !isXray;
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
    group.add(mesh);

    if (col.shape === 'tie') {
      const dx = Number(col.slantDx ?? 1.2);
      const dz = Number(col.slantDy ?? 0);
      const tieStart = new THREE.Vector3(0, h * 0.85, 0);
      const tieEnd = new THREE.Vector3(dx, 0.12, dz);
      const dir = new THREE.Vector3().subVectors(tieEnd, tieStart);
      const rodMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(isSelected ? '#2563eb' : '#0284c7'),
        metalness: 0.55,
        roughness: 0.3,
        clippingPlanes: clipPlanes,
      });
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, dir.length(), 12), rodMat);
      rod.name = `${group.name}_TieRod`;
      rod.position.copy(tieStart).add(tieEnd).multiplyScalar(0.5);
      rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      rod.castShadow = !isXray;
      group.add(rod);

      // 柱身钢抱箍 + 地面锚固板
      const collar = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.14, d + 0.08), rodMat);
      collar.position.set(0, h * 0.85, 0);
      const anchor = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.08, 12), rodMat);
      anchor.position.set(dx, 0.04, dz);
      group.add(collar, anchor);
    }
  }

  tagPickable(group, { type: 'column', id: col.id }, pickables);
  return group;
}

/** 构造带斜梯板底的锯齿形单跑楼梯几何体（真实建筑剖面，告别实心大方块） */
function createSawtoothFlightGeometry(
  flightW: number,
  runLen: number,
  riseH: number,
  steps: number,
  waistThick = 0.16,
): THREE.ExtrudeGeometry {
  const tread = runLen / steps;
  const riser = riseH / steps;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  for (let i = 0; i < steps; i++) {
    shape.lineTo(i * tread, (i + 1) * riser);
    shape.lineTo((i + 1) * tread, (i + 1) * riser);
  }
  shape.lineTo(runLen, Math.max(0, riseH - waistThick));
  shape.lineTo(tread * 0.5, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: flightW, bevelEnabled: false });
  // 将 2D (x=run, y=rise, z=width) 旋转为 Three.js (x=width, y=rise, z=run)
  geo.translate(0, 0, -flightW / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/** 构造高精度楼梯间（完整区分双跑楼梯 / 剪刀梯 / 旋转楼梯，含斜梯板、栏杆扶手与平台板） */
function buildStairGroup(
  stair: PlanStair,
  stIdx: number,
  levels: FloorLevelInfo[],
  clipPlanes: THREE.Plane[],
  renderMode: RenderMode,
  selected: FloorPlanSelection,
  pickables: THREE.Mesh[],
): THREE.Group {
  const stairGroup = new THREE.Group();
  stairGroup.name = `Stair_${stIdx + 1}_${stair.startFloor}F-${stair.endFloor}F`;
  stairGroup.position.set(stair.x, 0, stair.y);
  stairGroup.rotation.y = -(stair.rotDeg * Math.PI) / 180;

  const isSelected = selected?.type === 'stair' && selected.id === stair.id;
  const isClay = renderMode === 'clay';
  const isXray = renderMode === 'xray';

  const concreteMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isSelected ? '#93c5fd' : isClay ? '#f1f5f9' : '#cbd5e1'),
    emissive: isSelected ? SELECT_EMISSIVE : new THREE.Color('#000000'),
    emissiveIntensity: isSelected ? 0.2 : 0,
    roughness: 0.85,
    transparent: isXray,
    opacity: isXray ? 0.45 : 1,
    clippingPlanes: clipPlanes,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isSelected ? '#1d4ed8' : '#334155'),
    roughness: 0.35,
    metalness: 0.55,
    clippingPlanes: clipPlanes,
  });
  const edgeMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(isSelected ? '#1d4ed8' : '#475569'),
    transparent: true,
    opacity: isSelected ? 0.95 : 0.4,
    clippingPlanes: clipPlanes,
  });

  const addSlopedRail = (
    x: number,
    y0: number,
    z0: number,
    y1: number,
    z1: number,
    parent: THREE.Group,
  ) => {
    const start = new THREE.Vector3(x, y0 + 0.95, z0);
    const end = new THREE.Vector3(x, y1 + 0.95, z1);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    if (len < 0.2) return;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, len, 8), railMat);
    bar.position.copy(start).add(end).multiplyScalar(0.5);
    bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    parent.add(bar);

    const postCount = Math.max(2, Math.round(len / 0.85));
    for (let p = 0; p <= postCount; p++) {
      const t = p / postCount;
      const py = y0 + (y1 - y0) * t;
      const pz = z0 + (z1 - z0) * t;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.95, 6), railMat);
      post.position.set(x, py + 0.475, pz);
      parent.add(post);
    }
  };

  // 1F→4F 楼梯仅包含 1F→2F、2F→3F、3F→4F 三段梯跑（不向上延伸出屋面）
  const maxFlightFloor = stair.endFloor > stair.startFloor ? stair.endFloor - 1 : stair.startFloor;
  for (let f = stair.startFloor; f <= maxFlightFloor; f++) {
    const lv = levels.find((l) => l.floor === f);
    if (!lv) continue;
    const fh = lv.floorHeight;

    if (stair.kind === 'spiral') {
      const radius = Math.max(1.1, Math.min(stair.width, stair.depth) / 2 - 0.1);
      const nSteps = Math.max(14, Math.min(24, Math.round(fh / 0.18)));
      const stepRise = fh / nSteps;

      const corePole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, fh, 16), railMat);
      corePole.name = `Stair_${stIdx + 1}_${f}F_Core`;
      corePole.position.set(0, lv.elev + fh / 2, 0);
      corePole.castShadow = !isXray;
      stairGroup.add(corePole);

      let prevTop: THREE.Vector3 | null = null;
      for (let s = 0; s < nSteps; s++) {
        const a0 = (s / nSteps) * Math.PI * 2;
        const a1 = ((s + 1.05) / nSteps) * Math.PI * 2;
        const shape = new THREE.Shape();
        shape.moveTo(Math.cos(a0) * 0.14, Math.sin(a0) * 0.14);
        shape.lineTo(Math.cos(a0) * radius, Math.sin(a0) * radius);
        shape.lineTo(Math.cos(a1) * radius, Math.sin(a1) * radius);
        shape.lineTo(Math.cos(a1) * 0.14, Math.sin(a1) * 0.14);
        shape.closePath();
        const treadGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.065, bevelEnabled: false });
        treadGeo.rotateX(-Math.PI / 2);
        const tread = new THREE.Mesh(treadGeo, concreteMat);
        tread.name = `Stair_${stIdx + 1}_${f}F_Step_${s + 1}`;
        tread.position.y = lv.elev + (s + 1) * stepRise - 0.065;
        tread.castShadow = !isXray;
        tread.receiveShadow = !isXray;
        stairGroup.add(tread);

        const midA = (a0 + a1) / 2;
        const px = Math.cos(midA) * (radius - 0.06);
        const pz = -Math.sin(midA) * (radius - 0.06);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.95, 6), railMat);
        post.position.set(px, lv.elev + (s + 1) * stepRise + 0.475, pz);
        stairGroup.add(post);

        const curTop = new THREE.Vector3(px, lv.elev + (s + 1) * stepRise + 0.95, pz);
        if (prevTop) {
          const segDir = new THREE.Vector3().subVectors(curTop, prevTop);
          const segBar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, segDir.length(), 6), railMat);
          segBar.position.copy(prevTop).add(curTop).multiplyScalar(0.5);
          segBar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), segDir.normalize());
          stairGroup.add(segBar);
        }
        prevTop = curTop;
      }
      continue;
    }

    const landD = Math.min(1.25, stair.depth * 0.2);
    const runLen = Math.max(1.8, stair.depth - landD * 2);
    const wellGap = Math.max(0.16, stair.width * 0.08);
    const flightW = Math.max(0.85, (stair.width - wellGap) / 2);
    const zStart = -stair.depth / 2 + landD;
    const zEnd = stair.depth / 2 - landD;

    if (stair.kind === 'scissor') {
      const steps = Math.max(12, Math.min(24, Math.round(fh / 0.17)));
      // 左跑正向全高、右跑反向全高，中间设隔墙
      const geoA = createSawtoothFlightGeometry(flightW, runLen, fh, steps);
      const flightA = new THREE.Mesh(geoA, concreteMat);
      flightA.name = `Stair_${stIdx + 1}_${f}F_ScissorA`;
      flightA.position.set(-(flightW / 2 + wellGap / 2), lv.elev, zStart);
      flightA.castShadow = !isXray;
      flightA.receiveShadow = !isXray;
      flightA.add(new THREE.LineSegments(new THREE.EdgesGeometry(geoA, 25), edgeMat));
      stairGroup.add(flightA);

      const geoB = createSawtoothFlightGeometry(flightW, runLen, fh, steps);
      const flightB = new THREE.Mesh(geoB, concreteMat);
      flightB.name = `Stair_${stIdx + 1}_${f}F_ScissorB`;
      flightB.position.set(flightW / 2 + wellGap / 2, lv.elev, zEnd);
      flightB.rotation.y = Math.PI;
      flightB.castShadow = !isXray;
      flightB.receiveShadow = !isXray;
      flightB.add(new THREE.LineSegments(new THREE.EdgesGeometry(geoB, 25), edgeMat));
      stairGroup.add(flightB);

      const divider = new THREE.Mesh(new THREE.BoxGeometry(0.1, fh, runLen), concreteMat);
      divider.position.set(0, lv.elev + fh / 2, 0);
      stairGroup.add(divider);

      addSlopedRail(-stair.width / 2 + 0.06, lv.elev, zStart, lv.elev + fh, zEnd, stairGroup);
      addSlopedRail(stair.width / 2 - 0.06, lv.elev, zEnd, lv.elev + fh, zStart, stairGroup);
      continue;
    }

    // 默认：双跑楼梯（下跑 + 中间休息平台 + 上跑 + 梯井栏杆扶手）
    const stepsPerFlight = Math.max(7, Math.min(14, Math.round(fh / 0.165 / 2)));
    const halfH = fh / 2;

    const geo1 = createSawtoothFlightGeometry(flightW, runLen, halfH, stepsPerFlight);
    const flight1 = new THREE.Mesh(geo1, concreteMat);
    flight1.name = `Stair_${stIdx + 1}_${f}F_Flight1`;
    flight1.position.set(-(flightW / 2 + wellGap / 2), lv.elev, zStart);
    flight1.castShadow = !isXray;
    flight1.receiveShadow = !isXray;
    flight1.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo1, 25), edgeMat));
    stairGroup.add(flight1);

    const geo2 = createSawtoothFlightGeometry(flightW, runLen, halfH, stepsPerFlight);
    const flight2 = new THREE.Mesh(geo2, concreteMat);
    flight2.name = `Stair_${stIdx + 1}_${f}F_Flight2`;
    flight2.position.set(flightW / 2 + wellGap / 2, lv.elev + halfH, zEnd);
    flight2.rotation.y = Math.PI;
    flight2.castShadow = !isXray;
    flight2.receiveShadow = !isXray;
    flight2.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo2, 25), edgeMat));
    stairGroup.add(flight2);

    const landGeo = new THREE.BoxGeometry(stair.width, 0.16, landD);
    const landing = new THREE.Mesh(landGeo, concreteMat);
    landing.name = `Stair_${stIdx + 1}_${f}F_Landing`;
    landing.position.set(0, lv.elev + halfH - 0.08, stair.depth / 2 - landD / 2);
    landing.castShadow = !isXray;
    landing.receiveShadow = !isXray;
    landing.add(new THREE.LineSegments(new THREE.EdgesGeometry(landGeo), edgeMat));
    stairGroup.add(landing);

    // 内侧梯井扶手栏杆
    addSlopedRail(-wellGap / 2, lv.elev, zStart, lv.elev + halfH, zEnd, stairGroup);
    addSlopedRail(wellGap / 2, lv.elev + halfH, zEnd, lv.elev + fh, zStart, stairGroup);
  }

  tagPickable(stairGroup, { type: 'stair', id: stair.id }, pickables);
  return stairGroup;
}

/** 构造结构梁 3D 构件（悬吊在所属楼层顶板之下） */
function buildBeamMesh(
  beam: PlanBeam,
  beamIndex: number,
  level: FloorLevelInfo,
  clipPlanes: THREE.Plane[],
  renderMode: RenderMode,
  selected: FloorPlanSelection,
  pickables: THREE.Mesh[],
): THREE.Group {
  const group = new THREE.Group();
  group.name = `Beam_${beam.floor}F_${String(beamIndex + 1).padStart(2, '0')}_${beam.kind}`;
  const len = wallLengthM(beam);
  if (len < 0.05) return group;

  const w = Math.max(0.12, beam.widthMm / 1000);
  const d = Math.max(0.18, beam.depthMm / 1000);
  const slabThick = 0.18;
  const topOffset = Number(beam.topOffsetM) || 0;
  const centerY = level.elev + level.floorHeight - slabThick - topOffset - d / 2;
  const angle = Math.atan2(beam.y2 - beam.y1, beam.x2 - beam.x1);
  const isSelected = selected?.type === 'beam' && selected.id === beam.id;
  const isClay = renderMode === 'clay';
  const isXray = renderMode === 'xray';

  group.position.set((beam.x1 + beam.x2) / 2, centerY, (beam.y1 + beam.y2) / 2);
  group.rotation.y = -angle;

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isSelected ? '#60a5fa' : isClay ? '#cbd5e1' : BEAM_KIND_META[beam.kind].color),
    emissive: isSelected ? SELECT_EMISSIVE : new THREE.Color('#000000'),
    emissiveIntensity: isSelected ? 0.25 : 0,
    roughness: 0.78,
    metalness: 0.06,
    transparent: isXray,
    opacity: isXray ? 0.45 : 1,
    clippingPlanes: clipPlanes,
  });
  const geo = new THREE.BoxGeometry(len, d, w);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `${group.name}_Body`;
  mesh.castShadow = !isXray;
  mesh.receiveShadow = !isXray;
  mesh.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({
        color: new THREE.Color(isSelected ? '#1d4ed8' : '#334155'),
        transparent: true,
        opacity: isSelected ? 0.95 : 0.45,
        clippingPlanes: clipPlanes,
      }),
    ),
  );
  group.add(mesh);

  tagPickable(group, { type: 'beam', id: beam.id }, pickables);
  return group;
}

/** 构造楼板洞口 / 挑空周边安全护栏（含玻璃栏板、立柱与金属扶手，支持 3D 直接点选） */
function buildSlabVoidRailing(
  sv: PlanSlabVoid,
  svIndex: number,
  levels: FloorLevelInfo[],
  clipPlanes: THREE.Plane[],
  renderMode: RenderMode,
  selected: FloorPlanSelection,
  pickables: THREE.Mesh[],
): THREE.Group {
  const group = new THREE.Group();
  group.name = `SlabVoid_${svIndex + 1}_${sv.startFloor}F-${sv.endFloor}F`;
  const isSelected = selected?.type === 'slab-void' && selected.id === sv.id;
  const isXray = renderMode === 'xray';

  const glassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isSelected ? '#60a5fa' : '#bae6fd'),
    transparent: true,
    opacity: isXray ? 0.22 : 0.36,
    roughness: 0.1,
    metalness: 0.15,
    clippingPlanes: clipPlanes,
    side: THREE.DoubleSide,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isSelected ? '#1d4ed8' : '#334155'),
    roughness: 0.35,
    metalness: 0.55,
    clippingPlanes: clipPlanes,
  });

  const corners = getSlabVoidCornersWorld(sv);
  const railH = 1.05;

  for (let f = sv.startFloor; f <= sv.endFloor; f++) {
    const lv = levels.find((l) => l.floor === f);
    if (!lv) continue;

    for (let i = 0; i < corners.length; i++) {
      const a = corners[i]!;
      const b = corners[(i + 1) % corners.length]!;
      const segLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (segLen < 0.2) continue;
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const mx = (a.x + b.x) / 2;
      const mz = (a.y + b.y) / 2;

      // 洞口收边踢脚线（无护栏时也保留收边，方便 3D 点选挑空）
      const curb = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.08, 0.08), railMat);
      curb.position.set(mx, lv.elev + 0.04, mz);
      curb.rotation.y = -ang;
      group.add(curb);

      if (sv.hasRailing !== false) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(segLen, railH - 0.08, 0.022), glassMat);
        panel.position.set(mx, lv.elev + 0.08 + (railH - 0.08) / 2, mz);
        panel.rotation.y = -ang;
        group.add(panel);

        const topBar = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.04, 0.045, 0.055), railMat);
        topBar.position.set(mx, lv.elev + railH, mz);
        topBar.rotation.y = -ang;
        group.add(topBar);

        const cornerPost = new THREE.Mesh(new THREE.BoxGeometry(0.05, railH, 0.05), railMat);
        cornerPost.position.set(a.x, lv.elev + railH / 2, a.y);
        group.add(cornerPost);
      }
    }
  }

  tagPickable(group, { type: 'slab-void', id: sv.id }, pickables);
  return group;
}

export function FloorPlan3DPreview({
  latestMassing,
  model,
  levels,
  currentFloor,
  selection = null,
  onSelect,
  viewerRef,
  onReady,
  layers: controlledLayers,
  onToggleLayer,
  heightClassName = 'h-[580px]',
}: FloorPlan3DPreviewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const layerMenuRef = useRef<HTMLDivElement | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [clipMode, setClipMode] = useState<ClipMode>('cut');
  const [renderMode, setRenderMode] = useState<RenderMode>('solid');
  const [preset, setPreset] = useState<CameraPreset>('axo');
  const [sunPreset, setSunPreset] = useState<SunPreset>('morning');
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);
  const [localLayers, setLocalLayers] = useState<Layer3DVisibility>({
    slabs: true,
    roof: true,
    walls: true,
    openings: true,
    columns: true,
    stairs: true,
    beams: true,
    axes: true,
  });
  const layers = controlledLayers ?? localLayers;
  const toggleLayer = (key: keyof Layer3DVisibility) => {
    if (onToggleLayer) onToggleLayer(key);
    else setLocalLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    if (!layerMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (layerMenuRef.current && !layerMenuRef.current.contains(e.target as Node)) {
        setLayerMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLayerMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [layerMenuOpen]);

  const bounds = useMemo(() => computePlanBounds(latestMassing, model), [latestMassing, model]);
  const currentLevel = levels.find((l) => l.floor === currentFloor) ?? levels[0]!;
  const cutZ = computeCutElevation(currentLevel, model.cutOffsetM);
  const buildingHeight = useMemo(() => {
    const last = levels[levels.length - 1];
    return last ? last.elev + last.floorHeight : 4.2;
  }, [levels]);

  // 最新视图上下文存入 ref，修复视角切换闭包陈旧问题并喂给 3D 射线拾取
  const liveRef = useRef({
    bounds,
    currentLevel,
    model,
    levels,
    selection,
    clipMode,
    sunPreset,
    buildingHeight,
    onSelect,
  });
  liveRef.current = {
    bounds,
    currentLevel,
    model,
    levels,
    selection,
    clipMode,
    sunPreset,
    buildingHeight,
    onSelect,
  };

  const runtimeRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    sunLight: THREE.DirectionalLight;
    exportRoot: THREE.Group;
    helperGroup: THREE.Group;
    pickables: THREE.Mesh[];
    clipPlanes: THREE.Plane[];
    applyView: (p: CameraPreset) => void;
    focusSelection: () => void;
  } | null>(null);

  // 暴露分组模型导出与 3D 渲染图抓拍句柄
  useEffect(() => {
    if (!viewerRef) return;
    viewerRef.current = {
      exportGlb: async (filename: string) => {
        const rt = runtimeRef.current;
        if (!rt) throw new Error('3D 视口尚未就绪');
        return exportObjectAsGltf(rt.exportRoot, filename, true);
      },
      exportObj: (filename: string) => {
        const rt = runtimeRef.current;
        if (!rt) throw new Error('3D 视口尚未就绪');
        const mtlFilename = filename.replace(/\.obj$/i, '.mtl');
        const { obj, mtl } = serializeGroupedObjWithMtl(rt.exportRoot, mtlFilename);
        downloadTextFile(obj, filename, 'text/plain;charset=utf-8');
        downloadTextFile(mtl, mtlFilename, 'text/plain;charset=utf-8');
        return { bytes: new Blob([obj, mtl]).size, filename };
      },
      capturePng: async (filename: string) => {
        const rt = runtimeRef.current;
        if (!rt) throw new Error('3D 视口尚未就绪');
        const host = hostRef.current;
        const origW = host?.clientWidth || rt.renderer.domElement.clientWidth || 800;
        const origH = host?.clientHeight || rt.renderer.domElement.clientHeight || 480;
        const origPixelRatio = rt.renderer.getPixelRatio();
        const origAspect = rt.camera.aspect;

        const outW = 1920;
        const outH = 1280;
        const captionH = 80;
        try {
          rt.renderer.setPixelRatio(1);
          rt.renderer.setSize(outW, outH, false);
          rt.camera.aspect = outW / outH;
          rt.camera.updateProjectionMatrix();
          rt.renderer.render(rt.scene, rt.camera);

          const canvas = document.createElement('canvas');
          canvas.width = outW;
          canvas.height = outH + captionH;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('无法创建 2D 合成画布');
          ctx.drawImage(rt.renderer.domElement, 0, 0, outW, outH);

          const { currentLevel: lv, clipMode: cm, sunPreset: sp, model: m } = liveRef.current;
          const modeLabel = cm === 'full' ? '整栋透视' : cm === 'floor' ? '仅看本层' : `水平剖切 +${computeCutElevation(lv, m.cutOffsetM).toFixed(2)}m`;
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, outH, outW, captionH);
          ctx.fillStyle = '#f8fafc';
          ctx.font = '600 28px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
          ctx.fillText(
            `ArchAI Studio · ${lv.label} ${modeLabel} · ${SUN_PRESETS[sp].label}日照 · 墙 ${m.walls.length} / 门窗 ${(m.openings ?? []).length} / 柱 ${m.columns.length} / 梁 ${(m.beams ?? []).length} / 梯 ${m.stairs.length}`,
            42,
            outH + 50,
          );

          const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((b) => {
              if (b) resolve(b);
              else reject(new Error('3D 渲染图编码失败'));
            }, 'image/png');
          });
          triggerBlobDownload(blob, filename);
        } finally {
          rt.renderer.setPixelRatio(origPixelRatio);
          rt.renderer.setSize(origW, origH, false);
          rt.camera.aspect = origAspect;
          rt.camera.updateProjectionMatrix();
          rt.renderer.render(rt.scene, rt.camera);
        }
      },
    };
    onReady?.();
    return () => {
      viewerRef.current = null;
    };
  }, [viewerRef, onReady]);

  // 1) 初始化 Three.js 视口（含柔光阴影、ACES 色调映射与 3D 射线拾取）
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
      if (!gl) throw new Error('WebGL unavailable');
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch {
      setUnsupported(true);
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef2f6');
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 1500);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.localClippingEnabled = true;
    host.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    // 建筑三点光：天光半球 + 主太阳柔光阴影 + 冷色轮廓补光
    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x94a3b8, 1.15));
    const sunLight = new THREE.DirectionalLight(0xfffaf0, 1.85);
    sunLight.position.set(45, 72, 38);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.03;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.55);
    rimLight.position.set(-40, 35, -30);
    scene.add(rimLight);

    const exportRoot = new THREE.Group();
    exportRoot.name = 'FloorPlan_Model';
    scene.add(exportRoot);

    const helperGroup = new THREE.Group();
    helperGroup.name = 'Viewport_Helpers';
    scene.add(helperGroup);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495;

    const applyView = (kind: CameraPreset) => {
      const { bounds: b, currentLevel: lv, clipMode: cm, buildingHeight: bh } = liveRef.current;
      const cx = (b.minX + b.maxX) / 2;
      const cz = (b.minY + b.maxY) / 2;
      const isFull = cm === 'full';
      const span = isFull
        ? Math.max(24, b.width * 1.25, b.height * 1.25, bh * 2.1)
        : Math.max(16, b.width, b.height);
      const targetY = isFull ? Math.max(2, bh * 0.48) : Math.max(1.5, lv.elev + 1.5);
      const target = new THREE.Vector3(cx, targetY, cz);
      if (kind === 'top') {
        camera.position.set(cx, targetY + span * 1.55, cz + 0.01);
      } else if (kind === 'eye') {
        camera.position.set(cx - span * 0.65, isFull ? Math.max(2.6, bh * 0.25) : lv.elev + 2.4, cz + span * 0.65);
      } else {
        camera.position.set(cx + span * 0.98, targetY + span * 0.78, cz + span * 1.02);
      }
      controls.target.copy(target);
      controls.update();
    };

    const focusSelection = () => {
      const { selection: sel, model: m, levels: lvs, currentLevel: lv } = liveRef.current;
      if (!sel) {
        applyView('axo');
        return;
      }
      let tx: number | null = null;
      let ty = lv.elev + 1.5;
      let tz: number | null = null;
      let dist = 12;
      if (sel.type === 'wall') {
        const w = m.walls.find((x) => x.id === sel.id);
        if (w) {
          tx = (w.x1 + w.x2) / 2;
          tz = (w.y1 + w.y2) / 2;
          const wlv = lvs.find((l) => l.floor === w.floor) ?? lv;
          ty = wlv.elev + w.height / 2;
          dist = Math.max(8, wallLengthM(w) * 1.6);
        }
      } else if (sel.type === 'beam') {
        const bm = (m.beams ?? []).find((x) => x.id === sel.id);
        if (bm) {
          tx = (bm.x1 + bm.x2) / 2;
          tz = (bm.y1 + bm.y2) / 2;
          const blv = lvs.find((l) => l.floor === bm.floor) ?? lv;
          ty = blv.elev + blv.floorHeight - 0.5;
          dist = Math.max(8, wallLengthM(bm) * 1.6);
        }
      } else if (sel.type === 'column') {
        const c = m.columns.find((x) => x.id === sel.id);
        if (c) {
          tx = c.x;
          tz = c.y;
          dist = 9;
        }
      } else if (sel.type === 'stair') {
        const st = m.stairs.find((x) => x.id === sel.id);
        if (st) {
          tx = st.x;
          tz = st.y;
          dist = Math.max(10, Math.max(st.width, st.depth) * 2.2);
        }
      } else if (sel.type === 'slab-void') {
        const sv = (m.slabVoids ?? []).find((x) => x.id === sel.id);
        if (sv) {
          tx = sv.x;
          tz = sv.y;
          dist = Math.max(10, Math.max(sv.width, sv.depth) * 2.2);
        }
      } else if (sel.type === 'opening') {
        const op = (m.openings ?? []).find((x) => x.id === sel.id);
        const hostWall = op ? m.walls.find((w) => w.id === op.wallId) : null;
        if (op && hostWall) {
          const len = Math.max(0.1, wallLengthM(hostWall));
          tx = hostWall.x1 + ((hostWall.x2 - hostWall.x1) / len) * op.offsetM;
          tz = hostWall.y1 + ((hostWall.y2 - hostWall.y1) / len) * op.offsetM;
          const wlv = lvs.find((l) => l.floor === hostWall.floor) ?? lv;
          ty = wlv.elev + op.sillHeightM + op.heightM / 2;
          dist = 7;
        }
      }
      if (tx === null || tz === null) return;
      controls.target.set(tx, ty, tz);
      camera.position.set(tx + dist * 0.65, ty + dist * 0.55, tz + dist * 0.65);
      controls.update();
    };

    const rt = {
      scene,
      camera,
      renderer,
      controls,
      sunLight,
      exportRoot,
      helperGroup,
      pickables: [] as THREE.Mesh[],
      clipPlanes: [] as THREE.Plane[],
      applyView,
      focusSelection,
    };
    runtimeRef.current = rt;
    applyView('axo');

    // 3D 视口直接点击拾取构件（区分拖动旋转与短点选）
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      if (!liveRef.current.onSelect) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(rt.pickables, false);
      const hitTarget = hits.find(
        (h) =>
          h.object.visible &&
          Boolean(h.object.userData.pickTarget) &&
          rt.clipPlanes.every((plane) => plane.distanceToPoint(h.point) >= -1e-3),
      )?.object.userData.pickTarget as FloorPlanSelection | undefined;
      liveRef.current.onSelect(hitTarget ?? null);
    };

    const onDoubleClick = () => {
      focusSelection();
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);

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
    renderer.setAnimationLoop(() => {
      if (!alive) return;
      controls.update();
      renderer.render(scene, camera);
    });

    return () => {
      alive = false;
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      renderer.setAnimationLoop(null);
      controls.dispose();
      disposeGroup(exportRoot);
      disposeGroup(helperGroup);
      renderer.dispose();
      renderer.domElement.remove();
      runtimeRef.current = null;
    };
  }, []);

  // 键盘视角快捷键：1 轴测 / 2 顶视 / 3 平视 / F 聚焦选中
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '1') {
        setPreset('axo');
        runtimeRef.current?.applyView('axo');
      } else if (e.key === '2') {
        setPreset('top');
        runtimeRef.current?.applyView('top');
      } else if (e.key === '3') {
        setPreset('eye');
        runtimeRef.current?.applyView('eye');
      } else if (e.key.toLowerCase() === 'f') {
        runtimeRef.current?.focusSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

    // 切换至整栋视图时自动适配全楼包围高度，避免顶层被裁切
    useEffect(() => {
      if (clipMode === 'full') runtimeRef.current?.applyView(preset);
    }, [clipMode]);

    // 2) 实时同步 2D 平面构件 → 分组高精度 3D 场景树（不重置相机视角）
    useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    disposeGroup(rt.exportRoot);
    disposeGroup(rt.helperGroup);
    rt.pickables = [];

    const isClay = renderMode === 'clay';
    const isXray = renderMode === 'xray';
    rt.scene.background = new THREE.Color(isClay ? '#f8f7f3' : '#eef2f6');

    // 三态剖切平面：cut（剖切至当前剖切面）/ floor（仅看本层，上切面避开上层 180mm 楼板）/ full（整栋透视）
    const clipPlanes: THREE.Plane[] =
      clipMode === 'cut'
        ? [new THREE.Plane(new THREE.Vector3(0, -1, 0), cutZ)]
        : clipMode === 'floor'
          ? [
              new THREE.Plane(new THREE.Vector3(0, -1, 0), currentLevel.elev + currentLevel.floorHeight - 0.19),
              new THREE.Plane(new THREE.Vector3(0, 1, 0), -(currentLevel.elev - 0.22)),
            ]
          : [];
    rt.clipPlanes = clipPlanes;

    // 更新主太阳方位与色温（上午 / 正午 / 下午），阴影视锥紧贴当前模型包围盒
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cz = (bounds.minY + bounds.maxY) / 2;
    const halfSpan = Math.max(18, Math.max(bounds.width, bounds.height, buildingHeight) * 0.85);
    const sunCfg = SUN_PRESETS[sunPreset];
    rt.sunLight.color.setHex(sunCfg.color);
    rt.sunLight.intensity = sunCfg.intensity;
    rt.sunLight.position.set(cx + halfSpan * sunCfg.dx, halfSpan * sunCfg.dy, cz + halfSpan * sunCfg.dz);
    rt.sunLight.target.position.set(cx, clipMode === 'full' ? buildingHeight * 0.3 : currentLevel.elev, cz);
    rt.sunLight.shadow.camera.left = -halfSpan;
    rt.sunLight.shadow.camera.right = halfSpan;
    rt.sunLight.shadow.camera.top = halfSpan;
    rt.sunLight.shadow.camera.bottom = -halfSpan;
    rt.sunLight.shadow.camera.near = 1;
    rt.sunLight.shadow.camera.far = halfSpan * 5;
    rt.sunLight.shadow.camera.updateProjectionMatrix();

    // ── 辅助参考（地面、米制网格、3D 轴网、剖切框，不进入 exportRoot）──
    const padW = bounds.width + 18;
    const padD = bounds.height + 18;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(padW, padD),
      new THREE.MeshStandardMaterial({
        color: isClay ? '#f1efe9' : '#e6ebf1',
        roughness: 1,
        metalness: 0,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, -0.22, cz); // 位于首层 180mm 楼板底面之下，杜绝 Z-fighting
    ground.receiveShadow = true;
    rt.helperGroup.add(ground);

    // 地面参考网格
    const gridSpan = Math.ceil(Math.max(padW, padD) / 4) * 4;
    const gridHelper = new THREE.GridHelper(gridSpan, Math.max(8, Math.round(gridSpan / 2)), 0xcbd5e1, 0xdbe3ec);
    gridHelper.position.set(Math.round(cx / 2) * 2, -0.2, Math.round(cz / 2) * 2);
    rt.helperGroup.add(gridHelper);

    // 3D 地面轴网投影
    if (layers.axes && model.axes.length > 0) {
      const axisPts: number[] = [];
      const padAxis = 3.5;
      for (const ax of model.axes) {
        if (ax.orientation === 'vertical') {
          axisPts.push(ax.coord, -0.18, bounds.minY - padAxis, ax.coord, -0.18, bounds.maxY + padAxis);
        } else {
          axisPts.push(bounds.minX - padAxis, -0.18, ax.coord, bounds.maxX + padAxis, -0.18, ax.coord);
        }
      }
      const axGeo = new THREE.BufferGeometry();
      axGeo.setAttribute('position', new THREE.Float32BufferAttribute(axisPts, 3));
      const axLines = new THREE.LineSegments(
        axGeo,
        new THREE.LineBasicMaterial({ color: '#ef4444', transparent: true, opacity: 0.32 }),
      );
      rt.helperGroup.add(axLines);
    }

    // 3D 地面指北箭头（+Z 为南、-Z 为北，与 2D 平面坐标一致）
    const northGroup = new THREE.Group();
    northGroup.name = 'North_Compass';
    northGroup.position.set(bounds.maxX + 4.2, -0.15, bounds.minY - 1.5);
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, -1.6);
    arrowShape.lineTo(0.7, 0.7);
    arrowShape.lineTo(0, 0.25);
    arrowShape.lineTo(-0.7, 0.7);
    arrowShape.closePath();
    const arrowGeo = new THREE.ShapeGeometry(arrowShape);
    arrowGeo.rotateX(Math.PI / 2);
    northGroup.add(
      new THREE.Mesh(
        arrowGeo,
        new THREE.MeshBasicMaterial({ color: '#1e293b', side: THREE.DoubleSide }),
      ),
    );
    const ringGeo = new THREE.RingGeometry(1.75, 1.9, 32);
    ringGeo.rotateX(-Math.PI / 2);
    northGroup.add(
      new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: '#475569', side: THREE.DoubleSide }),
      ),
    );
    rt.helperGroup.add(northGroup);

    // 剖切面参考线框 + GB/T 50104 墙/柱实心涂黑封口（消除剖切薄壳空心感）
    if (clipMode === 'cut') {
      const cutPlaneGeo = new THREE.PlaneGeometry(bounds.width + 4, bounds.height + 4);
      const cutPlaneMesh = new THREE.Mesh(
        cutPlaneGeo,
        new THREE.MeshBasicMaterial({
          color: '#0284c7',
          transparent: true,
          opacity: 0.045,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      cutPlaneMesh.rotation.x = -Math.PI / 2;
      cutPlaneMesh.position.set(cx, cutZ, cz);
      cutPlaneMesh.add(
        new THREE.LineSegments(
          new THREE.EdgesGeometry(cutPlaneGeo),
          new THREE.LineBasicMaterial({ color: '#0284c7', transparent: true, opacity: 0.65 }),
        ),
      );
      rt.helperGroup.add(cutPlaneMesh);

      const pocheGroup = new THREE.Group();
      pocheGroup.name = 'CutPoche_剖切封口';
      const pocheMat = new THREE.MeshBasicMaterial({ color: '#1e293b', side: THREE.DoubleSide });
      const pocheSelMat = new THREE.MeshBasicMaterial({ color: '#1d4ed8', side: THREE.DoubleSide });
      if (layers.walls) {
        const allOpenings = model.openings ?? [];
        for (const wall of model.walls) {
          if (evaluateWallCutStatus(wall, currentFloor, model.cutOffsetM, levels) !== 'cut') continue;
          const thick = Math.max(0.08, wall.thicknessMm / 1000);
          const angle = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1);
          const isSel = selection?.type === 'wall' && selection.id === wall.id;
          const segs = splitWallByCutOpenings(wall, allOpenings, currentFloor, model.cutOffsetM, levels);
          for (const seg of segs) {
            const segLen = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
            if (segLen < 0.05) continue;
            const cap = new THREE.Mesh(
              new THREE.PlaneGeometry(segLen, thick),
              isSel ? pocheSelMat : pocheMat,
            );
            cap.rotation.order = 'YXZ';
            cap.rotation.x = -Math.PI / 2;
            cap.rotation.y = -angle;
            cap.position.set((seg.x1 + seg.x2) / 2, cutZ - 0.004, (seg.y1 + seg.y2) / 2);
            pocheGroup.add(cap);
          }
        }
      }
      if (layers.columns) {
        for (const col of model.columns) {
          if (currentFloor < col.startFloor || currentFloor > col.endFloor) continue;
          if (col.shape === 'slanted') continue;
          const w = Math.max(0.25, col.widthMm / 1000);
          const d = Math.max(0.25, col.depthMm / 1000);
          const isSel = selection?.type === 'column' && selection.id === col.id;
          const geo =
            col.shape === 'round'
              ? new THREE.CircleGeometry(Math.max(w, d) / 2, 24)
              : new THREE.PlaneGeometry(w, d);
          const cap = new THREE.Mesh(geo, isSel ? pocheSelMat : pocheMat);
          cap.rotation.order = 'YXZ';
          cap.rotation.x = -Math.PI / 2;
          cap.rotation.y = -(col.rotDeg * Math.PI) / 180;
          cap.position.set(col.x, cutZ - 0.003, col.y);
          pocheGroup.add(cap);
        }
      }
      rt.helperGroup.add(pocheGroup);
    }

    // ── 正式导出层级树：00_Slabs ~ 06_SlabVoids ──
    const slabsGroup = getOrCreateSubgroup(rt.exportRoot, '00_Slabs_楼板');
    const wallsGroup = getOrCreateSubgroup(rt.exportRoot, '01_Walls_墙体');
    const openingsGroup = getOrCreateSubgroup(rt.exportRoot, '02_Openings_门窗');
    const doorsGroup = getOrCreateSubgroup(openingsGroup, 'Doors_门');
    const windowsGroup = getOrCreateSubgroup(openingsGroup, 'Windows_窗');
    const columnsGroup = getOrCreateSubgroup(rt.exportRoot, '03_Columns_结构柱');
    const stairsGroup = getOrCreateSubgroup(rt.exportRoot, '04_Stairs_楼梯间');
    const beamsGroup = getOrCreateSubgroup(rt.exportRoot, '05_Beams_结构梁');
    const slabVoidsGroup = getOrCreateSubgroup(rt.exportRoot, '06_SlabVoids_挑空护栏');

    const slabVoids = model.slabVoids ?? [];

    // 00_Slabs_楼板（按体块真实多边形/退台/旋转角挤出，并真实挖空挑空洞口与楼梯井，可选顶层屋面板）
    if (layers.slabs || layers.roof) {
      const slabThick = 0.18;
      const slabMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(isClay ? '#f1f5f9' : '#dde3ea'),
        transparent: isXray,
        opacity: isXray ? 0.28 : 1,
        roughness: 0.88,
        metalness: 0.02,
        clippingPlanes: clipPlanes,
      });
      const roofMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(isClay ? '#e7e5e4' : '#cbd5e1'),
        transparent: isXray,
        opacity: isXray ? 0.25 : 1,
        roughness: 0.9,
        metalness: 0.02,
        clippingPlanes: clipPlanes,
      });
      const slabEdgeMat = new THREE.LineBasicMaterial({
        color: new THREE.Color('#64748b'),
        transparent: true,
        opacity: 0.42,
        clippingPlanes: clipPlanes,
      });

      const blocks = latestMassing?.blocks ?? [];
      blocks.forEach((b, bIdx) => {
        const totalLayers = Math.max(b.layers, levels.length);
        let topIdx = -1;
        for (let i = 0; i < totalLayers; i++) {
          if (i >= b.layers && !model.customLevels) break;
          topIdx = i;
          if (!layers.slabs) continue;

          const floorNum = i + 1;
          const lv = levels[i];
          const yElev = lv ? lv.elev : (Number(b.baseElev) || 0) + i * (Number(b.floorH) || 4.0);
          const poly = getBlockFloorPolygonWorld(b, Math.min(i, Math.max(0, b.layers - 1)));
          if (poly.length < 3) continue;

          const shape = new THREE.Shape();
          poly.forEach((p, idx) => {
            if (idx === 0) shape.moveTo(p.x, -p.y);
            else shape.lineTo(p.x, -p.y);
          });
          shape.closePath();

          const acceptedHolePolys: { x: number; y: number }[][] = [];
          const tryAddHole = (holePts: { x: number; y: number }[]): boolean => {
            if (holePts.length < 3) return false;
            if (!holePts.every((c) => pointInPolygon2D(c.x, c.y, poly, -0.05))) return false;
            if (acceptedHolePolys.some((prev) => polygonsOverlap2D(prev, holePts))) return false;
            const hole = new THREE.Path();
            holePts.forEach((c, idx) => {
              if (idx === 0) hole.moveTo(c.x, -c.y);
              else hole.lineTo(c.x, -c.y);
            });
            hole.closePath();
            shape.holes.push(hole);
            acceptedHolePolys.push(holePts);
            return true;
          };

          // 1) 将覆盖本楼层的楼板洞口/挑空作为真实孔洞挖空
          for (const sv of slabVoids) {
            if (floorNum < sv.startFloor || floorNum > sv.endFloor) continue;
            tryAddHole(getSlabVoidCornersWorld(sv));
          }

          // 2) 将上层楼板的楼梯井真实挖空，并在非入口 3 边加设楼梯井安全护栏
          for (const stair of model.stairs) {
            if (floorNum <= stair.startFloor || floorNum > stair.endFloor) continue;
            const holePts = getStairCornersWorld(stair, 0.04);
            const cutOk = tryAddHole(holePts);
            if (cutOk && layers.stairs && stair.kind !== 'spiral' && holePts.length === 4) {
              const guardMat = new THREE.MeshStandardMaterial({
                color: new THREE.Color('#334155'),
                roughness: 0.4,
                metalness: 0.5,
                clippingPlanes: clipPlanes,
              });
              const guardGlassMat = new THREE.MeshStandardMaterial({
                color: new THREE.Color('#bae6fd'),
                transparent: true,
                opacity: isXray ? 0.2 : 0.34,
                roughness: 0.1,
                clippingPlanes: clipPlanes,
                side: THREE.DoubleSide,
              });
              const guardGrp = new THREE.Group();
              guardGrp.name = `StairGuard_${floorNum}F`;
              for (let ei = 0; ei < 3; ei++) {
                const a = holePts[ei]!;
                const c = holePts[(ei + 1) % 4]!;
                const segL = Math.hypot(c.x - a.x, c.y - a.y);
                if (segL < 0.25) continue;
                const ang = Math.atan2(c.y - a.y, c.x - a.x);
                const mx = (a.x + c.x) / 2;
                const mz = (a.y + c.y) / 2;
                const pane = new THREE.Mesh(new THREE.BoxGeometry(segL, 0.9, 0.02), guardGlassMat);
                pane.position.set(mx, yElev + 0.48, mz);
                pane.rotation.y = -ang;
                const rail = new THREE.Mesh(new THREE.BoxGeometry(segL + 0.04, 0.045, 0.05), guardMat);
                rail.position.set(mx, yElev + 0.96, mz);
                rail.rotation.y = -ang;
                guardGrp.add(pane, rail);
              }
              stairsGroup.add(guardGrp);
            }
          }

          const slabGeo = new THREE.ExtrudeGeometry(shape, { depth: slabThick, bevelEnabled: false });
          slabGeo.rotateX(-Math.PI / 2);
          const slab = new THREE.Mesh(slabGeo, slabMat);
          slab.name = `Slab_${floorNum}F_B${bIdx + 1}`;
          slab.position.y = yElev - slabThick;
          slab.castShadow = !isXray;
          slab.receiveShadow = !isXray;
          slab.add(new THREE.LineSegments(new THREE.EdgesGeometry(slabGeo, 20), slabEdgeMat));
          slabsGroup.add(slab);
        }

        // 顶层屋面板（整栋模式下完整封顶；剖切/仅本层模式下自动被剖切面裁切隐藏）
        if (layers.roof && topIdx >= 0) {
          const topLv = levels[Math.min(topIdx, levels.length - 1)];
          const topElev = topLv
            ? topLv.elev + topLv.floorHeight
            : (Number(b.baseElev) || 0) + b.layers * (Number(b.floorH) || 4.0);
          const roofPoly = getBlockFloorPolygonWorld(b, Math.min(topIdx, Math.max(0, b.layers - 1)));
          if (roofPoly.length >= 3) {
            const roofShape = new THREE.Shape();
            roofPoly.forEach((p, idx) => {
              if (idx === 0) roofShape.moveTo(p.x, -p.y);
              else roofShape.lineTo(p.x, -p.y);
            });
            roofShape.closePath();
            const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: slabThick, bevelEnabled: false });
            roofGeo.rotateX(-Math.PI / 2);
            const roofMesh = new THREE.Mesh(roofGeo, roofMat);
            roofMesh.name = `Roof_B${bIdx + 1}`;
            roofMesh.position.y = topElev - slabThick;
            roofMesh.castShadow = !isXray;
            roofMesh.receiveShadow = !isXray;
            roofMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(roofGeo, 20), slabEdgeMat));
            slabsGroup.add(roofMesh);

            // 屋顶建筑女儿墙（0.9m 高）与顶部浅灰金属压顶（整栋视图呈现完整建筑屋面轮廓）
            const parapetGrp = new THREE.Group();
            parapetGrp.name = `Roof_B${bIdx + 1}_Parapet`;
            const parapetMat = new THREE.MeshStandardMaterial({
              color: new THREE.Color(isClay ? '#f1f5f9' : '#d6dde6'),
              transparent: isXray,
              opacity: isXray ? 0.3 : 1,
              roughness: 0.85,
              clippingPlanes: clipPlanes,
            });
            const copingMat = new THREE.MeshStandardMaterial({
              color: new THREE.Color(isClay ? '#cbd5e1' : '#64748b'),
              roughness: 0.45,
              metalness: 0.25,
              clippingPlanes: clipPlanes,
            });
            for (let pi = 0; pi < roofPoly.length; pi++) {
              const a = roofPoly[pi]!;
              const c = roofPoly[(pi + 1) % roofPoly.length]!;
              const segL = Math.hypot(c.x - a.x, c.y - a.y);
              if (segL < 0.3) continue;
              const ang = Math.atan2(c.y - a.y, c.x - a.x);
              const mx = (a.x + c.x) / 2;
              const mz = (a.y + c.y) / 2;
              const wallSeg = new THREE.Mesh(new THREE.BoxGeometry(segL + 0.22, 0.9, 0.22), parapetMat);
              wallSeg.position.set(mx, topElev + 0.45, mz);
              wallSeg.rotation.y = -ang;
              wallSeg.castShadow = !isXray;
              wallSeg.receiveShadow = !isXray;
              const coping = new THREE.Mesh(new THREE.BoxGeometry(segL + 0.28, 0.06, 0.28), copingMat);
              coping.position.set(mx, topElev + 0.93, mz);
              coping.rotation.y = -ang;
              parapetGrp.add(wallSeg, coping);
            }
            slabsGroup.add(parapetGrp);
          }
        }
      });

      // 挑空洞口周边护栏与收边
      if (layers.slabs) {
        slabVoids.forEach((sv, svIdx) => {
          slabVoidsGroup.add(
            buildSlabVoidRailing(sv, svIdx, levels, clipPlanes, renderMode, selection, rt.pickables),
          );
        });
      }
    }

    // 01_Walls_墙体 & 02_Openings_门窗
    if (layers.walls || layers.openings) {
      model.walls.forEach((wall, wIdx) => {
        const lv = levels.find((l) => l.floor === wall.floor) ?? levels[0]!;
        const wallOpenings = (model.openings ?? []).filter((op) => op.wallId === wall.id);
        const { wallGroup, doorGroups, windowGroups } = buildWallWithOpenings(
          wall,
          wIdx,
          wallOpenings,
          lv.elev,
          clipPlanes,
          renderMode,
          selection,
          rt.pickables,
          { includeWall: layers.walls, includeOpenings: layers.openings },
        );
        if (layers.walls && wallGroup.children.length > 0) {
          const kindGroup = getOrCreateSubgroup(wallsGroup, WALL_GROUP_NAME[wall.kind]);
          kindGroup.add(wallGroup);
        }
        if (layers.openings) {
          doorGroups.forEach((dg) => doorsGroup.add(dg));
          windowGroups.forEach((wg) => windowsGroup.add(wg));
        }
      });
    }

    // 03_Columns_结构柱（柱顶精确止于 180mm 楼板/屋面板底面，杜绝穿模与 Z-fighting）
    if (layers.columns) {
      model.columns.forEach((col, cIdx) => {
        const startLv = levels.find((l) => l.floor === col.startFloor) ?? levels[0]!;
        const endLv = levels.find((l) => l.floor === col.endFloor) ?? levels[levels.length - 1]!;
        const totalH = Math.max(0.5, endLv.elev + endLv.floorHeight - startLv.elev - 0.18);
        const shapeGroup = getOrCreateSubgroup(columnsGroup, COLUMN_GROUP_NAME[col.shape]);
        shapeGroup.add(
          buildColumnMesh(col, cIdx, startLv.elev, totalH, clipPlanes, renderMode, selection, rt.pickables),
        );
      });
    }

    // 04_Stairs_楼梯间
    if (layers.stairs) {
      model.stairs.forEach((stair, stIdx) => {
        stairsGroup.add(
          buildStairGroup(stair, stIdx, levels, clipPlanes, renderMode, selection, rt.pickables),
        );
      });
    }

    // 05_Beams_结构梁
    if (layers.beams) {
      (model.beams ?? []).forEach((beam, bIdx) => {
        const lv = levels.find((l) => l.floor === beam.floor) ?? levels[0]!;
        beamsGroup.add(
          buildBeamMesh(beam, bIdx, lv, clipPlanes, renderMode, selection, rt.pickables),
        );
      });
    }
  }, [latestMassing, model, levels, currentFloor, currentLevel, cutZ, clipMode, renderMode, sunPreset, layers, selection, bounds, buildingHeight]);

  return (
    <div className={`relative flex ${heightClassName} min-w-0 flex-col bg-surface-2`}>
      {/* 顶部 34px 固定头栏（剖切三态 + 图层收纳弹出） */}
      <div className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-line bg-surface/95 px-3 text-[11px]">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-semibold text-ink">3D 实时同步</span>
          <span className="num shrink-0 text-muted">+{cutZ.toFixed(2)}m</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="flex rounded-md border border-line bg-surface-2 p-0.5 text-[10.5px]">
            {(
              [
                ['cut', '剖切'],
                ['floor', '仅本层'],
                ['full', '整栋'],
              ] as [ClipMode, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setClipMode(k)}
                className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                  clipMode === k ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {!unsupported ? (
            <div ref={layerMenuRef} className="relative">
              <button
                type="button"
                aria-expanded={layerMenuOpen}
                onClick={() => setLayerMenuOpen((v) => !v)}
                className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink"
              >
                图层 ▾
              </button>
              {layerMenuOpen ? (
                <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-44 rounded-xl border border-line bg-surface p-2 shadow-float">
                  <div className="mb-1.5 text-[10px] font-semibold text-faint">3D 模型图层</div>
                  <div className="grid grid-cols-2 gap-1">
                    {LAYER_3D_LABELS.map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={layers[key]}
                        onClick={() => toggleLayer(key)}
                        className={`rounded px-2 py-1 text-left text-[11px] font-medium transition-colors ${
                          layers[key]
                            ? 'bg-accent-soft text-ink'
                            : 'bg-surface-2 text-faint line-through hover:text-muted'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* 3D WebGL 画布区 */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div ref={hostRef} className="h-full w-full">
          {unsupported ? (
            <div className="flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center text-xs text-muted">
              <span className="font-semibold text-ink">3D 实时同步预览（当前环境无 WebGL）</span>
              <span>
                已同步 {model.walls.length} 段墙体 · {(model.openings ?? []).length} 处门窗 ·{' '}
                {model.columns.length} 根结构柱 · {(model.beams ?? []).length} 根结构梁 ·{' '}
                {(model.slabVoids ?? []).length} 处挑空 · {model.stairs.length} 座楼梯间（剖切标高 +
                {cutZ.toFixed(2)}m）
              </span>
            </div>
          ) : null}
        </div>

        {/* 底部单行居中 HUD（样式 | 日照 | 视角） */}
        {!unsupported ? (
          <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex justify-center">
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-lg border border-line bg-surface/92 px-2.5 py-1 text-[10.5px] shadow-card backdrop-blur">
              <div className="flex items-center gap-0.5">
                <span className="mr-1 text-[10px] text-faint">样式</span>
                {(
                  [
                    ['solid', '实体'],
                    ['clay', '白模'],
                    ['xray', '透视'],
                  ] as [RenderMode, string][]
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setRenderMode(k)}
                    className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                      renderMode === k ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="h-3.5 w-px bg-line" />
              <div className="flex items-center gap-0.5">
                <span className="mr-1 text-[10px] text-faint">日照</span>
                {(Object.keys(SUN_PRESETS) as SunPreset[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSunPreset(k)}
                    className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                      sunPreset === k
                        ? 'bg-accent-soft font-semibold text-ink'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {SUN_PRESETS[k].label}
                  </button>
                ))}
              </div>
              <span className="h-3.5 w-px bg-line" />
              <div className="flex items-center gap-0.5">
                {(
                  [
                    ['axo', '轴测'],
                    ['top', '顶视'],
                    ['eye', '平视'],
                  ] as [CameraPreset, string][]
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setPreset(k);
                      runtimeRef.current?.applyView(k);
                    }}
                    className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                      preset === k
                        ? 'bg-accent-soft font-semibold text-ink'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => runtimeRef.current?.applyView(preset)}
                  title="重新适配当前视图范围"
                  className="rounded px-1.5 py-0.5 font-medium text-muted hover:bg-surface-2 hover:text-ink"
                >
                  适配
                </button>
                {selection ? (
                  <button
                    type="button"
                    onClick={() => runtimeRef.current?.focusSelection()}
                    title="聚焦选中构件 (F / 双击)"
                    className="rounded bg-accent-soft px-1.5 py-0.5 font-medium text-ink hover:bg-accent hover:text-surface"
                  >
                    聚焦
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
