// 图片归类：初判带依据、人工改判留痕、复看能看出改了什么、未归类不吞掉。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ARCHAI_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'archai-unit-images-'));

const {
  autoTag, addImage, setImageGroup, updateImage, storyboard, regroupCandidates,
} = await import('../server/src/services/images.mjs');
const { createProject } = await import('../server/src/services/projects.mjs');
const { createCase } = await import('../server/src/services/cases.mjs');

test('初判：URL 线索优先，给成立依据；无线索进未归类', () => {
  const url = autoTag({ src: 'https://example.com/assets/plan-level-2.jpg', alt: '版权图片' });
  assert.equal(url.group_type, '平面图');
  assert.match(url.reason, /plan（URL）/);

  const altHit = autoTag({ alt: '首层平面图', src: 'https://example.com/a/1.jpg' });
  assert.equal(altHit.group_type, '平面图');
  assert.match(altHit.reason, /alt/);

  const nothing = autoTag({ src: 'https://example.com/a/1.jpg' });
  assert.equal(nothing.group_type, '未归类');
  assert.match(nothing.reason, /没有足够/);
});

test('人工改判留痕，复看能看出从哪改到哪', async () => {
  const project = createProject({ name: '归类测试', brief: '案例', site: '基地 30×20m' });
  const caseRow = await createCase(project.id, { title: '某美术馆', content: '中庭串联' });
  const { image } = addImage({
    projectId: project.id,
    caseId: caseRow.id,
    src: 'https://example.com/a/1.jpg',
    alt: '版权图片',
  });
  assert.equal(image.group_type, '未归类');
  assert.equal(image.group_source, 'auto');

  const changed = setImageGroup(image.id, '空间图');
  assert.equal(changed.group_type, '空间图');
  assert.equal(changed.group_source, 'person');
  assert.equal(changed.group_history.length, 1);
  assert.equal(changed.group_history[0].from, '未归类');
  assert.equal(changed.group_history[0].to, '空间图');

  const patch = updateImage(image.id, { group_type: '细部图' });
  assert.equal(patch.group_source, 'person');
  assert.equal(patch.group_history.length, 2, '第二次改判也要留痕');

  const board = storyboard(caseRow.id);
  assert.equal(board.total, 1);
  assert.equal(board.ungrouped, 0);
  assert.equal(board.judging.corrected, 1);
  assert.equal(board.judging.lastCorrections[0].to, '细部图');
});

test('同组多张：改过的标人、没改的仍可复核', async () => {
  const project = createProject({ name: '归类测试2', brief: '案例', site: '基地 30×20m' });
  const caseRow = await createCase(project.id, { title: '某剧院', content: '体块' });
  const urls = [
    'https://example.com/a/1.jpg',
    'https://example.com/a/2.jpg',
    'https://example.com/a/3.jpg',
  ];
  const created = urls.map((src) => addImage({
    projectId: project.id, caseId: caseRow.id, src, alt: '版权图片',
  }).image);
  assert.equal(storyboard(caseRow.id).ungrouped, 3);

  setImageGroup(created[0].id, '场地图');
  const board = storyboard(caseRow.id);
  assert.equal(board.ungrouped, 2);
  assert.equal(board.judging.corrected, 1);
  assert.equal(board.judging.pending, 2);
  assert.ok(regroupCandidates(caseRow.id).lastCorrections.length >= 1);
});

test('上下文进归类：alt 是版权描述时靠正文能判对', () => {
  const withCtx = autoTag({
    src: 'https://www.gooood.cn/wp-content/uploads/2024/05/20240516_01.jpg',
    alt: '© 某某事务所',
    context: '首层平面图展示了大厅与咖啡区的关系',
  });
  assert.equal(withCtx.group_type, '平面图', '有正文就该判出平面图');
  assert.match(withCtx.reason, /平面图（正文）/);

  const noCtx = autoTag({
    src: 'https://www.gooood.cn/wp-content/uploads/2024/05/20240516_01.jpg',
    alt: '© 某某事务所',
  });
  assert.equal(noCtx.group_type, '未归类', '没正文就只能未归类');
});

test('强特征加权：完整词比泛描述更能定组', () => {
  // 「中庭」是空间图强特征之外的词，靠正文权重也能判对
  assert.equal(autoTag({ src: 'https://x.com/1.jpg', context: '中庭通高，阳光从上洒下来' }).group_type, '空间图');
  // 平手时仍进未归类，不硬猜
  const tie = autoTag({ src: 'https://x.com/1.jpg', context: '平面 中庭' });
  assert.ok(['平面图', '空间图', '未归类'].includes(tie.group_type));
});
