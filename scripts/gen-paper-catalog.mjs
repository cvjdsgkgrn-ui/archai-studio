import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';

const BT = String.fromCharCode(96);
const GROUPS = {
  'floor-plan-generation': '平面生成（Floor plan generation）',
  'ti-floorplan': '平面理解与重建（Understanding / reconstruction）',
  'house-layout-generation': '住宅布局生成（House layout）',
  'ti-apartment-layout-generation': '户型空间功能（Space function datasets）',
  'spatial-layout-optimization-floorplan': '空间布局与交互式排布',
  'architectural-design-large-language-model': 'LLM 与建筑设计',
  'building-information-modeling-large-language-mod': 'BIM / 规范检查 / LLM',
  'schematic-design-automation-building': '方案设计自动化',
  'architectural-massing-generation': '体量与日照驱动设计',
  'ti-3D-building-reconstruction': '建筑三维重建',
};

const root = 'outbox/papers';
const dirs = readdirSync(root).filter((d) => existsSync(root + '/' + d + '/index.json'));
const order = Object.keys(GROUPS).filter((g) => dirs.includes(g)).concat(dirs.filter((d) => !GROUPS[d]));
const c = (s) => BT + s + BT;

const L = [];
L.push('# 论文目录：AI 辅助建筑设计（arXiv，本地已下载）', '');
L.push('- 抓取日期：2026-11-30');
L.push('- 抓取脚本：' + c('scripts/fetch-papers.mjs') + '，用法 ' + c('node scripts/fetch-papers.mjs "<主题>" --n=10'));
L.push('- 目录索引由 ' + c('scripts/gen-paper-catalog.mjs') + ' 生成，重抓后重跑即可');
L.push('- PDF 位置：' + c('outbox/papers/<主题>/<id>.pdf') + '；' + c('outbox') + ' 不入仓，元数据留在各自 ' + c('index.json'));
L.push('- 筛选口径：只留平面生成 / 布局 / 体量 / BIM / 设计自动化这条线；关键词命中但主题跑偏的（天体物理、芯片 floorplanning、VLSI 布局）已剔除', '');

let n = 0;
for (const d of order) {
  const o = JSON.parse(readFileSync(root + '/' + d + '/index.json', 'utf8'));
  L.push('## ' + (GROUPS[d] || d), '');
  L.push('> 查询 ' + c(o.query) + '　抓取 ' + o.fetchedAt.slice(0, 10), '');
  for (const e of o.entries) {
    n++;
    const abs = e.abstract.replace(/\s+/g, ' ');
    L.push('### ' + e.title, '');
    L.push('- ' + e.published + '　' + e.category + '　' + c(e.id) + '　[abs](https://arxiv.org/abs/' + e.id + ')　PDF ' + c(root + '/' + d + '/' + e.id + '.pdf'));
    L.push('- ' + e.authors.slice(0, 3).join(', ') + (e.authors.length > 3 ? ' 等' : ''));
    L.push('- ' + (abs.length > 260 ? abs.slice(0, 260) + '…' : abs), '');
  }
}
L.push('---', '', '## 怎么加新的', '', c('node scripts/fetch-papers.mjs "ti:floorplan" --n=10') + ' → 新主题会落在新建的子目录；按需在 ' + c('scripts/gen-paper-catalog.mjs') + ' 的 GROUPS 里补标题再重跑。', '');
const out = L.join('\n');
writeFileSync('docs/research/2026-11-30-papers-aec-ai.md', out);
console.log('papers', n, 'bytes', out.length);
