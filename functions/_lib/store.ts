// 评论存储层（Cloudflare Pages Functions 内部模块，以下划线开头不会被当成路由）
export interface CommentRow {
  id: string;
  path: string;
  nick: string;
  email: string | null;
  site: string | null;
  content: string;
  parent_id: string | null;
  ip: string | null;
  created_at: number;
  is_admin: number;
}

export interface CommentInput {
  path: string;
  nick: string;
  email?: string;
  site?: string;
  content: string;
  parentId?: string;
  /** 是否以站长身份发表（仅服务端校验通过管理口令后才生效） */
  isAdmin?: boolean;
}

export class ValidationError extends Error {}

// 首次访问时自动建表（幂等），避免依赖部署流程先手动执行 schema.sql
let schemaPromise: Promise<unknown> | null = null;
export function ensureSchema(DB: D1Database): Promise<unknown> {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await DB.prepare(`CREATE TABLE IF NOT EXISTS comments (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL,
        nick TEXT NOT NULL,
        email TEXT,
        site TEXT,
        content TEXT NOT NULL,
        parent_id TEXT,
        ip TEXT,
        ua TEXT,
        created_at INTEGER NOT NULL,
        visible INTEGER NOT NULL DEFAULT 1
      )`).run();
      await DB.prepare(
        'CREATE INDEX IF NOT EXISTS idx_comments_path ON comments(path, created_at)'
      ).run();
      await DB.prepare(
        'CREATE INDEX IF NOT EXISTS idx_comments_ip ON comments(ip, created_at)'
      ).run();
      // 兼容已有旧库：补 is_admin 列（已存在则忽略报错）
      await DB.prepare(
        'ALTER TABLE comments ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0'
      ).run().catch(() => undefined);
    })();
  }
  return schemaPromise;
}

export function validate(input: CommentInput): CommentInput {
  const path = String(input.path || '').trim();
  const nick = String(input.nick || '').trim();
  const content = String(input.content || '').trim();
  const email = String(input.email || '').trim();
  const site = String(input.site || '').trim();
  const parentId = String(input.parentId || '').trim();

  if (!path.startsWith('/')) throw new ValidationError('path 不合法');
  if (path.length > 200) throw new ValidationError('path 过长');
  if (!nick) throw new ValidationError('请填写昵称');
  if (nick.length > 30) throw new ValidationError('昵称最多 30 字');
  if (!content) throw new ValidationError('请填写评论内容');
  if (content.length > 2000) throw new ValidationError('评论最多 2000 字');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError('邮箱格式不对');
  if (email && email.length > 100) throw new ValidationError('邮箱过长');
  if (site && site.length > 200) throw new ValidationError('站点地址过长');
  if (parentId && parentId.length > 64) throw new ValidationError('回复目标不存在');

  return {
    path, nick, email, site, content,
    parentId: parentId || undefined,
    isAdmin: input.isAdmin === true,
  };
}

export async function listByPath(DB: D1Database, path: string): Promise<CommentRow[]> {
  const { results } = await DB.prepare(
    'SELECT * FROM comments WHERE path = ? AND visible = 1 ORDER BY created_at ASC'
  ).bind(path).all();
  return (results || []) as unknown as CommentRow[];
}

export async function listAll(DB: D1Database, limit = 500): Promise<CommentRow[]> {
  const { results } = await DB.prepare(
    'SELECT * FROM comments WHERE visible = 1 ORDER BY created_at DESC LIMIT ?'
  ).bind(limit).all();
  return (results || []) as unknown as CommentRow[];
}

export async function insertComment(
  DB: D1Database,
  input: CommentInput,
  ip: string,
  ua: string,
  isAdmin = false
): Promise<CommentRow> {
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const now = Date.now();
  await DB.prepare(
    `INSERT INTO comments (id, path, nick, email, site, content, parent_id, ip, ua, created_at, visible, is_admin)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).bind(
    id, input.path, input.nick, input.email || null, input.site || null,
    input.content, input.parentId || null, ip, ua.slice(0, 300), now,
    isAdmin ? 1 : 0
  ).run();
  return {
    id, path: input.path, nick: input.nick, email: input.email || null,
    site: input.site || null, content: input.content,
    parent_id: input.parentId || null, ip, created_at: now,
    is_admin: isAdmin ? 1 : 0,
  };
}

export async function deleteComment(DB: D1Database, id: string): Promise<boolean> {
  const res = await DB.prepare(
    'UPDATE comments SET visible = 0 WHERE id = ? AND visible = 1'
  ).bind(id).run();
  return (res.meta?.changes ?? 0) > 0;
}

/** 同一 IP 最近一次评论距现在多少毫秒，没有则返回 Infinity */
export async function lastCommentAgeMs(DB: D1Database, ip: string): Promise<number> {
  const { results } = await DB.prepare(
    'SELECT MAX(created_at) AS last FROM comments WHERE ip = ?'
  ).bind(ip).all();
  const last = (results?.[0] as { last?: number } | undefined)?.last;
  return last ? Date.now() - last : Infinity;
}
