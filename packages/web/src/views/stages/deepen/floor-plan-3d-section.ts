// 3D 剖切表现模块：下半部实心保留 + 上半部半透明轮廓 + 醒目剖切面/实心封口/高亮剖切线/标高铭牌
// - 从 exportRoot 深拷贝几何构建上层半透明“描图纸”壳体，不污染 GLB/OBJ 导出与 3D 射线拾取
// - 为所有墙段、6 种结构柱型（含 L/T 异形柱与斜柱插值截心）及被剖楼梯梯段生成加厚实体封口与亮橙剖切描边
import * as THREE from 'three';
import {
  evaluateWallCutStatus,
  splitWallByCutOpenings,
  type FloorLevelInfo,
  type FloorPlanModel,
  type FloorPlanSelection,
  type PlanColumn,
} from '../../../lib/floor-plan-model.js';
import type { Layer3DVisibility } from './floor-plan-layers.js';

interface SectionBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

const CUT_ACCENT = '#ea580c';
const CUT_OUTLINE = '#f97316';
const POCHE_SOLID = '#0f172a';
const POCHE_GLASS = '#0369a1';
const POCHE_TIMBER_GLASS = '#92400e';
const POCHE_SELECTED = '#1d4ed8';

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** 计算斜柱在指定剖切标高 cutZ 处的精确水平截面中心（与 createShearedColumnGeometry 严格对齐）。 */
export function computeSlantedColumnCutCenter(
  col: PlanColumn,
  startElev: number,
  totalHeight: number,
  cutZ: number,
): { x: number; y: number } {
  const dx = Number(col.slantDx ?? 0.9);
  const dy = Number(col.slantDy ?? 0.4);
  const t = totalHeight > 0.01 ? clamp01((cutZ - startElev) / totalHeight) : 0;
  return {
    x: col.x + dx * t,
    y: col.y + dy * t,
  };
}

function ghostRoleOpacity(pathName: string): { color: number; opacity: number } {
  const lower = pathName.toLowerCase();
  if (lower.includes('roof') || lower.includes('parapet')) {
    return { color: 0x94a3b8, opacity: 0.12 };
  }
  if (lower.includes('beam') || lower.includes('col_') || lower.includes('stair')) {
    return { color: 0x64748b, opacity: 0.22 };
  }
  if (lower.includes('door') || lower.includes('window') || lower.includes('glass')) {
    return { color: 0x93c5fd, opacity: 0.13 };
  }
  if (lower.includes('slab')) {
    return { color: 0xb8c7d9, opacity: 0.16 };
  }
  return { color: 0xcbd5e1, opacity: 0.16 };
}

/**
 * 深拷贝 exportRoot 的几何与变换，生成仅保留剖切面上方部分的半透明“上层轮廓”。
 * - 每个 BufferGeometry 都会 clone()，避免 disposeGroup(exportRoot) 与 disposeGroup(helperGroup) 双重释放。
 * - 清空 userData.pickTarget 并关闭投影，确保半透明上层不拦截点击拾取且不压暗下层实景。
 */
export function buildGhostUpperGroup(
  sourceRoot: THREE.Group,
  upperClipPlane: THREE.Plane,
  isClay: boolean,
): THREE.Group {
  const ghostRoot = new THREE.Group();
  ghostRoot.name = 'GhostUpper_半透明上层';
  sourceRoot.updateMatrixWorld(true);

  const lineMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(isClay ? '#64748b' : '#475569'),
    transparent: true,
    opacity: 0.3,
    clippingPlanes: [upperClipPlane],
  });

  const meshMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const getGhostMeshMat = (namePath: string) => {
    const role = ghostRoleOpacity(namePath);
    const tint = isClay ? 0xd6d3cd : role.color;
    const key = `${tint}:${role.opacity}`;
    let mat = meshMatCache.get(key);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(tint),
        transparent: true,
        opacity: role.opacity,
        roughness: 0.65,
        metalness: 0.04,
        depthWrite: false,
        side: THREE.FrontSide,
        clippingPlanes: [upperClipPlane],
      });
      meshMatCache.set(key, mat);
    }
    return mat;
  };

  const cloneNode = (src: THREE.Object3D, pathName: string): THREE.Object3D | null => {
    const fullName = pathName ? `${pathName}/${src.name}` : src.name;
    if (src instanceof THREE.Mesh) {
      const geo = src.geometry.clone();
      const mesh = new THREE.Mesh(geo, getGhostMeshMat(fullName));
      mesh.name = `Ghost_${src.name}`;
      mesh.position.copy(src.position);
      mesh.quaternion.copy(src.quaternion);
      mesh.scale.copy(src.scale);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = 2;
      mesh.userData = {};
      for (const ch of src.children) {
        const cloned = cloneNode(ch, fullName);
        if (cloned) mesh.add(cloned);
      }
      return mesh;
    }
    if (src instanceof THREE.LineSegments) {
      const geo = src.geometry.clone();
      const seg = new THREE.LineSegments(geo, lineMat);
      seg.name = `GhostEdge_${src.name}`;
      seg.position.copy(src.position);
      seg.quaternion.copy(src.quaternion);
      seg.scale.copy(src.scale);
      seg.renderOrder = 3;
      seg.userData = {};
      return seg;
    }
    if (src instanceof THREE.Group) {
      const grp = new THREE.Group();
      grp.name = `GhostGrp_${src.name}`;
      grp.position.copy(src.position);
      grp.quaternion.copy(src.quaternion);
      grp.scale.copy(src.scale);
      for (const ch of src.children) {
        const cloned = cloneNode(ch, fullName);
        if (cloned) grp.add(cloned);
      }
      return grp;
    }
    return null;
  };

  for (const child of sourceRoot.children) {
    const cloned = cloneNode(child, '');
    if (cloned) ghostRoot.add(cloned);
  }
  return ghostRoot;
}

function createCutElevationBadge(cutZ: number): THREE.Mesh | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = CUT_OUTLINE;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 38px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`剖切面 +${cutZ.toFixed(2)}m`, canvas.width / 2, canvas.height / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 0.8),
    new THREE.MeshBasicMaterial({
      map: tex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    }),
  );
  plate.name = 'CutPlane_Badge';
  plate.rotation.x = -Math.PI / 2;
  plate.renderOrder = 6;
  return plate;
}

function buildColumnCapGeometry(col: PlanColumn, w: number, d: number, capThick: number): THREE.BufferGeometry {
  if (col.shape === 'round') {
    const r = Math.max(w, d) / 2;
    return new THREE.CylinderGeometry(r, r, capThick, 24);
  }
  if (col.shape === 'l-shape' || col.shape === 't-shape') {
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
    const geo = new THREE.ExtrudeGeometry(shape, { depth: capThick, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, -capThick / 2, 0);
    return geo;
  }
  return new THREE.BoxGeometry(w, capThick, d);
}

/**
 * 构建高对比度剖切面参考框 + 四角定位标 + 标高铭牌 + GB/T 50104 实心剖切封口与亮橙描边。
 */
export function buildProminentSectionCutGroup(params: {
  bounds: SectionBounds;
  cutZ: number;
  currentFloor: number;
  model: FloorPlanModel;
  levels: FloorLevelInfo[];
  layers: Layer3DVisibility;
  selection: FloorPlanSelection;
}): THREE.Group {
  const { bounds, cutZ, currentFloor, model, levels, layers, selection } = params;
  const group = new THREE.Group();
  group.name = 'SectionCut_Visual';

  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minY + bounds.maxY) / 2;
  const frameW = bounds.width + 4.4;
  const frameD = bounds.height + 4.4;

  // 1) 剖切参考面（极淡暖橙底面 + 清晰外框）
  const planeGeo = new THREE.PlaneGeometry(frameW, frameD);
  const planeMesh = new THREE.Mesh(
    planeGeo,
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(CUT_ACCENT),
      transparent: true,
      opacity: 0.055,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  planeMesh.name = 'CutPlane_Tint';
  planeMesh.rotation.x = -Math.PI / 2;
  planeMesh.position.set(cx, cutZ, cz);
  planeMesh.renderOrder = 1;
  planeMesh.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(planeGeo),
      new THREE.LineBasicMaterial({ color: new THREE.Color(CUT_ACCENT), transparent: true, opacity: 0.85 }),
    ),
  );
  group.add(planeMesh);

  // 2) 四角加粗 L 形建筑剖切框角标
  const cornerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(CUT_OUTLINE), side: THREE.DoubleSide });
  const armLen = 0.95;
  const armThick = 0.09;
  const corners: [number, number, number, number][] = [
    [cx - frameW / 2, cz - frameD / 2, 1, 1],
    [cx + frameW / 2, cz - frameD / 2, -1, 1],
    [cx - frameW / 2, cz + frameD / 2, 1, -1],
    [cx + frameW / 2, cz + frameD / 2, -1, -1],
  ];
  for (const [kx, kz, sx, sz] of corners) {
    const barX = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.025, armThick), cornerMat);
    barX.position.set(kx + (sx * armLen) / 2, cutZ + 0.008, kz + (sz * armThick) / 2);
    const barZ = new THREE.Mesh(new THREE.BoxGeometry(armThick, 0.025, armLen), cornerMat);
    barZ.position.set(kx + (sx * armThick) / 2, cutZ + 0.008, kz + (sz * armLen) / 2);
    group.add(barX, barZ);
  }

  // 3) 左前角水平剖切标高铭牌（避开底部居中 HUD 工具栏）
  const badge = createCutElevationBadge(cutZ);
  if (badge) {
    badge.position.set(cx - frameW / 2 + 1.85, cutZ + 0.015, cz + frameD / 2 + 0.65);
    group.add(badge);
  }

  // 4) 实心剖切封口（0.036m 物理厚度消除 Z-fighting）+ 顶面亮橙剖切轮廓线
  const pocheGroup = new THREE.Group();
  pocheGroup.name = 'CutPoche_剖切封口';
  const capThick = 0.036;
  const pocheSolidMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(POCHE_SOLID) });
  const pocheGlassMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(POCHE_GLASS) });
  const pocheTimberGlassMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(POCHE_TIMBER_GLASS) });
  const pocheSelMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(POCHE_SELECTED) });
  const cutEdgeMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(CUT_OUTLINE),
    transparent: true,
    opacity: 0.96,
  });

  if (layers.walls) {
    const allOpenings = model.openings ?? [];
    for (const wall of model.walls) {
      if (evaluateWallCutStatus(wall, currentFloor, model.cutOffsetM, levels) !== 'cut') continue;
      const thick = Math.max(0.08, wall.thicknessMm / 1000);
      const angle = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1);
      const isSel = selection?.type === 'wall' && selection.id === wall.id;
      const mat = isSel
        ? pocheSelMat
        : wall.kind === 'timber-glass'
          ? pocheTimberGlassMat
          : wall.kind === 'glass'
            ? pocheGlassMat
            : pocheSolidMat;
      const segs = splitWallByCutOpenings(wall, allOpenings, currentFloor, model.cutOffsetM, levels);
      for (const seg of segs) {
        const segLen = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
        if (segLen < 0.05) continue;
        const geo = new THREE.BoxGeometry(segLen, capThick, thick);
        const cap = new THREE.Mesh(geo, mat);
        cap.position.set((seg.x1 + seg.x2) / 2, cutZ - capThick / 2 + 0.002, (seg.y1 + seg.y2) / 2);
        cap.rotation.y = -angle;
        cap.renderOrder = 4;

        const rim = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(segLen + 0.01, thick + 0.01)), cutEdgeMat);
        rim.rotation.order = 'YXZ';
        rim.rotation.x = -Math.PI / 2;
        rim.rotation.y = -angle;
        rim.position.set((seg.x1 + seg.x2) / 2, cutZ + 0.006, (seg.y1 + seg.y2) / 2);
        rim.renderOrder = 5;
        pocheGroup.add(cap, rim);
      }
    }
  }

  if (layers.columns) {
    for (const col of model.columns) {
      if (currentFloor < col.startFloor || currentFloor > col.endFloor) continue;
      const w = Math.max(0.25, col.widthMm / 1000);
      const d = Math.max(0.25, col.depthMm / 1000);
      const isSel = selection?.type === 'column' && selection.id === col.id;
      const startLv = levels.find((l) => l.floor === col.startFloor) ?? levels[0]!;
      const endLv = levels.find((l) => l.floor === col.endFloor) ?? levels[levels.length - 1]!;
      const totalH = Math.max(0.5, endLv.elev + endLv.floorHeight - startLv.elev - 0.18);
      const center =
        col.shape === 'slanted'
          ? computeSlantedColumnCutCenter(col, startLv.elev, totalH, cutZ)
          : { x: col.x, y: col.y };

      const capGeo = buildColumnCapGeometry(col, w, d, capThick);
      const cap = new THREE.Mesh(capGeo, isSel ? pocheSelMat : pocheSolidMat);
      cap.position.set(center.x, cutZ - capThick / 2 + 0.003, center.y);
      cap.rotation.y = -(col.rotDeg * Math.PI) / 180;
      cap.renderOrder = 4;

      const rim = new THREE.LineSegments(new THREE.EdgesGeometry(capGeo, 20), cutEdgeMat);
      rim.position.set(center.x, cutZ - capThick / 2 + 0.008, center.y);
      rim.rotation.y = -(col.rotDeg * Math.PI) / 180;
      rim.renderOrder = 5;
      pocheGroup.add(cap, rim);
    }
  }

  // 被剖楼梯间的剖切高亮框（旋转梯与弧形梯用圆形剖切环）
  if (layers.stairs) {
    for (const st of model.stairs) {
      if (currentFloor < st.startFloor || currentFloor >= st.endFloor) continue;
      const rimGeo =
        st.kind === 'spiral' || st.kind === 'curved'
          ? new THREE.EdgesGeometry(
              new THREE.CircleGeometry(Math.max(0.65, Math.min(st.width, st.depth) / 2), 32),
            )
          : new THREE.EdgesGeometry(new THREE.PlaneGeometry(st.width, st.depth));
      const rim = new THREE.LineSegments(rimGeo, cutEdgeMat);
      rim.rotation.order = 'YXZ';
      rim.rotation.x = -Math.PI / 2;
      rim.rotation.y = -(st.rotDeg * Math.PI) / 180;
      rim.position.set(st.x, cutZ + 0.007, st.y);
      rim.renderOrder = 5;
      pocheGroup.add(rim);
    }
  }

  group.add(pocheGroup);
  return group;
}
