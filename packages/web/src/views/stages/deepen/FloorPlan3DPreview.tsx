// 2D 平面构件 → 3D 实时同步预览视口（Three.js，按需懒加载）：
// 将第 7 阶段绘制的墙体（含门窗真开洞、门扇与玻璃）、6 种柱型（含斜柱/侧拉柱）、
// 跨层楼梯间与 GB/T 50104 水平剖切面实时同步渲染到三维空间中，
// 并按建筑专业规范分层组织 exportRoot（00_Slabs / 01_Walls / 02_Openings / 03_Columns / 04_Stairs）
// 支持一键导出分组 .GLB / .OBJ 与 3D 高清 PNG 渲染图。
import { type MutableRefObject, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  downloadTextFile,
  serializeGroupedObj,
  triggerBlobDownload,
} from '../../../lib/floor-plan-export.js';
import {
  OPENING_KIND_META,
  WALL_KIND_META,
  computeCutElevation,
  computePlanBounds,
  wallLengthM,
  type ColumnShape,
  type FloorLevelInfo,
  type FloorPlanModel,
  type PlanColumn,
  type PlanOpening,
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
  viewerRef?: MutableRefObject<FloorPlan3DHandle | null>;
}

type CameraPreset = 'axo' | 'top' | 'eye';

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

/**
 * 构造带真实矩形门窗开洞的 3D 墙体，并将门扇与窗玻璃拆分为独立命名组，
 * 以便导入 Rhino / Blender / SketchUp 后分别显隐与二次修改。
 */
function buildWallWithOpenings(
  wall: PlanWall,
  wallIndex: number,
  wallOpenings: PlanOpening[],
  baseElev: number,
  clipPlanes: THREE.Plane[],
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
  if (len < 0.05) return { wallGroup, doorGroups, windowGroups };

  const thickness = Math.max(0.08, wall.thicknessMm / 1000);
  const height = Math.max(0.25, wall.height);
  const angle = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1);

  wallGroup.position.set(wall.x1, baseElev, wall.y1);
  // 2D 画布 (x, y) 映射至 Three.js (x, z)，故绕 Y 轴旋转 -angle
  wallGroup.rotation.y = -angle;

  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(len, 0);
  shape.lineTo(len, height);
  shape.lineTo(0, height);
  shape.closePath();

  const validOpenings: { s: number; e: number; y0: number; y1: number; op: PlanOpening }[] = [];
  for (const op of wallOpenings) {
    const s = Math.max(0.05, op.offsetM - op.widthM / 2);
    const e = Math.min(len - 0.05, op.offsetM + op.widthM / 2);
    const y0 = Math.max(0, Math.min(height - 0.15, op.sillHeightM));
    const y1 = Math.max(y0 + 0.15, Math.min(height - 0.04, op.sillHeightM + op.heightM));
    if (e - s < 0.15) continue;
    const hole = new THREE.Path();
    hole.moveTo(s, y0);
    hole.lineTo(e, y0);
    hole.lineTo(e, y1);
    hole.lineTo(s, y1);
    hole.closePath();
    shape.holes.push(hole);
    validOpenings.push({ s, e, y0, y1, op });
  }

  const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
  });
  extrudeGeo.translate(0, 0, -thickness / 2);

  const isGlassWall = wall.kind === 'glass';
  const wallMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isGlassWall ? '#bae6fd' : WALL_KIND_META[wall.kind].color),
    roughness: isGlassWall ? 0.2 : 0.85,
    metalness: isGlassWall ? 0.1 : 0.02,
    transparent: isGlassWall,
    opacity: isGlassWall ? 0.42 : 1,
    clippingPlanes: clipPlanes,
    side: THREE.DoubleSide,
  });
  const wallMesh = new THREE.Mesh(extrudeGeo, wallMat);
  wallMesh.name = `${wallGroup.name}_Body`;
  wallMesh.castShadow = !isGlassWall;
  wallMesh.receiveShadow = true;
  wallGroup.add(wallMesh);

  const edgeMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(isGlassWall ? '#0284c7' : '#0f172a'),
    transparent: true,
    opacity: 0.45,
    clippingPlanes: clipPlanes,
  });
  wallGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(extrudeGeo, 25), edgeMat));

  // 为每个洞口生成独立的门扇或窗玻璃分组（保持与墙体相同的世界变换）
  const glassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#7dd3fc'),
    transparent: true,
    opacity: 0.45,
    roughness: 0.15,
    metalness: 0.1,
    clippingPlanes: clipPlanes,
    side: THREE.DoubleSide,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#b45309'),
    roughness: 0.65,
    clippingPlanes: clipPlanes,
  });

  validOpenings.forEach(({ s, e, y0, y1, op }, idx) => {
    const w = e - s;
    const h = y1 - y0;
    const meta = OPENING_KIND_META[op.kind];
    const opGroup = new THREE.Group();
    opGroup.position.set(wall.x1, baseElev, wall.y1);
    opGroup.rotation.y = -angle;

    if (meta.category === 'window') {
      opGroup.name = `Window_${wall.floor}F_${String(wallIndex + 1).padStart(2, '0')}_${idx + 1}`;
      const pane = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.04), glassMat);
      pane.name = `${opGroup.name}_Glass`;
      pane.position.set((s + e) / 2, (y0 + y1) / 2, 0);
      opGroup.add(pane);
      windowGroups.push(opGroup);
    } else if (op.kind === 'sliding-door') {
      opGroup.name = `Door_${wall.floor}F_${String(wallIndex + 1).padStart(2, '0')}_${idx + 1}`;
      const leafW = w * 0.52;
      const leaf1 = new THREE.Mesh(new THREE.BoxGeometry(leafW, h, 0.045), glassMat);
      leaf1.name = `${opGroup.name}_Leaf1`;
      leaf1.position.set(s + leafW / 2, (y0 + y1) / 2, 0.03);
      const leaf2 = new THREE.Mesh(new THREE.BoxGeometry(leafW, h, 0.045), glassMat);
      leaf2.name = `${opGroup.name}_Leaf2`;
      leaf2.position.set(e - leafW / 2, (y0 + y1) / 2, -0.03);
      opGroup.add(leaf1, leaf2);
      doorGroups.push(opGroup);
    } else if (op.kind === 'double-door') {
      opGroup.name = `Door_${wall.floor}F_${String(wallIndex + 1).padStart(2, '0')}_${idx + 1}`;
      const leafW = w / 2;
      const pivotL = new THREE.Group();
      pivotL.position.set(s, y0, 0);
      pivotL.rotation.y = op.swingDir * (Math.PI / 4);
      const meshL = new THREE.Mesh(new THREE.BoxGeometry(leafW, h, 0.045), doorMat);
      meshL.name = `${opGroup.name}_LeafL`;
      meshL.position.set(leafW / 2, h / 2, 0);
      pivotL.add(meshL);

      const pivotR = new THREE.Group();
      pivotR.position.set(e, y0, 0);
      pivotR.rotation.y = -op.swingDir * (Math.PI / 4);
      const meshR = new THREE.Mesh(new THREE.BoxGeometry(leafW, h, 0.045), doorMat);
      meshR.name = `${opGroup.name}_LeafR`;
      meshR.position.set(-leafW / 2, h / 2, 0);
      pivotR.add(meshR);
      opGroup.add(pivotL, pivotR);
      doorGroups.push(opGroup);
    } else {
      opGroup.name = `Door_${wall.floor}F_${String(wallIndex + 1).padStart(2, '0')}_${idx + 1}`;
      const pivot = new THREE.Group();
      pivot.position.set(s, y0, 0);
      pivot.rotation.y = op.swingDir * (Math.PI / 4);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.045), doorMat);
      leaf.name = `${opGroup.name}_Leaf`;
      leaf.position.set(w / 2, h / 2, 0);
      pivot.add(leaf);
      opGroup.add(pivot);
      doorGroups.push(opGroup);
    }
  });

  return { wallGroup, doorGroups, windowGroups };
}

/** 构造 6 种建筑柱型（含真实倾斜的斜柱与带侧拉杆的侧拉柱） */
function buildColumnMesh(
  col: PlanColumn,
  colIndex: number,
  baseElev: number,
  totalHeight: number,
  clipPlanes: THREE.Plane[],
): THREE.Group {
  const group = new THREE.Group();
  const refTag = col.axisRef ? col.axisRef.replace(/[^a-zA-Z0-9_-]/g, '') : String(colIndex + 1).padStart(2, '0');
  group.name = `Col_${refTag}_${col.shape}`;
  const w = Math.max(0.25, col.widthMm / 1000);
  const d = Math.max(0.25, col.depthMm / 1000);
  const h = Math.max(0.5, totalHeight);

  const colMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(
      col.shape === 'slanted' ? '#b45309' : col.shape === 'tie' ? '#0369a1' : '#334155',
    ),
    roughness: 0.75,
    metalness: 0.08,
    clippingPlanes: clipPlanes,
  });

  if (col.shape === 'slanted') {
    const dx = Number(col.slantDx ?? 0.9);
    const dz = Number(col.slantDy ?? 0.4);
    const start = new THREE.Vector3(col.x, baseElev, col.y);
    const end = new THREE.Vector3(col.x + dx, baseElev + h, col.y + dz);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, len, d), colMat);
    mesh.name = `${group.name}_Shaft`;
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    group.add(mesh);
    return group;
  }

  group.position.set(col.x, baseElev, col.y);
  group.rotation.y = -(col.rotDeg * Math.PI) / 180;

  if (col.shape === 'round') {
    const r = Math.max(w, d) / 2;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 20), colMat);
    mesh.name = `${group.name}_Shaft`;
    mesh.position.y = h / 2;
    group.add(mesh);
  } else if (col.shape === 'l-shape' || col.shape === 't-shape') {
    const shape = new THREE.Shape();
    const arm = Math.max(0.18, w * 0.4);
    if (col.shape === 'l-shape') {
      shape.moveTo(-w / 2, -d / 2);
      shape.lineTo(w / 2, -d / 2);
      shape.lineTo(w / 2, -d / 2 + arm);
      shape.lineTo(-w / 2 + arm, -d / 2 + arm);
      shape.lineTo(-w / 2 + arm, d / 2);
      shape.lineTo(-w / 2, d / 2);
      shape.closePath();
    } else {
      shape.moveTo(-w / 2, -d / 2);
      shape.lineTo(w / 2, -d / 2);
      shape.lineTo(w / 2, -d / 2 + arm);
      shape.lineTo(arm / 2, -d / 2 + arm);
      shape.lineTo(arm / 2, d / 2);
      shape.lineTo(-arm / 2, d / 2);
      shape.lineTo(-arm / 2, -d / 2 + arm);
      shape.lineTo(-w / 2, -d / 2 + arm);
      shape.closePath();
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, colMat);
    mesh.name = `${group.name}_Shaft`;
    group.add(mesh);
  } else {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), colMat);
    mesh.name = `${group.name}_Shaft`;
    mesh.position.y = h / 2;
    group.add(mesh);

    if (col.shape === 'tie') {
      const dx = Number(col.slantDx ?? 1.2);
      const dz = Number(col.slantDy ?? 0);
      const tieStart = new THREE.Vector3(0, h * 0.85, 0);
      const tieEnd = new THREE.Vector3(dx, h * 0.25, dz);
      const dir = new THREE.Vector3().subVectors(tieEnd, tieStart);
      const rodMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#0284c7'),
        metalness: 0.45,
        roughness: 0.35,
        clippingPlanes: clipPlanes,
      });
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, dir.length(), 10), rodMat);
      rod.name = `${group.name}_TieRod`;
      rod.position.copy(tieStart).add(tieEnd).multiplyScalar(0.5);
      rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      group.add(rod);
    }
  }

  return group;
}

export function FloorPlan3DPreview({
  latestMassing,
  model,
  levels,
  currentFloor,
  viewerRef,
}: FloorPlan3DPreviewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [clipEnabled, setClipEnabled] = useState(true);
  const [preset, setPreset] = useState<CameraPreset>('axo');

  const runtimeRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    exportRoot: THREE.Group;
    helperGroup: THREE.Group;
    applyView: (p: CameraPreset) => void;
  } | null>(null);

  const bounds = useMemo(() => computePlanBounds(latestMassing, model), [latestMassing, model]);
  const currentLevel = levels.find((l) => l.floor === currentFloor) ?? levels[0]!;
  const cutZ = computeCutElevation(currentLevel, model.cutOffsetM);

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
        const text = serializeGroupedObj(rt.exportRoot);
        downloadTextFile(text, filename, 'text/plain;charset=utf-8');
        return { bytes: new Blob([text]).size, filename };
      },
      capturePng: async (filename: string) => {
        const rt = runtimeRef.current;
        if (!rt) throw new Error('3D 视口尚未就绪');
        rt.renderer.render(rt.scene, rt.camera);
        const blob = await new Promise<Blob>((resolve, reject) => {
          rt.renderer.domElement.toBlob((b) => {
            if (b) resolve(b);
            else reject(new Error('3D 渲染图编码失败'));
          }, 'image/png');
        });
        triggerBlobDownload(blob, filename);
      },
    };
    return () => {
      viewerRef.current = null;
    };
  }, [viewerRef]);

  // 1) 初始化 Three.js 视口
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
    scene.background = new THREE.Color('#f4f6f9');
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 1500);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.localClippingEnabled = true;
    host.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    scene.add(new THREE.HemisphereLight(0xffffff, 0x94a3b8, 1.8));
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.7);
    dirLight.position.set(40, 70, 35);
    scene.add(dirLight);

    const exportRoot = new THREE.Group();
    exportRoot.name = 'FloorPlan_Model';
    scene.add(exportRoot);

    const helperGroup = new THREE.Group();
    helperGroup.name = 'Viewport_Helpers';
    scene.add(helperGroup);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;

    const applyView = (kind: CameraPreset) => {
      const cx = (bounds.minX + bounds.maxX) / 2;
      const cz = (bounds.minY + bounds.maxY) / 2;
      const span = Math.max(16, bounds.width, bounds.height);
      const target = new THREE.Vector3(cx, Math.max(1.5, currentLevel.elev + 1.5), cz);
      if (kind === 'top') {
        camera.position.set(cx, currentLevel.elev + span * 1.35, cz + 0.01);
      } else if (kind === 'eye') {
        camera.position.set(cx - span * 0.55, currentLevel.elev + 2.4, cz + span * 0.55);
      } else {
        camera.position.set(cx + span * 0.8, currentLevel.elev + span * 0.72, cz + span * 0.85);
      }
      controls.target.copy(target);
      controls.update();
    };

    runtimeRef.current = { scene, camera, renderer, controls, exportRoot, helperGroup, applyView };
    applyView('axo');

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
      renderer.setAnimationLoop(null);
      controls.dispose();
      disposeGroup(exportRoot);
      disposeGroup(helperGroup);
      renderer.dispose();
      renderer.domElement.remove();
      runtimeRef.current = null;
    };
    // 仅在首次挂载初始化 WebGL 上下文
  }, []);

  // 2) 实时同步 2D 平面构件 → 分组 3D 场景树（不重置相机视角）
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    disposeGroup(rt.exportRoot);
    disposeGroup(rt.helperGroup);

    const clipPlanes = clipEnabled
      ? [new THREE.Plane(new THREE.Vector3(0, -1, 0), cutZ)]
      : [];

    // ── 辅助参考（仅视口显示，不进入导出的 exportRoot）──
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cz = (bounds.minY + bounds.maxY) / 2;
    const padW = bounds.width + 10;
    const padD = bounds.height + 10;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(padW, padD),
      new THREE.MeshStandardMaterial({ color: '#eef2f6', roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, -0.02, cz);
    rt.helperGroup.add(ground);

    const cutPlaneGeo = new THREE.PlaneGeometry(bounds.width + 4, bounds.height + 4);
    const cutPlaneMesh = new THREE.Mesh(
      cutPlaneGeo,
      new THREE.MeshBasicMaterial({
        color: '#0284c7',
        transparent: true,
        opacity: clipEnabled ? 0.08 : 0.04,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    cutPlaneMesh.rotation.x = -Math.PI / 2;
    cutPlaneMesh.position.set(cx, cutZ, cz);
    cutPlaneMesh.add(
      new THREE.LineSegments(
        new THREE.EdgesGeometry(cutPlaneGeo),
        new THREE.LineBasicMaterial({ color: '#0284c7', transparent: true, opacity: 0.75 }),
      ),
    );
    rt.helperGroup.add(cutPlaneMesh);

    // ── 正式导出层级树：00_Slabs / 01_Walls / 02_Openings / 03_Columns / 04_Stairs ──
    const slabsGroup = getOrCreateSubgroup(rt.exportRoot, '00_Slabs_楼板');
    const wallsGroup = getOrCreateSubgroup(rt.exportRoot, '01_Walls_墙体');
    const openingsGroup = getOrCreateSubgroup(rt.exportRoot, '02_Openings_门窗');
    const doorsGroup = getOrCreateSubgroup(openingsGroup, 'Doors_门');
    const windowsGroup = getOrCreateSubgroup(openingsGroup, 'Windows_窗');
    const columnsGroup = getOrCreateSubgroup(rt.exportRoot, '03_Columns_结构柱');
    const stairsGroup = getOrCreateSubgroup(rt.exportRoot, '04_Stairs_楼梯间');

    // 00_Slabs_楼板
    const slabMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      transparent: true,
      opacity: 0.32,
      roughness: 0.9,
      clippingPlanes: clipPlanes,
    });
    const slabEdgeMat = new THREE.LineBasicMaterial({
      color: '#64748b',
      transparent: true,
      opacity: 0.38,
      clippingPlanes: clipPlanes,
    });
    (latestMassing?.blocks ?? []).forEach((b, bIdx) => {
      let y = Number(b.baseElev) || 0;
      for (let i = 0; i < b.layers; i++) {
        const slabGeo = new THREE.BoxGeometry(b.mW, 0.16, b.mD);
        const slab = new THREE.Mesh(slabGeo, slabMat);
        slab.name = `Slab_${i + 1}F_B${bIdx + 1}`;
        slab.position.set(b.ox + b.mW / 2, y - 0.08, b.oy + b.mD / 2);
        slab.add(new THREE.LineSegments(new THREE.EdgesGeometry(slabGeo), slabEdgeMat));
        slabsGroup.add(slab);
        y += Number(b.heights?.[i]) || Number(b.floorH) || 4.0;
      }
    });

    // 01_Walls_墙体 & 02_Openings_门窗
    model.walls.forEach((wall, wIdx) => {
      const lv = levels.find((l) => l.floor === wall.floor) ?? levels[0]!;
      const wallOpenings = (model.openings ?? []).filter((op) => op.wallId === wall.id);
      const { wallGroup, doorGroups, windowGroups } = buildWallWithOpenings(
        wall,
        wIdx,
        wallOpenings,
        lv.elev,
        clipPlanes,
      );
      const kindGroup = getOrCreateSubgroup(wallsGroup, WALL_GROUP_NAME[wall.kind]);
      kindGroup.add(wallGroup);
      doorGroups.forEach((dg) => doorsGroup.add(dg));
      windowGroups.forEach((wg) => windowsGroup.add(wg));
    });

    // 03_Columns_结构柱
    model.columns.forEach((col, cIdx) => {
      const startLv = levels.find((l) => l.floor === col.startFloor) ?? levels[0]!;
      const endLv = levels.find((l) => l.floor === col.endFloor) ?? levels[levels.length - 1]!;
      const totalH = Math.max(0.5, endLv.elev + endLv.floorHeight - startLv.elev);
      const shapeGroup = getOrCreateSubgroup(columnsGroup, COLUMN_GROUP_NAME[col.shape]);
      shapeGroup.add(buildColumnMesh(col, cIdx, startLv.elev, totalH, clipPlanes));
    });

    // 04_Stairs_楼梯间
    const stairMat = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      roughness: 0.85,
      clippingPlanes: clipPlanes,
    });
    model.stairs.forEach((stair, stIdx) => {
      const stairGroup = new THREE.Group();
      stairGroup.name = `Stair_${stIdx + 1}_${stair.startFloor}F-${stair.endFloor}F`;
      stairGroup.position.set(stair.x, 0, stair.y);
      stairGroup.rotation.y = -(stair.rotDeg * Math.PI) / 180;
      for (let f = stair.startFloor; f <= stair.endFloor; f++) {
        const lv = levels.find((l) => l.floor === f);
        if (!lv) continue;
        const steps = 8;
        const stepH = lv.floorHeight / (steps * 2);
        const flightW = stair.width * 0.46;
        const runD = (stair.depth - 2.2) / steps;
        for (let s = 0; s < steps; s++) {
          const step1 = new THREE.Mesh(
            new THREE.BoxGeometry(flightW, stepH * (s + 1), runD),
            stairMat,
          );
          step1.name = `Stair_${stIdx + 1}_${f}F_Flight1_${s + 1}`;
          step1.position.set(
            -stair.width * 0.25,
            lv.elev + (stepH * (s + 1)) / 2,
            -stair.depth / 2 + 1.1 + runD * (s + 0.5),
          );
          stairGroup.add(step1);

          const step2 = new THREE.Mesh(
            new THREE.BoxGeometry(flightW, stepH * (steps + s + 1), runD),
            stairMat,
          );
          step2.name = `Stair_${stIdx + 1}_${f}F_Flight2_${s + 1}`;
          step2.position.set(
            stair.width * 0.25,
            lv.elev + (stepH * (steps + s + 1)) / 2,
            stair.depth / 2 - 1.1 - runD * (s + 0.5),
          );
          stairGroup.add(step2);
        }
        const landing = new THREE.Mesh(
          new THREE.BoxGeometry(stair.width, 0.18, 1.1),
          stairMat,
        );
        landing.name = `Stair_${stIdx + 1}_${f}F_Landing`;
        landing.position.set(0, lv.elev + lv.floorHeight / 2, stair.depth / 2 - 0.55);
        stairGroup.add(landing);
      }
      stairsGroup.add(stairGroup);
    });
  }, [latestMassing, model, levels, currentFloor, cutZ, clipEnabled, bounds]);

  return (
    <div className="relative flex h-[440px] flex-col overflow-hidden rounded-xl border border-line bg-surface-2">
      <div ref={hostRef} className="h-full w-full">
        {unsupported ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center text-xs text-muted">
            <span className="font-semibold text-ink">3D 实时同步预览（当前环境无 WebGL）</span>
            <span>
              已同步 {model.walls.length} 段墙体 · {(model.openings ?? []).length} 处门窗 ·{' '}
              {model.columns.length} 根结构柱 · {model.stairs.length} 座楼梯间（剖切标高 +
              {cutZ.toFixed(2)}m）
            </span>
          </div>
        ) : null}
      </div>

      {/* 左上角 3D 剖切同步开关 */}
      <div className="absolute left-2 top-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-surface/92 px-2 py-1 text-[10.5px] shadow-card backdrop-blur">
        <span className="font-semibold text-ink">3D 实时同步</span>
        <span className="num text-muted">剖切 +{cutZ.toFixed(2)}m</span>
        <button
          type="button"
          onClick={() => setClipEnabled((v) => !v)}
          className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
            clipEnabled
              ? 'bg-accent text-surface'
              : 'bg-surface-2 text-muted hover:text-ink'
          }`}
        >
          {clipEnabled ? '已按剖切面剖开' : '整栋透视'}
        </button>
      </div>

      {/* 右上角视角切换 */}
      {!unsupported ? (
        <div className="absolute right-2 top-2 flex gap-1 rounded-lg border border-line bg-surface/90 p-0.5 text-[10.5px] shadow-card backdrop-blur">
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
              className={`rounded px-2 py-0.5 font-medium transition-colors ${
                preset === k ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
