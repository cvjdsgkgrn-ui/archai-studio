// 体块三维查看器：真场景 + 轨道相机，先做「能看、能选」，不做拖拽。
//
// 为什么单独一个组件：three.js 只在这个阶段加载，首屏不背 150 KB。
// 几何全部来自后端 blocks，这里只负责画，不重算高度与面积。
// 每层实际轮廓（逐层退台 insets + 平面偏移 ox/oy）只在 core 里算一处：
// 这里直接复用，才能和剖面 / 逐层 OBJ 是同一套几何，不在视图层重写一遍。
import { footprintOf } from '@archai/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { MassingBlock } from '../lib/types.js';

type ViewPreset = 'axo' | 'top' | 'south';

/** 数字键到视角的映射：1 轴测 / 2 顶视 / 3 南立面。 */
const KEY_TO_PRESET: Record<string, ViewPreset> = {
  '1': 'axo',
  '2': 'top',
  '3': 'south',
};

/**
 * 读主题 token，给 3D 场景用。
 *
 * three 不吃 CSS 变量，必须在建场景时把值取成字符串再喂给 Color；
 * 拿不到（SSR、样式还没挂、token 改过名）就退回 light 的观感值，不至于画成黑底。
 */
const cssVar = (name: string, fallback: string): string => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
};

function blockHeight(b: MassingBlock): number {
  const sum = (b.heights ?? []).slice(0, b.layers).reduce((s, h) => s + (Number(h) || 0), 0);
  return sum > 0 ? sum : Math.max(b.mH, b.layers * b.floorH);
}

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
function extrudePolygonFloor(polygon: readonly { x: number; y: number }[], fh: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  polygon.forEach((p, idx) => {
    if (idx === 0) shape.moveTo(p.x, -p.y);
    else shape.lineTo(p.x, -p.y);
  });
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: fh, bevelEnabled: false });
  // ExtrudeGeometry 沿 +Z 挤出，绕 X 旋 -90° 后 +Z 变为 +Y（向上），(x, -y) 映射到世界 (x, z)。
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/**
 * 每层一条水平轮廓线，体块才看得出楼层，而不是一块实心色。
 *
 * 轮廓按「该层实际轮廓」画：支持矩形与多边形体块，退台层内缩、悬挑层外扩，和剖面 / 逐层 OBJ 一致。
 */
function floorLines(b: MassingBlock, height: number): THREE.BufferGeometry {
  const positions: number[] = [];
  let y = -height / 2;
  const heights =
    b.heights?.length === b.layers ? b.heights : Array.from({ length: b.layers }, () => b.floorH);
  // mesh 锚点：场地坐标减去它，就是 mesh 的局部坐标。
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

export function MassingViewer({
  blocks,
  siteW,
  siteD,
  siteBoundary = undefined,
  siteHoles = undefined,
  fallbackSrc,
}: {
  blocks: MassingBlock[];
  siteW: number;
  siteD: number;
  /** 可选的场地边界折线（米制，y 向上 = 世界 Z 轴）。不给就只画矩形场地。 */
  siteBoundary?: { x: number; y: number }[];
  /** 可选的场地洞轮廓：每个洞一圈点（米制，y 向上 = 世界 Z 轴）。 */
  siteHoles?: { x: number; y: number }[][];
  fallbackSrc: string;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preset, setPreset] = useState<ViewPreset>('axo');
  const cameraRef = useRef<((kind: ViewPreset) => void) | null>(null);

  // 按钮、快捷键、重置共用同一条路径：先改高亮态，再驱动相机。
  const applyPreset = useCallback((kind: ViewPreset) => {
    setPreset(kind);
    cameraRef.current?.(kind);
  }, []);

  // 1/2/3 切视角。只挂一次 window 监听，卸载时摘掉。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // 组合键留给浏览器/系统，不抢。
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // 焦点在输入控件里时数字是文本，不是快捷键。
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const kind = KEY_TO_PRESET[e.key];
      if (!kind) return;
      applyPreset(kind);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applyPreset]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      // 先自己探测上下文：无 GPU 的远程桌面里直接让 three 创建会往控制台打两条错误。
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
      if (!gl) throw new Error('WebGL unavailable');
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setUnsupported(true);
      return;
    }

    const maxH = Math.max(6, ...blocks.map(blockHeight));
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(cssVar('--color-canvas', '#f0ece1'));

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 2000);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa6b8, 1.9));
    const sun = new THREE.DirectionalLight(0xffffff, 2.0);
    sun.position.set(siteW * 0.6, maxH * 3 + 20, siteD * 0.5);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6);
    fill.position.set(-siteW, maxH * 1.5, -siteD);
    scene.add(fill);

    const groundMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(cssVar('--color-surface-2', '#f5f2e9')),
      roughness: 1,
      metalness: 0,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(siteW, siteD), groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(siteW / 2, 0, siteD / 2);
    scene.add(ground);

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

    const setbackMaterials: THREE.LineDashedMaterial[] = [];
    // 可选的场地边界：真正的地块轮廓往往不是矩形，用虚线叠在矩形场地上区分两者。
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
        color: new THREE.Color(cssVar('--mass-setback', '#8a6a2f')),
        dashSize: 0.8,
        gapSize: 0.5,
        linewidth: 1,
      });
      setbackMaterials.push(setbackMat);
      const lineLoop = new THREE.LineLoop(bGeo, setbackMat);
      // 虚线必须算过一次累计距离（写进 geometry 的 lineDistance 属性），否则整条渲染成实线。
      // 注意 computeLineDistances 在 Line/LineLoop 上，不在 BufferGeometry 上。
      lineLoop.computeLineDistances();
      scene.add(lineLoop);
    }
    // 可选的场地洞轮廓：挖空/不可建区域，用同款虚线叠在边界之上，抬到 0.045 避开 Z-fighting。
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
          color: new THREE.Color(cssVar('--mass-setback', '#8a6a2f')),
          dashSize: 0.5,
          gapSize: 0.35,
          linewidth: 1,
        });
        setbackMaterials.push(holeMat);
        const holeLoop = new THREE.LineLoop(hGeo, holeMat);
        holeLoop.computeLineDistances();
        scene.add(holeLoop);
      }
    }

    const blockGroup = new THREE.Group();
    scene.add(blockGroup);
    const meshes: THREE.Mesh[] = [];
    const byId = new Map<string, THREE.Object3D>();
    const volumeMaterials: THREE.MeshStandardMaterial[] = [];
    const supportMaterials: THREE.MeshStandardMaterial[] = [];
    const edgeMaterials: THREE.LineBasicMaterial[] = [];
    const floorMaterials: THREE.LineBasicMaterial[] = [];

    for (const b of blocks) {
      const h = blockHeight(b);
      // 每块一个容器（本身不位移），装着逐层的实体小盒 + 整块的楼层线。
      const group = new THREE.Group();
      const volumeMaterial = new THREE.MeshStandardMaterial({
        color: new THREE.Color(
          b.kind === 'support' ? cssVar('--mass-support', '#c4b2df') : cssVar('--mass-volume', '#a3b9dc'),
        ),
        roughness: 0.86,
        metalness: 0,
      });
      if (b.kind === 'support') supportMaterials.push(volumeMaterial);
      else volumeMaterials.push(volumeMaterial);

      const edgeMaterial = new THREE.LineBasicMaterial({
        color: new THREE.Color(cssVar('--mass-edge', '#5f7899')),
        transparent: true,
        opacity: 0.55,
      });
      edgeMaterials.push(edgeMaterial);

      // 逐层退台：矩形体块用 BoxGeometry，多边形体块用 ExtrudeGeometry 沿真实轮廓挤出。
      let layerBase = b.baseElev;
      for (let i = 0; i < b.layers; i += 1) {
        const fp = footprintOf(b, i);
        const fh = b.heights?.[i] ?? b.floorH;
        const hasPoly = Boolean(fp.polygon && fp.polygon.length >= 3);
        const geo: THREE.BufferGeometry = hasPoly
          ? extrudePolygonFloor(fp.polygon!, fh)
          : new THREE.BoxGeometry(fp.w, fh, fp.d);
        const mesh = new THREE.Mesh(geo, volumeMaterial);
        if (hasPoly) {
          mesh.position.set(0, layerBase, 0);
        } else {
          mesh.position.set(fp.ox + fp.w / 2, layerBase + fh / 2, fp.oy + fp.d / 2);
        }
        // 每层都带 blockId：射线打到这块的任意一层都算选中它，拾取口径不变。
        mesh.userData.blockId = b.id;
        mesh.userData.baseY = b.baseElev;
        // 棱线也跟着该层轮廓走（不再有整块一圈外框），退台的台阶边才画得出来。
        mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMaterial));
        group.add(mesh);
        meshes.push(mesh);
        layerBase += fh;
      }

      // 楼层线仍是整块一条几何（局部坐标以块锚点为原点），挂到同一个锚点上继续用。
      const floorMaterial = new THREE.LineBasicMaterial({
        color: new THREE.Color(cssVar('--mass-edge', '#8196b3')),
        transparent: true,
        opacity: 0.4,
      });
      floorMaterials.push(floorMaterial);
      const floors = new THREE.LineSegments(floorLines(b, h), floorMaterial);
      floors.position.set(b.ox + b.mW / 2, b.baseElev + h / 2, b.oy + b.mD / 2);
      group.add(floors);

      blockGroup.add(group);
      byId.set(b.id, group);
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 4;
    controls.maxDistance = Math.max(siteW, siteD) * 6;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.target.set(siteW / 2, maxH / 2, siteD / 2);

    const setView = (kind: ViewPreset) => {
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
    cameraRef.current = setView;
    setView('axo');

    // 选中轮廓：每次换选中重建一组，几何很小，不需要缓存。
    // 逐层各包一圈略大于该层 footprint 的线框，选中框才是台阶形，和退台实体对得上。
    let selection: THREE.Group | null = null;
    const outlineMaterial = new THREE.LineBasicMaterial({
      color: new THREE.Color(cssVar('--mass-select', '#2563eb')),
      transparent: true,
      opacity: 0.95,
    });
    const clearSelection = () => {
      if (!selection) return;
      blockGroup.remove(selection);
      selection.traverse((obj) => {
        const line = obj as THREE.LineSegments;
        line.geometry?.dispose();
      });
      selection = null;
    };
    const applySelection = (id: string | null) => {
      clearSelection();
      if (!id) return;
      const b = blocks.find((x) => x.id === id);
      if (!b) return;
      const box = new THREE.Group();
      let layerBase = b.baseElev;
      for (let i = 0; i < b.layers; i += 1) {
        const fp = footprintOf(b, i);
        const fh = b.heights?.[i] ?? b.floorH;
        if (fp.polygon && fp.polygon.length >= 3) {
          const src = extrudePolygonFloor(fp.polygon, fh + 0.03);
          const geo = new THREE.EdgesGeometry(src);
          src.dispose();
          const wrap = new THREE.LineSegments(geo, outlineMaterial);
          wrap.position.set(0, layerBase - 0.015, 0);
          box.add(wrap);
        } else {
          const src = new THREE.BoxGeometry(fp.w + 0.03, fh + 0.03, fp.d + 0.03);
          const geo = new THREE.EdgesGeometry(src);
          src.dispose();
          const wrap = new THREE.LineSegments(geo, outlineMaterial);
          wrap.position.set(fp.ox + fp.w / 2, layerBase + fh / 2, fp.oy + fp.d / 2);
          box.add(wrap);
        }
        layerBase += fh;
      }
      blockGroup.add(box);
      selection = box;
    };

    const ray = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    const handleDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const handleUp = (e: PointerEvent) => {
      if (Math.abs(e.clientX - downX) > 5 || Math.abs(e.clientY - downY) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      ray.setFromCamera(pointer, camera);
      const hit = ray.intersectObjects(meshes, false)[0];
      const id = (hit?.object.userData.blockId as string | undefined) ?? null;
      applySelection(id);
      setSelectedId(id);
    };
    renderer.domElement.addEventListener('pointerdown', handleDown);
    renderer.domElement.addEventListener('pointerup', handleUp);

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
    const syncTheme = () => {
      scene.background = new THREE.Color(cssVar('--color-canvas', '#f0ece1'));
      groundMaterial.color.set(cssVar('--color-surface-2', '#f5f2e9'));
      gridMaterial.color.set(cssVar('--color-grid', '#d5dce7'));
      boundaryMaterial.color.set(cssVar('--color-danger', '#e11d48'));
      outlineMaterial.color.set(cssVar('--mass-select', '#2563eb'));
      const setbackHex = cssVar('--mass-setback', '#8a6a2f');
      setbackMaterials.forEach((m) => m.color.set(setbackHex));
      const volHex = cssVar('--mass-volume', '#a3b9dc');
      volumeMaterials.forEach((m) => m.color.set(volHex));
      const supHex = cssVar('--mass-support', '#c4b2df');
      supportMaterials.forEach((m) => m.color.set(supHex));
      const edgeHex = cssVar('--mass-edge', '#5f7899');
      edgeMaterials.forEach((m) => m.color.set(edgeHex));
      floorMaterials.forEach((m) => m.color.set(edgeHex));
    };
    const themeObserver = new MutationObserver(() => syncTheme());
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
      renderer.domElement.removeEventListener('pointerup', handleUp);
      controls.dispose();
      // 场地边界虚线也在这个 scene 里，geometry / LineDashedMaterial 一并回收。
      scene.traverse((obj) => {
        const anyObj = obj as THREE.Mesh;
        anyObj.geometry?.dispose?.();
        const mat = anyObj.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose?.();
      });
      renderer.dispose();
      renderer.domElement.remove();
      cameraRef.current = null;
    };
  }, [blocks, siteW, siteD, siteBoundary, siteHoles]);

  // 选中态在 React 侧也保留一份，用来渲染 HUD；场景轮廓通过事件直接重建。
  const selected = blocks.find((b) => b.id === selectedId) ?? null;

  return (
    <div className="relative">
      <div
        ref={hostRef}
        className="h-[440px] w-full overflow-hidden rounded-lg border border-line bg-surface-2"
      >
        {unsupported ? (
          <img
            src={fallbackSrc}
            alt="体块轴测图"
            className="h-full w-full object-contain bg-white"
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

          {selected ? (
            <div className="pointer-events-none absolute bottom-2 left-2 rounded-lg border border-line bg-surface/92 px-2.5 py-1.5 shadow-card backdrop-blur">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
                <span>{selected.label}</span>
                {selected.polygon && selected.polygon.length >= 3 ? (
                  <span className="rounded bg-surface-2 px-1 py-0.5 text-[9.5px] font-medium text-muted">
                    多边形 · {selected.polygon.length} 顶点
                  </span>
                ) : null}
              </div>
              <div className="num mt-0.5 text-[10.5px] text-muted">
                占地 {Math.round(footprintOf(selected, 0).area)} ㎡（框 {selected.mW}×{selected.mD} m）·{' '}
                {selected.layers} 层 · 总高 {blockHeight(selected).toFixed(1)} m · 体积{' '}
                {blockVolume(selected).toLocaleString('en-US', {
                  maximumFractionDigits: 0,
                })}{' '}
                m³
              </div>
              <div className="num mt-0.5 text-[10.5px] text-faint">
                基点 ({selected.ox}, {selected.oy}) m · 顶{' '}
                {selected.baseElev + blockHeight(selected)} m
              </div>
            </div>
          ) : (
            <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-surface/85 px-2 py-1 text-[10.5px] text-faint backdrop-blur">
              点体块查看；拖动旋转，滚轮缩放
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
