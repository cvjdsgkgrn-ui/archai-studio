// Three.js 纯几何与材质构造函数（从 FloorPlan3DPreview.tsx 拆出，无 React 依赖）
import * as THREE from 'three';
import {
  BEAM_KIND_META,
  OPENING_KIND_META,
  WALL_KIND_META,
  getSlabVoidCornersWorld,
  sanitizeWallHoles,
  wallLengthM,
  type ColumnShape,
  type FloorLevelInfo,
  type FloorPlanSelection,
  type PlanBeam,
  type PlanColumn,
  type PlanOpening,
  type PlanSlabVoid,
  type PlanStair,
  type PlanWall,
  type WallKind,
} from '../../../lib/floor-plan-model.js';

export type RenderMode = 'solid' | 'clay' | 'xray';
export type SunPreset = 'morning' | 'noon' | 'afternoon';

export const SUN_PRESETS: Record<
  SunPreset,
  { label: string; color: number; intensity: number; dx: number; dy: number; dz: number }
> = {
  morning: { label: '上午', color: 0xfff7e6, intensity: 1.8, dx: 1.15, dy: 1.35, dz: 0.75 },
  noon: { label: '正午', color: 0xffffff, intensity: 2.0, dx: 0.25, dy: 2.1, dz: 0.55 },
  afternoon: { label: '下午', color: 0xffedd5, intensity: 1.75, dx: -1.15, dy: 1.25, dz: 0.85 },
};

export const WALL_GROUP_NAME: Record<WallKind, string> = {
  bearing: 'Bearing_承重墙',
  shear: 'Shear_剪力墙',
  partition: 'Partition_隔墙',
  glass: 'Glass_玻璃幕墙',
  'timber-glass': 'TimberGlass_玻璃木墙',
  dwarf: 'Dwarf_矮墙',
};

let cachedCurtainGlassTex: THREE.CanvasTexture | null | undefined;
function getCurtainGlassTexture(): THREE.CanvasTexture | null {
  if (cachedCurtainGlassTex !== undefined) return cachedCurtainGlassTex;
  if (typeof document === 'undefined') {
    cachedCurtainGlassTex = null;
    return null;
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) {
    cachedCurtainGlassTex = null;
    return null;
  }
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#c8e9ff');
  grad.addColorStop(0.42, '#8ed1f5');
  grad.addColorStop(0.75, '#72bce6');
  grad.addColorStop(1, '#589fc9');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // 斜向天空高光反射条纹
  const sheen = ctx.createLinearGradient(0, 0, 256, 256);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.32, 'rgba(255,255,255,0.28)');
  sheen.addColorStop(0.45, 'rgba(255,255,255,0.06)');
  sheen.addColorStop(0.68, 'rgba(255,255,255,0.2)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedCurtainGlassTex = tex;
  return tex;
}

let cachedTimberWallTex: THREE.CanvasTexture | null | undefined;
function getTimberWallTexture(): THREE.CanvasTexture | null {
  if (cachedTimberWallTex !== undefined) return cachedTimberWallTex;
  if (typeof document === 'undefined') {
    cachedTimberWallTex = null;
    return null;
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) {
    cachedTimberWallTex = null;
    return null;
  }
  ctx.fillStyle = '#b9834e';
  ctx.fillRect(0, 0, 256, 256);
  const shades = ['#a66f3d', '#c5925c', '#9b6535', '#cf9c66'];
  for (let i = 0; i < 42; i += 1) {
    const x = (i / 42) * 256;
    const w = 4 + ((i * 7) % 5);
    ctx.fillStyle = shades[i % shades.length]!;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(x, 0, w, 256);
  }
  ctx.globalAlpha = 0.14;
  ctx.strokeStyle = '#5c3818';
  for (let i = 0; i < 18; i += 1) {
    const y = (i / 18) * 256;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(85, y + 6 * Math.sin(i), 170, y - 5 * Math.cos(i), 256, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  cachedTimberWallTex = tex;
  return tex;
}

export const COLUMN_GROUP_NAME: Record<ColumnShape, string> = {
  square: 'Square_方柱',
  round: 'Round_圆柱',
  'l-shape': 'LShape_L形柱',
  't-shape': 'TShape_T形柱',
  slanted: 'Slanted_斜柱',
  tie: 'Tie_侧拉柱',
};

const SELECT_EMISSIVE = new THREE.Color('#1d4ed8');

export function disposeGroup(group: THREE.Group) {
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

export function getOrCreateSubgroup(parent: THREE.Group, name: string): THREE.Group {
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
export function buildWallWithOpenings(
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

    const isGlassWall = wall.kind === 'glass';
    const isTimberGlass = wall.kind === 'timber-glass';
    const isCurtain = isGlassWall || isTimberGlass;
    const paneDepth = isCurtain ? Math.max(0.032, thickness * 0.28) : thickness;
    const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
      depth: paneDepth,
      bevelEnabled: false,
    });
    extrudeGeo.translate(0, 0, -paneDepth / 2);

    const glassTex = isCurtain && !isClay ? getCurtainGlassTexture() : null;
    const timberTex = isTimberGlass && !isClay ? getTimberWallTexture() : null;
    const baseColor = isWallSelected
      ? '#93c5fd'
      : isCurtain
        ? (isClay ? '#dbeafe' : '#ffffff')
        : isClay
          ? '#f8fafc'
          : WALL_KIND_META[wall.kind].color;

    const wallMat = isCurtain
      ? new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(baseColor),
          ...(glassTex ? { map: glassTex } : {}),
          emissive: isWallSelected ? SELECT_EMISSIVE : new THREE.Color('#0c4a6e'),
          emissiveIntensity: isWallSelected ? 0.22 : isClay ? 0 : 0.04,
          roughness: isClay ? 0.55 : 0.06,
          metalness: isClay ? 0.04 : 0.14,
          clearcoat: isClay ? 0 : 1.0,
          clearcoatRoughness: 0.05,
          reflectivity: 0.92,
          transparent: true,
          opacity: isXray ? 0.22 : isTimberGlass ? 0.36 : 0.44,
          clippingPlanes: clipPlanes,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshStandardMaterial({
          color: new THREE.Color(baseColor),
          emissive: isWallSelected ? SELECT_EMISSIVE : new THREE.Color('#000000'),
          emissiveIntensity: isWallSelected ? 0.22 : 0,
          roughness: isClay ? 0.94 : 0.86,
          metalness: 0.02,
          transparent: isXray,
          opacity: isXray ? 0.35 : 1,
          clippingPlanes: clipPlanes,
          side: THREE.DoubleSide,
        });
    const wallMesh = new THREE.Mesh(extrudeGeo, wallMat);
    wallMesh.name = `${wallGroup.name}_Body`;
    wallMesh.castShadow = !isCurtain && !isXray;
    wallMesh.receiveShadow = !isXray;
    wallGroup.add(wallMesh);

    const edgeMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(isWallSelected ? '#1d4ed8' : isTimberGlass ? '#78350f' : isGlassWall ? '#0284c7' : '#334155'),
      transparent: true,
      opacity: isWallSelected ? 0.95 : isClay ? 0.65 : 0.45,
      clippingPlanes: clipPlanes,
    });
    wallGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(extrudeGeo, 25), edgeMat));

    // 高精细玻璃幕墙：深灰阳极铝立挺/压盖板 + 磨砂层间裙板 + 中腰横挺 + 不锈钢驳接点
    if (isGlassWall) {
      const mullionMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(isWallSelected ? '#1d4ed8' : isClay ? '#64748b' : '#1e293b'),
        roughness: 0.32,
        metalness: 0.58,
        clippingPlanes: clipPlanes,
      });
      const capMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(isWallSelected ? '#2563eb' : '#94a3b8'),
        roughness: 0.24,
        metalness: 0.78,
        clippingPlanes: clipPlanes,
      });
      const spandrelMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(isClay ? '#cbd5e1' : '#334155'),
        roughness: 0.4,
        metalness: 0.35,
        transparent: true,
        opacity: isXray ? 0.28 : 0.82,
        clippingPlanes: clipPlanes,
      });
      const md = thickness + 0.04;
      const bays = Math.max(2, Math.round(len / 1.35));
      for (let i = 0; i <= bays; i += 1) {
        const mx = (len / bays) * i;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.056, height, md), mullionMat);
        post.position.set(mx, height / 2, 0);
        post.castShadow = !isXray;
        wallGroup.add(post);

        const capF = new THREE.Mesh(new THREE.BoxGeometry(0.036, height, 0.018), capMat);
        capF.position.set(mx, height / 2, md / 2 + 0.008);
        const capB = new THREE.Mesh(new THREE.BoxGeometry(0.036, height, 0.018), capMat);
        capB.position.set(mx, height / 2, -md / 2 - 0.008);
        wallGroup.add(capF, capB);
      }
      // 底部踢脚裙板与顶部封口层间板
      if (height >= 1.6) {
        const botBand = new THREE.Mesh(new THREE.BoxGeometry(len, 0.26, paneDepth + 0.02), spandrelMat);
        botBand.position.set(len / 2, 0.13, 0);
        const topBand = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, paneDepth + 0.02), spandrelMat);
        topBand.position.set(len / 2, height - 0.11, 0);
        wallGroup.add(botBand, topBand);
      }
      const railYs = height > 2.4 ? [0.04, 1.05, height * 0.68, height - 0.04] : [0.04, height - 0.04];
      for (const ry of railYs) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.052, md), mullionMat);
        rail.position.set(len / 2, ry, 0);
        wallGroup.add(rail);
      }
    }

    // 高精细玻璃木墙：胶合木立柱竖向翼片（带木纹贴图）+ 木质压顶梁/踢脚 + 钢质锚固靴座
    if (isTimberGlass) {
      const timberMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(isWallSelected ? '#60a5fa' : isClay ? '#e5e7eb' : '#ffffff'),
        ...(timberTex ? { map: timberTex } : {}),
        roughness: 0.68,
        metalness: 0.02,
        clippingPlanes: clipPlanes,
      });
      const shoeMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#1f2937'),
        roughness: 0.35,
        metalness: 0.72,
        clippingPlanes: clipPlanes,
      });
      const finDepth = thickness + 0.1;
      const bays = Math.max(2, Math.round(len / 1.05));
      for (let i = 0; i <= bays; i += 1) {
        const mx = (len / bays) * i;
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.068, height, finDepth), timberMat);
        fin.position.set(mx, height / 2, 0);
        fin.castShadow = !isXray;
        fin.receiveShadow = !isXray;
        wallGroup.add(fin);

        const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.12, finDepth + 0.02), shoeMat);
        shoe.position.set(mx, 0.06, 0);
        wallGroup.add(shoe);
      }
      const botKick = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, thickness + 0.04), timberMat);
      botKick.position.set(len / 2, 0.09, 0);
      botKick.castShadow = !isXray;
      const topHeader = new THREE.Mesh(new THREE.BoxGeometry(len, 0.16, finDepth), timberMat);
      topHeader.position.set(len / 2, height - 0.08, 0);
      topHeader.castShadow = !isXray;
      wallGroup.add(botKick, topHeader);

      if (height > 2.2) {
        const transom = new THREE.Mesh(new THREE.BoxGeometry(len, 0.072, thickness + 0.05), timberMat);
        transom.position.set(len / 2, Math.min(height - 0.5, 2.2), 0);
        wallGroup.add(transom);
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
export function buildColumnMesh(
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
export function buildStairGroup(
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

    if (stair.kind === 'spiral' || stair.kind === 'curved') {
      const isCurved = stair.kind === 'curved';
      const radius = Math.max(0.65, Math.min(stair.width, stair.depth) / 2 - 0.08);
      const rIn = isCurved ? Math.max(0.45, radius * 0.44) : 0.16;
      const sweep = isCurved ? Math.PI : Math.PI * 2;
      const nSteps = isCurved
        ? Math.max(12, Math.min(20, Math.round(fh / 0.18)))
        : Math.max(14, Math.min(24, Math.round(fh / 0.18)));
      const stepRise = fh / nSteps;
      const treadTimberTex = !isClay ? getTimberWallTexture() : null;
      const treadMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(isSelected ? '#93c5fd' : isClay ? '#e7e5e4' : '#e6d5bc'),
        ...(treadTimberTex && !isSelected ? { map: treadTimberTex } : {}),
        roughness: 0.62,
        metalness: 0.04,
        transparent: isXray,
        opacity: isXray ? 0.5 : 1,
        clippingPlanes: clipPlanes,
      });
      const helicalGlassMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#bae6fd'),
        roughness: 0.08,
        metalness: 0.08,
        clearcoat: 0.85,
        transparent: true,
        opacity: isXray ? 0.14 : 0.28,
        side: THREE.DoubleSide,
        clippingPlanes: clipPlanes,
      });

      if (!isCurved) {
        const corePole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, fh + 0.08, 20), railMat);
        corePole.name = `Stair_${stIdx + 1}_${f}F_Core`;
        corePole.position.set(0, lv.elev + fh / 2, 0);
        corePole.castShadow = !isXray;
        stairGroup.add(corePole);

        const capRing = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.06, 20), railMat);
        capRing.position.set(0, lv.elev + fh + 0.02, 0);
        stairGroup.add(capRing);
      }

      const outerStringerPts: THREE.Vector3[] = [];
      const innerStringerPts: THREE.Vector3[] = [];
      const outerHandPts: THREE.Vector3[] = [];
      const innerHandPts: THREE.Vector3[] = [];

      for (let s = 0; s < nSteps; s += 1) {
        const a0 = (s / nSteps) * sweep;
        const a1 = ((s + 1.08) / nSteps) * sweep;
        const shape = new THREE.Shape();
        shape.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
        shape.lineTo(Math.cos(a0) * radius, Math.sin(a0) * radius);
        shape.lineTo(Math.cos(a1) * radius, Math.sin(a1) * radius);
        shape.lineTo(Math.cos(a1) * rIn, Math.sin(a1) * rIn);
        shape.closePath();
        const treadGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.072, bevelEnabled: false });
        treadGeo.rotateX(-Math.PI / 2);
        const tread = new THREE.Mesh(treadGeo, treadMat);
        tread.name = `Stair_${stIdx + 1}_${f}F_Step_${s + 1}`;
        tread.position.y = lv.elev + (s + 1) * stepRise - 0.072;
        tread.castShadow = !isXray;
        tread.receiveShadow = !isXray;
        tread.add(new THREE.LineSegments(new THREE.EdgesGeometry(treadGeo, 25), edgeMat));
        stairGroup.add(tread);

        const midA = (a0 + a1) / 2;
        const stepY = lv.elev + (s + 1) * stepRise;
        const ox = Math.cos(midA) * (radius - 0.04);
        const oz = -Math.sin(midA) * (radius - 0.04);
        outerStringerPts.push(new THREE.Vector3(ox, stepY - 0.11, oz));
        outerHandPts.push(new THREE.Vector3(ox, stepY + 0.96, oz));

        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.96, 6), railMat);
        post.position.set(ox, stepY + 0.48, oz);
        stairGroup.add(post);

        if (isCurved) {
          const ix = Math.cos(midA) * (rIn + 0.04);
          const iz = -Math.sin(midA) * (rIn + 0.04);
          innerStringerPts.push(new THREE.Vector3(ix, stepY - 0.11, iz));
          innerHandPts.push(new THREE.Vector3(ix, stepY + 0.96, iz));
          const inPost = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.96, 6), railMat);
          inPost.position.set(ix, stepY + 0.48, iz);
          stairGroup.add(inPost);
        }
      }

      // 连续螺旋钢曲梁 + 连续扶手（TubeGeometry 顺滑成一体）
      const addHelixTube = (pts: THREE.Vector3[], tubeR: number, mat: THREE.Material) => {
        if (pts.length < 3) return;
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(curve, Math.max(28, pts.length * 3), tubeR, 8, false);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = !isXray;
        stairGroup.add(mesh);
      };
      addHelixTube(outerStringerPts, isCurved ? 0.085 : 0.072, concreteMat);
      addHelixTube(outerHandPts, 0.032, railMat);
      if (isCurved) {
        addHelixTube(innerStringerPts, 0.085, concreteMat);
        addHelixTube(innerHandPts, 0.032, railMat);
      }

      // 外圈半透明螺旋玻璃护板
      const midRailPts = outerHandPts.map((p) => new THREE.Vector3(p.x, p.y - 0.46, p.z));
      addHelixTube(midRailPts, 0.018, helicalGlassMat);
      continue;
    }

    const landD = Math.min(1.25, Math.max(0.4, stair.depth * 0.2));
    const runLen = Math.max(0.7, stair.depth - landD * 2);
    const wellGap = Math.min(stair.width * 0.15, Math.max(0.1, stair.width * 0.08));
    const flightW = Math.max(0.45, (stair.width - wellGap) / 2);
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
export function buildBeamMesh(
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
export function buildSlabVoidRailing(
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

