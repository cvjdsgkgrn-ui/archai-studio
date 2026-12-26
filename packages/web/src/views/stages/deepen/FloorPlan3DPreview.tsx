// 2D 平面构件 → 3D 实时同步预览视口（Three.js，按需懒加载）：
// 将第 7 阶段绘制的墙体（含门窗真开洞、门扇与玻璃）、6 种柱型（含斜柱/侧拉柱）、
// 跨层楼梯间与 GB/T 50104 水平剖切面实时同步渲染到三维空间中。
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  OPENING_KIND_META,
  WALL_KIND_META,
  computeCutElevation,
  computePlanBounds,
  wallLengthM,
  type FloorLevelInfo,
  type FloorPlanModel,
  type PlanColumn,
  type PlanOpening,
  type PlanWall,
} from '../../../lib/floor-plan-model.js';
import type { Massing } from '../../../lib/types.js';

export interface FloorPlan3DPreviewProps {
  latestMassing: Massing | null;
  model: FloorPlanModel;
  levels: FloorLevelInfo[];
  currentFloor: number;
}

type CameraPreset = 'axo' | 'top' | 'eye';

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

/** 构造带真实矩形门窗开洞的 3D 墙体 + 门扇 / 窗玻璃 */
function buildWallWithOpenings(
  wall: PlanWall,
  wallOpenings: PlanOpening[],
  baseElev: number,
  clipPlanes: THREE.Plane[],
): THREE.Group {
  const group = new THREE.Group();
  const len = wallLengthM(wall);
  if (len < 0.05) return group;

  const thickness = Math.max(0.08, wall.thicknessMm / 1000);
  const height = Math.max(0.25, wall.height);
  const angle = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1);

  group.position.set(wall.x1, baseElev, wall.y1);
  // 2D 画布 (x, y) 映射至 Three.js (x, z)，故绕 Y 轴旋转 -angle
  group.rotation.y = -angle;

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
  wallMesh.castShadow = !isGlassWall;
  wallMesh.receiveShadow = true;
  group.add(wallMesh);

  const edgeMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(isGlassWall ? '#0284c7' : '#0f172a'),
    transparent: true,
    opacity: 0.45,
    clippingPlanes: clipPlanes,
  });
  group.add(new THREE.LineSegments(new THREE.EdgesGeometry(extrudeGeo, 25), edgeMat));

  // 为每个洞口补上窗玻璃或开启门扇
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

  for (const { s, e, y0, y1, op } of validOpenings) {
    const w = e - s;
    const h = y1 - y0;
    const meta = OPENING_KIND_META[op.kind];
    if (meta.category === 'window') {
      const paneGeo = new THREE.BoxGeometry(w, h, 0.04);
      const pane = new THREE.Mesh(paneGeo, glassMat);
      pane.position.set((s + e) / 2, (y0 + y1) / 2, 0);
      group.add(pane);
    } else if (op.kind === 'sliding-door') {
      const leafW = w * 0.52;
      const leaf1 = new THREE.Mesh(new THREE.BoxGeometry(leafW, h, 0.045), glassMat);
      leaf1.position.set(s + leafW / 2, (y0 + y1) / 2, 0.03);
      const leaf2 = new THREE.Mesh(new THREE.BoxGeometry(leafW, h, 0.045), glassMat);
      leaf2.position.set(e - leafW / 2, (y0 + y1) / 2, -0.03);
      group.add(leaf1, leaf2);
    } else if (op.kind === 'double-door') {
      const leafW = w / 2;
      const pivotL = new THREE.Group();
      pivotL.position.set(s, y0, 0);
      pivotL.rotation.y = op.swingDir * (Math.PI / 4);
      const meshL = new THREE.Mesh(new THREE.BoxGeometry(leafW, h, 0.045), doorMat);
      meshL.position.set(leafW / 2, h / 2, 0);
      pivotL.add(meshL);

      const pivotR = new THREE.Group();
      pivotR.position.set(e, y0, 0);
      pivotR.rotation.y = -op.swingDir * (Math.PI / 4);
      const meshR = new THREE.Mesh(new THREE.BoxGeometry(leafW, h, 0.045), doorMat);
      meshR.position.set(-leafW / 2, h / 2, 0);
      pivotR.add(meshR);
      group.add(pivotL, pivotR);
    } else {
      // 单开门：铰链在 s 端，45° 微开
      const pivot = new THREE.Group();
      pivot.position.set(s, y0, 0);
      pivot.rotation.y = op.swingDir * (Math.PI / 4);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.045), doorMat);
      leaf.position.set(w / 2, h / 2, 0);
      pivot.add(leaf);
      group.add(pivot);
    }
  }

  return group;
}

/** 构造 6 种建筑柱型（含真实倾斜的斜柱与带侧拉杆的侧拉柱） */
function buildColumnMesh(
  col: PlanColumn,
  baseElev: number,
  totalHeight: number,
  clipPlanes: THREE.Plane[],
): THREE.Group {
  const group = new THREE.Group();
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
    group.add(new THREE.Mesh(geo, colMat));
  } else {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), colMat);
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
    dynamicGroup: THREE.Group;
    applyView: (p: CameraPreset) => void;
  } | null>(null);

  const bounds = useMemo(() => computePlanBounds(latestMassing, model), [latestMassing, model]);
  const currentLevel = levels.find((l) => l.floor === currentFloor) ?? levels[0]!;
  const cutZ = computeCutElevation(currentLevel, model.cutOffsetM);

  // 1) 初始化 Three.js 视口
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
      if (!gl) throw new Error('WebGL unavailable');
      renderer = new THREE.WebGLRenderer({ antialias: true });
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

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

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

    runtimeRef.current = { scene, camera, renderer, controls, dynamicGroup, applyView };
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
      disposeGroup(dynamicGroup);
      renderer.dispose();
      renderer.domElement.remove();
      runtimeRef.current = null;
    };
    // 仅在首次挂载初始化 WebGL 上下文
  }, []);

  // 2) 实时同步 2D 平面构件 → 3D 几何体（不重置相机视角）
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    disposeGroup(rt.dynamicGroup);

    // 当开启「三维同步剖切」时，在 GB/T 50104 剖切标高 cutZ 处水平剖开模型
    const clipPlanes = clipEnabled
      ? [new THREE.Plane(new THREE.Vector3(0, -1, 0), cutZ)]
      : [];

    // 地面网格参考板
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
    rt.dynamicGroup.add(ground);

    // 上游体块半透明楼板参考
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
    for (const b of latestMassing?.blocks ?? []) {
      let y = Number(b.baseElev) || 0;
      for (let i = 0; i < b.layers; i++) {
        const slabGeo = new THREE.BoxGeometry(b.mW, 0.16, b.mD);
        const slab = new THREE.Mesh(slabGeo, slabMat);
        slab.position.set(b.ox + b.mW / 2, y - 0.08, b.oy + b.mD / 2);
        slab.add(new THREE.LineSegments(new THREE.EdgesGeometry(slabGeo), slabEdgeMat));
        rt.dynamicGroup.add(slab);
        y += Number(b.heights?.[i]) || Number(b.floorH) || 4.0;
      }
    }

    // 渲染所有参数化墙体 + 真实门窗开洞
    for (const wall of model.walls) {
      const lv = levels.find((l) => l.floor === wall.floor) ?? levels[0]!;
      const wallOpenings = (model.openings ?? []).filter((op) => op.wallId === wall.id);
      rt.dynamicGroup.add(buildWallWithOpenings(wall, wallOpenings, lv.elev, clipPlanes));
    }

    // 渲染所有柱子（含方/圆/L/T/斜柱/侧拉柱）
    for (const col of model.columns) {
      const startLv = levels.find((l) => l.floor === col.startFloor) ?? levels[0]!;
      const endLv = levels.find((l) => l.floor === col.endFloor) ?? levels[levels.length - 1]!;
      const totalH = Math.max(0.5, endLv.elev + endLv.floorHeight - startLv.elev);
      rt.dynamicGroup.add(buildColumnMesh(col, startLv.elev, totalH, clipPlanes));
    }

    // 渲染所有跨层楼梯间（逐层踏步体块）
    const stairMat = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      roughness: 0.85,
      clippingPlanes: clipPlanes,
    });
    for (const stair of model.stairs) {
      const stairGroup = new THREE.Group();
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
          step2.position.set(
            stair.width * 0.25,
            lv.elev + (stepH * (steps + s + 1)) / 2,
            stair.depth / 2 - 1.1 - runD * (s + 0.5),
          );
          stairGroup.add(step2);
        }
        // 中间休息平台
        const landing = new THREE.Mesh(
          new THREE.BoxGeometry(stair.width, 0.18, 1.1),
          stairMat,
        );
        landing.position.set(0, lv.elev + lv.floorHeight / 2, stair.depth / 2 - 0.55);
        stairGroup.add(landing);
      }
      rt.dynamicGroup.add(stairGroup);
    }

    // GB/T 50104 水平剖切面半透明指示框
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
    rt.dynamicGroup.add(cutPlaneMesh);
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
