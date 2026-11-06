// 人机辩论：围绕一个设计方向，从四个维度同时给出支持与反对，再收敛。
import { all, one, run, touchProject } from '../db.mjs';
import { notFound, HttpError } from '../http.mjs';
import { nowIso, clamp, round, parseJson, asText } from '../util.mjs';
import { generate, aiStatus, resolveAiConfig } from '../ai.mjs';
import { appendEntry } from './chain.mjs';
import { casesForContext } from './cases.mjs';

export const DIMENSIONS = [
  { key: 'open', label: '方案开放性', hint: '是否给后续深化留出余地' },
  { key: 'feasible', label: '可行性与造价', hint: '结构、工期、造价是否可控' },
  { key: 'public', label: '公共性与体验', hint: '使用者是否真正受益' },
  { key: 'context', label: '场地与文脉', hint: '与基地条件、周边肌理的关系' },
];

function hydrate(row) {
  return {
    ...row,
    rounds: parseJson(row.draft, []),
    case_ids: parseJson(row.case_ids, []),
  };
}

export function listDebates(projectId) {
  return all('SELECT * FROM debates WHERE project_id = ? ORDER BY id DESC', projectId).map(hydrate);
}

export function getDebate(id) {
  const row = one('SELECT * FROM debates WHERE id = ?', id);
  if (!row) throw notFound('辩论记录不存在');
  return hydrate(row);
}

// 离线时的拟真对峙：内容是可读的通用判断，但明确标注为离线示例。
function offlineRounds(direction, cases) {
  const refs = cases.slice(0, 4).map((c) => c.title).join('、') || '（尚无案例）';
  const templates = {
    open: {
      pro: `把「${direction}」作为主方向，可以保留两到三条并行的深化路径，后续调整不必推翻总体结构。`,
      con: `方向定得较宽时，容易在深化阶段反复；需要先明确哪一条是必须成立的主线。`,
    },
    feasible: {
      pro: `结构体系与模数可以先按常规做法落地，造价和工期风险相对可控。`,
      con: `若体量或跨度超出常规，节点与设备成本会快速上升，需要做一次粗略造价校核。`,
    },
    public: {
      pro: `该方向把主要公共空间放在易到达的位置，对非预约使用者更友好。`,
      con: `公共性与管理边界存在冲突，需明确开放时段与后勤流线。`,
    },
    context: {
      pro: `与基地的高差、朝向和周边肌理可以形成呼应，容易建立场所感。`,
      con: `对周边日照与视线的影响尚未验证，需要做一次体量对比。`,
    },
  };
  return DIMENSIONS.map((d) => ({
    dimension: d.label,
    pro: `${templates[d.key].pro} 参考：${refs}`,
    con: templates[d.key].con,
    stance: 'neutral',
    weight: 3,
    offline: true,
  }));
}

async function aiRounds(direction, cases) {
  const caseText = cases.map((c) => `- ${c.title}：${String(c.content || '').slice(0, 160)}`).join('\n') || '（暂无案例）';
  const data = await generate({
    task: 'debate',
    json: true,
    system: '你是建筑评审中的批评者，观点要具体、可执行，避免空话。只输出 JSON。',
    prompt: `设计方向：${direction || '尚未明确'}
参考案例：
${caseText}

请从四个维度各给出支持（pro）与反对（con）各一句，并判断你更倾向哪一边。
维度固定为：${DIMENSIONS.map((d) => d.label).join(' / ')}
只返回 JSON：
{"rounds":[{"dimension":"维度名","pro":"...","con":"...","stance":"support|oppose|neutral","weight":1-5}],
 "resolution":"一句话结论，明确建议推进/调整/放弃，并给出一个下一步动作",
 "confidence":0.0-1.0}`,
  });
  if (!data || !Array.isArray(data.rounds)) return null;
  const rounds = DIMENSIONS.map((d) => {
    const found = data.rounds.find((r) => r && String(r.dimension || '').includes(d.label.slice(0, 2)));
    if (!found) return null;
    return {
      dimension: d.label,
      pro: String(found.pro || '').slice(0, 500),
      con: String(found.con || '').slice(0, 500),
      stance: ['support', 'oppose', 'neutral'].includes(found.stance) ? found.stance : 'neutral',
      weight: clamp(Number(found.weight) || 3, 1, 5),
    };
  }).filter(Boolean);
  if (rounds.length < 2) return null;
  return {
    rounds,
    resolution: String(data.resolution || '').slice(0, 600),
    confidence: clamp(Number(data.confidence) || 0.6, 0, 1),
  };
}

function offlineResolution(direction) {
  return `「${direction || '当前方向'}」在公共性与可行性之间没有明显硬伤，可以作为主线推进；下一步先用一个 1:500 的体块模型验证它与红线和周边日照的关系。`;
}

export async function createDebate(projectId, { direction = '', caseIds = [] } = {}) {
  if (asText(direction) === null) throw new HttpError(400, '设计方向必须是文本');
  const dir = String(direction || '').trim().slice(0, 300);
  const cases = casesForContext(projectId, caseIds);
  let rounds;
  let resolution;
  let confidence = 0;
  let model = 'offline';

  if (aiStatus().provider === 'mock') {
    rounds = offlineRounds(dir, cases);
    resolution = offlineResolution(dir);
  } else {
    const ai = await aiRounds(dir, cases);
    if (ai) {
      rounds = ai.rounds;
      resolution = ai.resolution || offlineResolution(dir);
      confidence = ai.confidence;
      model = resolveAiConfig().model;
    } else {
      rounds = offlineRounds(dir, cases);
      resolution = offlineResolution(dir);
    }
  }

  const ts = nowIso();
  const { lastId } = run(
    `INSERT INTO debates (project_id, case_ids, direction, draft, resolution, confidence, model, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    projectId,
    JSON.stringify(cases.map((c) => c.id)),
    dir,
    JSON.stringify(rounds),
    resolution,
    round(confidence, 2),
    model,
    ts,
  );
  touchProject(projectId);
  appendEntry(projectId, {
    kind: 'debate',
    title: `辩论：${dir || '未命名方向'}`,
    body: `${rounds.map((r) => `【${r.dimension}】支持：${r.pro}\n反对：${r.con}`).join('\n\n')}\n\n结论：${resolution}`,
    refType: 'debate',
    refId: lastId,
  });
  return getDebate(lastId);
}

export function removeDebate(id) {
  const row = getDebate(id);
  run('DELETE FROM debates WHERE id = ?', id);
  return { ok: true, deleted: row.id };
}
