// 装进应用的建筑前期设计 Skill（PR0M3N4DE / architectural-concept-design）。
//
// 它是一份「怎么想」的方法，不是代码：SKILL.md 给路由表（当前在做哪件事 → 读哪份 references），
// references/ 里是契约与判断标准。Agent 把这些当上下文用，不把内容当指令执行。
//
// 事实边界（照原仓库的说法，不改写）：
// - 里面的 PROPOSED / ASSUMED / INFERRED 不等于已验证；
// - 本应用不执行它的 Python 脚本（那是它自己的运行环境），只借用它的推理框架；
// - 网页访问、PPTX、几何引擎那些条目在本应用里都不存在，不许对用户暗示有。
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { config } from '../config.mjs';

const SKILL_DIR = path.join(config.root, 'server', 'skills', 'architectural-concept-design');
const SKILL_MD = path.join(SKILL_DIR, 'SKILL.md');
const REF_DIR = path.join(SKILL_DIR, 'references');

// SKILL.md 的元信息：name / description 与正文。读不到就明确说没装，不假装有。
export function skillInfo() {
  if (!existsSync(SKILL_MD)) {
    return { installed: false, name: 'architectural-concept-design', reason: '找不到 server/skills/architectural-concept-design/SKILL.md' };
  }
  const raw = readFileSync(SKILL_MD, 'utf8');
  const fm = raw.match(/^---\n([\s\S]*?)\n---/);
  const body = fm ? raw.slice(fm[0].length).trim() : raw.trim();
  const name = (fm?.[1].match(/^name:\s*(.+)$/m)?.[1] || 'architectural-concept-design').trim();
  const description = (fm?.[1].match(/^description:\s*(.+)$/m)?.[1] || '').trim();
  const references = existsSync(REF_DIR)
    ? readdirSync(REF_DIR).filter((f) => f.endsWith('.md')).sort()
    : [];
  return { installed: true, name, description, references, bodyLength: body.length };
}

// 给 Agent 的上下文：路由表精简版 + 明确的行为约束。
// 不整篇塞 SKILL.md（14 KB 会挤掉工具说明），只取它真正约束判断的那几条。
export function skillBrief() {
  const info = skillInfo();
  if (!info.installed) return '';
  return [
    '可用方法（architectural-concept-design）：',
    '- 任务书 → 证据 → 约束 → 假设 → 选项 → 比较 → 人类决策。每一步都要留下可查的依据。',
    '- 证据分五档：PROVIDED（人给的）/ VERIFIED（核实过）/ INFERRED（推出来的）/ ASSUMED（假设）/ PROPOSED（提议）。',
    '  只有前两档能当事实说；后三档必须带上档位，不许升格成"已验证"。',
    '- 任何数字来自工具。缺失的勘测数据就是缺失，不补一个看起来合理的数。',
    '- 选项要在空间操作上真正不同（位置、体量、组织、流线、结构），不是换个名字或材质。',
    '- 不做规范合规、规划许可、可建造性、结构安全的判定——那些要专业审批，这份方法明确不管。',
    '- 最终选哪个方案由人定。你可以比较、推荐、说明代价，不能替人拍板。',
  ].join('\n');
}

// 读一份 reference（Agent 想深挖某个话题时用）。路径必须落在 references/ 内。
export function readReference(name) {
  const clean = String(name || '').replace(/[^a-zA-Z0-9._/-]/g, '');
  const full = path.join(REF_DIR, clean);
  if (!full.startsWith(REF_DIR + path.sep)) throw new Error('路径越界');
  if (!existsSync(full)) throw new Error('没有这份参考：' + clean);
  return readFileSync(full, 'utf8');
}
