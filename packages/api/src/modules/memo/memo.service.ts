// 备忘录：随手的判断、疑问与 AI 回应，按时间累积，可作为项目上下文。
//
// askMemo 依赖 generate()，属 P5。这里保留「存问题 → 调模型 → 存回答」的骨架，
// 模型调用通过 AiPort 注入；未注入时明确报 503，而不是假装成功。
import { asc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { memoranda, projects } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { HttpError, badRequest, notFound } from '../../common/http-error.js';

type Db = BetterSQLite3Database<typeof schema>;

function nowIso(): string {
  return new Date().toISOString();
}

function asText(value: unknown): string | null {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : null;
}

function truncate(text: unknown, max: number): string {
  const s = String(text ?? '');
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** 模型调用端口：P5 注入真实实现，现在没有就明确报未接。 */
export interface MemoAiPort {
  generate(input: { system: string; prompt: string }): Promise<string>;
  isOffline(): boolean;
}

export interface MemoRow {
  id: number;
  project_id: number | null;
  role: string | null;
  content: string | null;
  pinned: number | null;
  created_at: string | null;
}

export class MemoService {
  constructor(
    private readonly db: Db,
    private readonly ai?: MemoAiPort,
  ) {}

  list(projectId: number): MemoRow[] {
    return this.db
      .select()
      .from(memoranda)
      .where(eq(memoranda.project_id, projectId))
      .orderBy(asc(memoranda.id))
      .all() as MemoRow[];
  }

  add(
    projectId: number,
    input: { content?: unknown; role?: string; pinned?: number | boolean } = {},
  ): MemoRow {
    const { content, role = 'user', pinned = 0 } = input;
    if (asText(content) === null) throw badRequest('备忘内容必须是文本');
    const text = String(content ?? '').trim();
    if (!text) throw badRequest('备忘内容不能为空');
    if (text.length > 4000) throw badRequest('单条备忘不超过 4000 字');
    const inserted = this.db
      .insert(memoranda)
      .values({
        project_id: projectId,
        role: role === 'ai' ? 'ai' : 'user',
        content: text,
        pinned: pinned ? 1 : 0,
        created_at: nowIso(),
      })
      .returning({ id: memoranda.id })
      .get();
    this.touchProject(projectId);
    return this.get(inserted!.id);
  }

  get(id: number): MemoRow {
    const row = this.db.select().from(memoranda).where(eq(memoranda.id, id)).get();
    if (!row) throw notFound('备忘不存在');
    return row as MemoRow;
  }

  update(id: number, patch: Record<string, unknown>): MemoRow {
    const row = this.get(id);
    const content = patch.content !== undefined ? String(patch.content).trim() : String(row.content ?? '');
    if (!content) throw badRequest('备忘内容不能为空');
    this.db
      .update(memoranda)
      .set({
        content: content.slice(0, 4000),
        pinned: patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : row.pinned,
      })
      .where(eq(memoranda.id, id))
      .run();
    return this.get(id);
  }

  remove(id: number): { ok: true } {
    this.get(id);
    this.db.delete(memoranda).where(eq(memoranda.id, id)).run();
    return { ok: true };
  }

  /**
   * 提问：先把问题落库，再调模型，最后存回答。
   *
   * 「先落库」是刻意的：模型失败时用户输入不能丢。
   * 早先的顺序是先调模型再一起写库，模型一报错用户刚打的字就没了。
   */
  async ask(projectId: number, input: { content?: unknown } = {}): Promise<{
    question: MemoRow;
    answer: MemoRow;
    offline: boolean;
  }> {
    const question = String(input.content ?? '').trim();
    if (!question) throw badRequest('问题不能为空');
    if (!this.ai) {
      throw new HttpError(503, 'AI 未接入：备忘录提问属于 P5 范围，当前只能用「记一条」');
    }
    const history = this.db
      .select({ role: memoranda.role, content: memoranda.content })
      .from(memoranda)
      .where(eq(memoranda.project_id, projectId))
      .orderBy(asc(memoranda.id))
      .all();
    const context = history
      .slice(-20)
      .map((m) => `${m.role === 'ai' ? 'AI' : '我'}：${truncate(m.content, 400)}`)
      .join('\n');
    const project = this.db
      .select({ name: projects.name, brief: projects.brief, site: projects.site })
      .from(projects)
      .where(eq(projects.id, projectId))
      .get();

    const userRow = this.add(projectId, { content: question, role: 'user' });
    let answerText: string;
    try {
      answerText = await this.ai.generate({
        system:
          '你是建筑师的工作伙伴。回答要短（不超过 120 字）、具体，能落到下一步动作；不要重复问题，不要客套。',
        prompt: `项目：${project?.name || '未命名'}
任务书摘要：${truncate(project?.brief, 500)}
基地：${truncate(project?.site, 300)}

最近备忘：
${context || '（暂无）'}

问题：${question}`,
      });
    } catch (err) {
      // 问题已经落库，不丢用户输入；错误交给上层提示。
      const wrapped = err as Error;
      wrapped.message = `备忘已保存，但 AI 回复失败：${wrapped.message}`;
      throw wrapped;
    }
    const aiRow = this.add(projectId, { content: answerText, role: 'ai' });
    return { question: userRow, answer: aiRow, offline: this.ai.isOffline() };
  }

  private touchProject(projectId: number): void {
    if (!projectId) return;
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, projectId)).run();
  }
}
