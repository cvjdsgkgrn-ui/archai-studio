import { describe, expect, it } from 'vitest';
import {
  auditFullChainDeliverables,
  buildDeliverableFiles,
  buildDesignDossierMarkdown,
  buildMaterialScheduleCsv,
  buildZipBytes,
  type FullChainDeliverableContext,
} from './deliverable-bundle.js';
import { FACADE_PRESETS } from './facade-elevation.js';

const fullContext: FullChainDeliverableContext = {
  project: {
    id: 5,
    name: '江畔文化艺术中心',
    site: '滨水公园东侧，用地 4200 ㎡，限高 18m',
    brief: '打造集展厅、报告厅、书店与屋顶露台花园于一体的社区文化综合体。',
    site_data: {
      floorPlan: {
        version: 1,
        cutOffsetM: 1.2,
        gridX: 8,
        gridY: 8,
        axes: [
          { id: 'ax-1', label: '1', orientation: 'vertical', coord: 0 },
          { id: 'ax-2', label: '2', orientation: 'vertical', coord: 24 },
          { id: 'ax-a', label: 'A', orientation: 'horizontal', coord: 0 },
          { id: 'ax-b', label: 'B', orientation: 'horizontal', coord: 16 },
        ],
        walls: [
          {
            id: 'w-1',
            floor: 1,
            x1: 0,
            y1: 16,
            x2: 24,
            y2: 16,
            thicknessMm: 240,
            height: 4.2,
            kind: 'bearing',
          },
        ],
        openings: [
          {
            id: 'op-1',
            wallId: 'w-1',
            kind: 'window',
            offsetM: 8,
            widthM: 3.6,
            heightM: 1.8,
            sillHeightM: 0.9,
            swingDir: 1,
          },
        ],
        columns: [
          {
            id: 'c-1',
            x: 0,
            y: 0,
            shape: 'square',
            widthMm: 600,
            depthMm: 600,
            rotDeg: 0,
            startFloor: 1,
            endFloor: 2,
          },
        ],
        stairs: [
          {
            id: 'st-1',
            label: '1#楼梯间',
            x: 16,
            y: 8,
            width: 3.6,
            depth: 6,
            rotDeg: 0,
            startFloor: 1,
            endFloor: 2,
            kind: 'double-flight',
          },
        ],
      },
      facadeSpec: FACADE_PRESETS[2],
    },
    archived: 0,
    created_at: '2026-12-20T00:00:00Z',
    updated_at: '2026-12-26T00:00:00Z',
  },
  zonings: [
    {
      id: 1,
      project_id: 5,
      name: '滨水错动布局',
      analysis: '南侧开敞面向滨水',
      zones: [
        {
          id: 'z1',
          label: '主展厅',
          kind: 'public',
          weight: 1,
          floors: 2,
          x: 0,
          y: 0,
          w: 24,
          h: 16,
          area: 384,
          color: '#3b82f6',
          note: '',
        },
      ],
      svg: '',
      strategy: 'courtyard',
      site_w: 60,
      site_d: 40,
      site_area: 2400,
      revision: 1,
      zone_count: 1,
      legacy_note: '',
      created_at: '2026-12-21T00:00:00Z',
    },
  ],
  massings: [
    {
      id: 2,
      project_id: 5,
      zoning_id: 1,
      name: '退台木构体块',
      blocks: [
        {
          id: 'b1',
          label: '主楼',
          mW: 24,
          mD: 16,
          ox: 0,
          oy: 0,
          layers: 2,
          floorH: 4.2,
          heights: [4.2, 4.2],
          mH: 8.4,
          baseElev: 0,
          color: '#cbd8ec',
          note: '',
        },
      ],
      levels: [
        { id: 'l1', name: '1F', elev: 0 },
        { id: 'l2', name: '2F', elev: 4.2 },
      ],
      rules: {},
      total_floor_area: 768,
      created_at: '2026-12-22T00:00:00Z',
    },
  ],
  styles: [
    {
      id: 3,
      project_id: 5,
      leading: ['生态自然'],
      dims: [{ label: '生态自然', score: 90, hits: ['木构'] }],
      suggestion: '推荐碳化木格栅与屋顶绿化',
      mode: 'rules',
      created_at: '2026-12-23T00:00:00Z',
    },
  ],
  assets: [
    {
      id: 10,
      project_id: 5,
      name: '木构节点大样.dwg',
      kind: 'cad',
      path: '/models/wood.dwg',
      url: '',
      note: '',
      tags: [],
      created_at: '2026-12-24T00:00:00Z',
    },
  ],
  attachments: [],
};

describe('deliverable-bundle', () => {
  it('auditFullChainDeliverables 能准确统计全链路完备度与缺漏项', () => {
    const fullAudit = auditFullChainDeliverables(fullContext);
    expect(fullAudit.readyCount).toBe(8);
    expect(fullAudit.totalCount).toBe(8);
    expect(fullAudit.scorePct).toBe(100);
    expect(fullAudit.missingLabels).toEqual([]);

    const emptyAudit = auditFullChainDeliverables({
      project: undefined,
      zonings: [],
      massings: [],
      styles: [],
      assets: [],
      attachments: [],
    });
    expect(emptyAudit.readyCount).toBe(0);
    expect(emptyAudit.missingLabels.length).toBeGreaterThanOrEqual(7);
  });

  it('buildDesignDossierMarkdown 与 buildMaterialScheduleCsv 生成完整说明书与 UTF-8 BOM 主材表', () => {
    const md = buildDesignDossierMarkdown(fullContext);
    expect(md).toContain('# 江畔文化艺术中心 · 全链路建筑与客装设计交付说明书');
    expect(md).toContain('第五立面（屋顶与露台）');
    expect(md).toContain('客装室内主材');

    const csv = buildMaterialScheduleCsv(FACADE_PRESETS[2]!, '江畔文化艺术中心');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('第五立面（屋顶）');
    expect(csv).toContain('客装室内');
    expect(csv).toContain('浅枫木实木复合地板');
  });

  it('buildDeliverableFiles 生成按专业分目录的完整图纸与数据包，buildZipBytes 产出合法标准 PKZIP', () => {
    const files = buildDeliverableFiles(fullContext);
    const paths = files.map((f) => f.path);

    expect(paths).toContain('00_设计说明与指标汇总/设计交付说明书.md');
    expect(paths).toContain('00_设计说明与指标汇总/全链路数据包.json');
    expect(paths).toContain('01_平面施工底图_CAD/1F-平面图-cad-layers.dxf');
    expect(paths).toContain('01_平面施工底图_CAD/2F-平面图-cad-layers.dxf');
    expect(paths).toContain('02_五立面与剖面_CAD/01-南立面-south.dxf');
    expect(paths).toContain('02_五立面与剖面_CAD/05-第五立面屋顶露台-roof.dxf');
    expect(paths).toContain('02_五立面与剖面_CAD/06-AA横剖面-section-aa.dxf');
    expect(paths).toContain('03_客装与立面材质表/建筑与客装主材表.csv');
    // 2 + 2 层平面 + 7 张立面/屋顶/剖面 + 1 主材表 = 12 个文件
    expect(files).toHaveLength(12);

    const zip = buildZipBytes(files);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // 校验 Local File Header 签名 PK\x03\x04
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // 校验末尾 EOCD 签名 PK\x05\x06 与条目总数 = 12
    const eocdOffset = zip.byteLength - 22;
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
    expect(view.getUint16(eocdOffset + 8, true)).toBe(12);
    expect(view.getUint16(eocdOffset + 10, true)).toBe(12);
  });

  it('collectAttachmentDeliverableEntries 支持归类 AI 渲染图与常规附件、去重重名、跳过失败项并打入二进制 ZIP', async () => {
    const { collectAttachmentDeliverableEntries } = await import('./deliverable-bundle.js');
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pdfHeader = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);

    const res = await collectAttachmentDeliverableEntries(
      [
        {
          id: 1,
          project_id: 5,
          name: 'ai-render-2-dusk.png',
          kind: 'image',
          url: '',
          size: 8,
          note: '',
          mime: 'image/png',
          created_at: '2026-12-26T00:00:00Z',
        },
        {
          id: 2,
          project_id: 5,
          name: 'ai-render-2-dusk.png',
          kind: 'image',
          url: '',
          size: 8,
          note: '',
          mime: 'image/png',
          created_at: '2026-12-26T00:00:01Z',
        },
        {
          id: 3,
          project_id: 5,
          name: '任务书红线条件.pdf',
          kind: 'pdf',
          url: '',
          size: 8,
          note: '',
          mime: 'application/pdf',
          created_at: '2026-12-26T00:00:02Z',
        },
        {
          id: 4,
          project_id: 5,
          name: '丢失文件.pdf',
          kind: 'pdf',
          url: '',
          size: 100,
          note: '',
          mime: 'application/pdf',
          created_at: '2026-12-26T00:00:03Z',
        },
      ],
      async (att) => {
        if (att.id === 4) return null;
        return att.kind === 'image' ? pngHeader : pdfHeader;
      },
    );

    expect(res.renderCount).toBe(2);
    expect(res.otherCount).toBe(1);
    expect(res.skipped).toEqual(['丢失文件.pdf']);
    expect(res.entries.map((e) => e.path)).toEqual([
      '04_AI效果图与视口渲染/ai-render-2-dusk.png',
      '04_AI效果图与视口渲染/ai-render-2-dusk-2.png',
      '05_项目附件与参考资料/任务书红线条件.pdf',
    ]);

    const zip = buildZipBytes([...buildDeliverableFiles(fullContext), ...res.entries]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const eocdOffset = zip.byteLength - 22;
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
    // 12 个文本交付文件 + 3 个二进制附件 = 15
    expect(view.getUint16(eocdOffset + 8, true)).toBe(15);
    expect(view.getUint16(eocdOffset + 10, true)).toBe(15);
  });
});
