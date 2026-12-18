// Agent 会话与消息持久化仓储。
import { desc, asc, eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { agentMessages, agentSessions, projects } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { notFound } from '../../common/http-error.js';
import { parseJsonColumn } from '../../common/parse-json.js';

type Db = BetterSQLite3Database<typeof schema>;

function nowIso(): string {
  return new Date().toISOString();
}

export interface AgentSessionRow {
  id: number;
  project_id: number | null;
  title: string;
  allow_write: number;
  pinned: number;
  created_at: string;
  updated_at: string;
  message_count?: number;
  last_preview?: string;
}

export interface AgentMessageRow {
  id: number;
  session_id: number;
  role: 'user' | 'assistant';
  content: string;
  steps: unknown[];
  rounds: number;
  offline: boolean;
  model: string;
  created_at: string;
}

export interface HydratedAgentSession extends AgentSessionRow {
  messages: AgentMessageRow[];
}

export class AgentRepository {
  constructor(private readonly db: Db) {}

  listSessions(projectId?: number | null): AgentSessionRow[] {
    const baseQuery = this.db
      .select({
        id: agentSessions.id,
        project_id: agentSessions.project_id,
        title: agentSessions.title,
        allow_write: agentSessions.allow_write,
        pinned: agentSessions.pinned,
        created_at: agentSessions.created_at,
        updated_at: agentSessions.updated_at,
        message_count: sql<number>`(SELECT COUNT(*) FROM agent_messages m WHERE m.session_id = agent_sessions.id)`,
        last_preview: sql<string>`COALESCE((SELECT content FROM agent_messages m WHERE m.session_id = agent_sessions.id ORDER BY m.id DESC LIMIT 1), '')`,
      })
      .from(agentSessions);

    const rows = projectId
      ? baseQuery
          .where(eq(agentSessions.project_id, projectId))
          .orderBy(desc(agentSessions.pinned), desc(agentSessions.updated_at), desc(agentSessions.id))
          .all()
      : baseQuery
          .orderBy(desc(agentSessions.pinned), desc(agentSessions.updated_at), desc(agentSessions.id))
          .all();

    return rows.map((r) => ({
      id: Number(r.id),
      project_id: r.project_id ?? null,
      title: String(r.title || '新对话'),
      allow_write: Number(r.allow_write ?? 1),
      pinned: Number(r.pinned ?? 0),
      created_at: String(r.created_at ?? ''),
      updated_at: String(r.updated_at ?? ''),
      message_count: Number(r.message_count ?? 0),
      last_preview: String(r.last_preview ?? '').slice(0, 80),
    }));
  }

  createSession(input: { projectId?: number | null; title?: string; allowWrite?: boolean } = {}): AgentSessionRow {
    const pid = input.projectId ? Number(input.projectId) : null;
    if (pid) {
      const p = this.db.select({ id: projects.id }).from(projects).where(eq(projects.id, pid)).get();
      if (!p) throw notFound('项目不存在');
    }
    const ts = nowIso();
    const title = String(input.title ?? '').trim().slice(0, 80) || '新对话';
    const inserted = this.db
      .insert(agentSessions)
      .values({
        project_id: pid,
        title,
        allow_write: input.allowWrite === false ? 0 : 1,
        pinned: 0,
        created_at: ts,
        updated_at: ts,
      })
      .returning({ id: agentSessions.id })
      .get();

    return this.getSessionRow(inserted!.id);
  }

  private getSessionRow(id: number): AgentSessionRow {
    const row = this.db.select().from(agentSessions).where(eq(agentSessions.id, id)).get();
    if (!row) throw notFound('会话不存在');
    return {
      id: Number(row.id),
      project_id: row.project_id ?? null,
      title: String(row.title || '新对话'),
      allow_write: Number(row.allow_write ?? 1),
      pinned: Number(row.pinned ?? 0),
      created_at: String(row.created_at ?? ''),
      updated_at: String(row.updated_at ?? ''),
    };
  }

  getSession(id: number): HydratedAgentSession {
    const row = this.getSessionRow(id);
    const msgs = this.db
      .select()
      .from(agentMessages)
      .where(eq(agentMessages.session_id, id))
      .orderBy(asc(agentMessages.id))
      .all();

    return {
      ...row,
      messages: msgs.map((m) => ({
        id: Number(m.id),
        session_id: Number(m.session_id),
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content ?? ''),
        steps: parseJsonColumn<unknown[]>(m.steps_json, []),
        rounds: Number(m.rounds ?? 0),
        offline: Boolean(m.offline),
        model: String(m.model ?? ''),
        created_at: String(m.created_at ?? ''),
      })),
    };
  }

  updateSession(
    id: number,
    patch: { title?: unknown; pinned?: unknown; allowWrite?: unknown; projectId?: unknown },
  ): AgentSessionRow {
    const cur = this.getSessionRow(id);
    const nextTitle =
      patch.title !== undefined ? String(patch.title ?? '').trim().slice(0, 80) || cur.title : cur.title;
    const nextPinned = patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : cur.pinned;
    const nextAllowWrite = patch.allowWrite !== undefined ? (patch.allowWrite ? 1 : 0) : cur.allow_write;
    const nextProjectId =
      patch.projectId === null
        ? null
        : patch.projectId !== undefined && Number(patch.projectId) > 0
          ? Number(patch.projectId)
          : cur.project_id;

    this.db
      .update(agentSessions)
      .set({
        title: nextTitle,
        pinned: nextPinned,
        allow_write: nextAllowWrite,
        project_id: nextProjectId,
        updated_at: nowIso(),
      })
      .where(eq(agentSessions.id, id))
      .run();

    return this.getSessionRow(id);
  }

  deleteSession(id: number): { deleted: boolean } {
    this.getSessionRow(id);
    this.db.delete(agentSessions).where(eq(agentSessions.id, id)).run();
    return { deleted: true };
  }

  appendMessage(
    sessionId: number,
    msg: {
      role: 'user' | 'assistant';
      content: string;
      steps?: unknown[];
      rounds?: number;
      offline?: boolean;
      model?: string;
    },
  ): AgentMessageRow {
    const session = this.getSessionRow(sessionId);
    const ts = nowIso();
    const inserted = this.db
      .insert(agentMessages)
      .values({
        session_id: sessionId,
        role: msg.role,
        content: String(msg.content ?? ''),
        steps_json: JSON.stringify(msg.steps ?? []),
        rounds: Number(msg.rounds ?? 0),
        offline: msg.offline ? 1 : 0,
        model: String(msg.model ?? ''),
        created_at: ts,
      })
      .returning({ id: agentMessages.id })
      .get();

    // 首条用户提问自动命名会话，比全叫「新对话」更易回看
    const autoTitle =
      msg.role === 'user' && session.title === '新对话'
        ? String(msg.content ?? '').trim().replace(/\s+/g, ' ').slice(0, 28) || '新对话'
        : session.title;

    this.db
      .update(agentSessions)
      .set({ title: autoTitle, updated_at: ts })
      .where(eq(agentSessions.id, sessionId))
      .run();

    const row = this.db.select().from(agentMessages).where(eq(agentMessages.id, inserted!.id)).get()!;
    return {
      id: Number(row.id),
      session_id: Number(row.session_id),
      role: row.role === 'assistant' ? 'assistant' : 'user',
      content: String(row.content ?? ''),
      steps: parseJsonColumn<unknown[]>(row.steps_json, []),
      rounds: Number(row.rounds ?? 0),
      offline: Boolean(row.offline),
      model: String(row.model ?? ''),
      created_at: String(row.created_at ?? ''),
    };
  }
}
