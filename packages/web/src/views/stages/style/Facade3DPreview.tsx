// 阶段 08 · 3D 立面与第五立面实时交互预览视口（Three.js，按需懒加载）
// - 实时联动外墙/屋面主材、遮阳形式、窗墙比、模数、女儿墙、露台构架及 2D 视角
// - 质感 / 白模 / 线框三态；上午 / 正午 / 黄昏三档日照；轴测 / 正对立面 / 人视 / 鸟瞰视角
// - 在 A-A / B-B 剖面视角下自动启用竖向 3D 剖切（可一键开关）
import { type MutableRefObject, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { ElevationView, FacadeMaterialSpec } from '../../../lib/facade-elevation.js';
import type { FloorPlanModel } from '../../../lib/floor-plan-model.js';
import { triggerBlobDownload } from '../../../lib/floor-plan-export.js';
import type { Massing } from '../../../lib/types.js';
import {
  FACADE_3D_SUN_PRESETS,
  buildFacade3DScene,
  disposeFacade3DGroup,
  type Facade3DBounds,
  type Facade3DRenderStyle,
  type Facade3DSunPreset,
} from './facade-3d-builders.js';

export interface Facade3DHandle {
  capturePng: (filename: string) => Promise<void>;
}

export interface Facade3DPreviewProps {
  latestMassing: Massing | null;
  floorPlan: FloorPlanModel | null;
  spec: FacadeMaterialSpec;
  activeView: ElevationView;
  showShadows: boolean;
  showEntourage: boolean;
  showSuggestedOpenings: boolean;
  heightClassName?: string;
  viewerRef?: MutableRefObject<Facade3DHandle | null>;
}

type FacadeCameraPreset = 'axo' | 'sync' | 'eye' | 'bird';

export function Facade3DPreview({
  latestMassing,
  floorPlan,
  spec,
  activeView,
  showShadows,
  showEntourage,
  showSuggestedOpenings,
  heightClassName = 'h-[460px]',
  viewerRef,
}: Facade3DPreviewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [renderStyle, setRenderStyle] = useState<Facade3DRenderStyle>('textured');
  const [sunPreset, setSunPreset] = useState<Facade3DSunPreset>('morning');
  const [camPreset, setCamPreset] = useState<FacadeCameraPreset>('axo');
  const [sectionCutOn, setSectionCutOn] = useState(true);

  const isSectionView = activeView === 'section-aa' || activeView === 'section-bb';

  const runtimeRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    sunLight: THREE.DirectionalLight;
    modelGroup: THREE.Group;
    bounds: Facade3DBounds;
    applyCamera: (preset: FacadeCameraPreset, view: ElevationView) => void;
  } | null>(null);

  const liveRef = useRef({ activeView, spec, sunPreset });
  liveRef.current = { activeView, spec, sunPreset };

  // 暴露 3D 高清效果图导出句柄
  useEffect(() => {
    if (!viewerRef) return;
    viewerRef.current = {
      capturePng: async (filename: string) => {
        const rt = runtimeRef.current;
        if (!rt) throw new Error('3D 立面视口尚未就绪');
        const host = hostRef.current;
        const origW = host?.clientWidth || rt.renderer.domElement.clientWidth || 800;
        const origH = host?.clientHeight || rt.renderer.domElement.clientHeight || 460;
        const origPR = rt.renderer.getPixelRatio();
        const origAspect = rt.camera.aspect;
        const outW = 1920;
        const outH = 1280;
        const captionH = 74;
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
          if (!ctx) throw new Error('无法创建合成画布');
          ctx.drawImage(rt.renderer.domElement, 0, 0, outW, outH);
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, outH, outW, captionH);
          ctx.fillStyle = '#f8fafc';
          ctx.font = '600 26px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
          const { spec: sp, sunPreset: sun } = liveRef.current;
          ctx.fillText(
            `ArchAI Studio · 3D 立面外观 · ${sp.presetName} · ${FACADE_3D_SUN_PRESETS[sun].label}日照 · ${sp.exteriorWallName}`,
            40,
            outH + 46,
          );
          const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 编码失败'))), 'image/png');
          });
          triggerBlobDownload(blob, filename);
        } finally {
          rt.renderer.setPixelRatio(origPR);
          rt.renderer.setSize(origW, origH, false);
          rt.camera.aspect = origAspect;
          rt.camera.updateProjectionMatrix();
          rt.renderer.render(rt.scene, rt.camera);
        }
      },
    };
    return () => {
      viewerRef.current = null;
    };
  }, [viewerRef]);

  // 1) 初始化 Three.js 场景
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
    scene.background = new THREE.Color('#eaf1f8');
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 1200);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.localClippingEnabled = true;
    host.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    scene.add(new THREE.HemisphereLight(0xffffff, 0x94a3b8, 1.08));
    const sunLight = new THREE.DirectionalLight(0xfff8eb, 1.95);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.03;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.55);
    fillLight.position.set(-45, 28, -32);
    scene.add(fillLight);

    const modelGroup = new THREE.Group();
    modelGroup.name = 'Facade3D_ModelHolder';
    scene.add(modelGroup);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.495;

    const initialBounds: Facade3DBounds = {
      minX: 0,
      maxX: 24,
      minZ: 0,
      maxZ: 16,
      maxY: 12,
      cx: 12,
      cz: 8,
      span: 24,
    };

    const applyCamera = (preset: FacadeCameraPreset, view: ElevationView) => {
      const b = rt.bounds;
      const dist = Math.max(24, b.span * 1.42);
      const midY = Math.max(2.5, b.maxY * 0.46);
      controls.target.set(b.cx, midY, b.cz);

      if (preset === 'bird') {
        camera.position.set(b.cx + dist * 0.45, dist * 1.15, b.cz + dist * 0.65);
      } else if (preset === 'eye') {
        camera.position.set(b.cx - dist * 0.56, Math.max(2.4, b.maxY * 0.22), b.cz + dist * 0.92);
        controls.target.set(b.cx, Math.max(2.8, b.maxY * 0.36), b.cz);
      } else if (preset === 'sync') {
        switch (view) {
          case 'north':
            camera.position.set(b.cx, midY + 1.5, b.cz - dist * 1.18);
            break;
          case 'east':
          case 'section-bb':
            camera.position.set(b.cx + dist * 1.18, midY + 2.0, b.cz);
            break;
          case 'west':
            camera.position.set(b.cx - dist * 1.18, midY + 1.5, b.cz);
            break;
          case 'roof':
            camera.position.set(b.cx, b.maxY + dist * 1.25, b.cz + 0.05);
            break;
          case 'south':
          case 'section-aa':
          default:
            camera.position.set(b.cx, midY + 1.8, b.cz + dist * 1.18);
            break;
        }
      } else {
        // 默认 3/4 轴测视角（南西/南东展示主入口与屋顶层次）
        camera.position.set(b.cx + dist * 0.72, midY + dist * 0.48, b.cz + dist * 0.96);
      }
      controls.update();
    };

    const rt = { scene, camera, renderer, controls, sunLight, modelGroup, bounds: initialBounds, applyCamera };
    runtimeRef.current = rt;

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
      disposeFacade3DGroup(modelGroup);
      renderer.dispose();
      renderer.domElement.remove();
      runtimeRef.current = null;
    };
  }, []);

  const hasFramedRef = useRef(false);

  // 2) 实时同步立面材质/构件参数 → 3D 场景
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;

    disposeFacade3DGroup(rt.modelGroup);
    const sunCfg = FACADE_3D_SUN_PRESETS[sunPreset];
    rt.scene.background = new THREE.Color(renderStyle === 'clay' ? '#f4f2ee' : sunCfg.bgHex);

    const probe = buildFacade3DScene({
      massing: latestMassing,
      floorPlan,
      spec,
      view: activeView,
      renderStyle,
      showSuggestedOpenings,
      showEntourage,
      sectionClipPlanes: [],
    });
    const b = probe.bounds;

    const cutZ = b.minZ + (b.maxZ - b.minZ) * 0.28;
    const cutX = b.minX + (b.maxX - b.minX) * 0.28;
    const sectionClipPlanes: THREE.Plane[] =
      isSectionView && sectionCutOn
        ? activeView === 'section-aa'
          ? [new THREE.Plane(new THREE.Vector3(0, 0, -1), cutZ)]
          : [new THREE.Plane(new THREE.Vector3(-1, 0, 0), cutX)]
        : [];

    if (sectionClipPlanes.length > 0) {
      disposeFacade3DGroup(probe.root);
      const sliced = buildFacade3DScene({
        massing: latestMassing,
        floorPlan,
        spec,
        view: activeView,
        renderStyle,
        showSuggestedOpenings,
        showEntourage,
        sectionClipPlanes,
      });
      // 添加醒目暖橙竖向剖切框
      const fw = activeView === 'section-aa' ? b.maxX - b.minX + 6 : b.maxZ - b.minZ + 6;
      const fh = b.maxY + 2.5;
      const frameGeo = new THREE.PlaneGeometry(fw, fh);
      const frameMesh = new THREE.Mesh(
        frameGeo,
        new THREE.MeshBasicMaterial({
          color: new THREE.Color('#ea580c'),
          transparent: true,
          opacity: 0.06,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      frameMesh.add(
        new THREE.LineSegments(
          new THREE.EdgesGeometry(frameGeo),
          new THREE.LineBasicMaterial({ color: new THREE.Color('#f97316'), transparent: true, opacity: 0.9 }),
        ),
      );
      if (activeView === 'section-aa') {
        frameMesh.position.set(b.cx, fh / 2 - 0.1, cutZ);
      } else {
        frameMesh.rotation.y = Math.PI / 2;
        frameMesh.position.set(cutX, fh / 2 - 0.1, b.cz);
      }
      sliced.root.add(frameMesh);
      rt.modelGroup.add(sliced.root);
      rt.bounds = sliced.bounds;
    } else {
      rt.modelGroup.add(probe.root);
      rt.bounds = b;
    }

    const half = Math.max(22, rt.bounds.span * 0.95);
    rt.sunLight.color.setHex(sunCfg.color);
    rt.sunLight.intensity = sunCfg.intensity;
    rt.sunLight.castShadow = showShadows && renderStyle !== 'wire';
    rt.sunLight.position.set(rt.bounds.cx + half * sunCfg.dx, half * sunCfg.dy, rt.bounds.cz + half * sunCfg.dz);
    rt.sunLight.target.position.set(rt.bounds.cx, rt.bounds.maxY * 0.25, rt.bounds.cz);
    rt.sunLight.shadow.camera.left = -half;
    rt.sunLight.shadow.camera.right = half;
    rt.sunLight.shadow.camera.top = half;
    rt.sunLight.shadow.camera.bottom = -half;
    rt.sunLight.shadow.camera.near = 1;
    rt.sunLight.shadow.camera.far = half * 5;
    rt.sunLight.shadow.camera.updateProjectionMatrix();

    if (!hasFramedRef.current) {
      hasFramedRef.current = true;
      rt.applyCamera('axo', activeView);
    }
  }, [latestMassing, floorPlan, spec, activeView, renderStyle, sunPreset, showShadows, showEntourage, showSuggestedOpenings, isSectionView, sectionCutOn]);

  // 当用户在「正对立面」模式下切换 2D 视角，自动跟随转到对应立面/屋顶/剖面
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt || !hasFramedRef.current) return;
    if (camPreset === 'sync') {
      rt.applyCamera('sync', activeView);
    }
  }, [activeView, camPreset]);

  return (
    <div className={`relative flex ${heightClassName} min-w-0 flex-col bg-surface-2`}>
      {/* 顶部紧凑标题条 */}
      <div className="flex h-[32px] shrink-0 items-center justify-between gap-2 border-b border-line bg-surface/95 px-2.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 font-semibold text-ink">3D 立面外观</span>
          <span className="truncate text-[10.5px] text-muted">{spec.presetName}</span>
        </div>
        {isSectionView ? (
          <button
            type="button"
            aria-pressed={sectionCutOn}
            onClick={() => setSectionCutOn((v) => !v)}
            className={`rounded border px-1.5 py-0.5 text-[10.5px] font-medium transition-colors ${
              sectionCutOn ? 'border-accent/40 bg-accent-soft text-ink' : 'border-line bg-surface-2 text-muted hover:text-ink'
            }`}
          >
            3D 剖切
          </button>
        ) : null}
      </div>

      {/* 3D 画布 */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div ref={hostRef} className="h-full w-full">
          {unsupported ? (
            <div className="flex h-full flex-col items-center justify-center gap-1 px-4 text-center text-xs text-muted">
              <span className="font-semibold text-ink">3D 立面外观预览（当前环境无 WebGL）</span>
              <span>已同步：{spec.exteriorWallName} · {spec.accentName} · {spec.roofName}</span>
            </div>
          ) : null}
        </div>

        {/* 底部居中语义令牌 HUD */}
        {!unsupported ? (
          <div className="pointer-events-none absolute inset-x-2 bottom-2 flex justify-center">
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-lg border border-line bg-surface/92 px-2.5 py-1 text-[10.5px] shadow-card backdrop-blur">
              <div className="flex items-center gap-0.5">
                {(
                  [
                    ['textured', '质感'],
                    ['clay', '白模'],
                    ['wire', '线框'],
                  ] as [Facade3DRenderStyle, string][]
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setRenderStyle(k)}
                    className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                      renderStyle === k ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="h-3.5 w-px bg-line" />
              <div className="flex items-center gap-0.5">
                {(Object.keys(FACADE_3D_SUN_PRESETS) as Facade3DSunPreset[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSunPreset(k)}
                    className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                      sunPreset === k ? 'bg-accent-soft font-semibold text-ink' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {FACADE_3D_SUN_PRESETS[k].label}
                  </button>
                ))}
              </div>
              <span className="h-3.5 w-px bg-line" />
              <div className="flex items-center gap-0.5">
                {(
                  [
                    ['axo', '轴测'],
                    ['sync', '正对立面'],
                    ['eye', '人视'],
                    ['bird', '鸟瞰'],
                  ] as [FacadeCameraPreset, string][]
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setCamPreset(k);
                      runtimeRef.current?.applyCamera(k, activeView);
                    }}
                    className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                      camPreset === k ? 'bg-accent-soft font-semibold text-ink' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
