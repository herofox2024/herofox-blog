// 音乐歌单存储层（Cloudflare Pages Functions 内部模块，以下划线开头不会被当成路由）
//
// 表结构：music_playlists
//   is_active = 1 的那条是当前前台播放的歌单；同一时刻只有一条。

export interface MusicPlaylistRow {
  id: string;
  name: string;
  server: string;
  type: string;
  source_id: string;
  is_active: number;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

export interface MusicPlaylistInput {
  name: string;
  server: string;
  type: string;
  sourceId: string;
}

export class ValidationError extends Error {}

export const SERVERS = ['netease', 'tencent', 'kugou', 'xiami', 'baidu'];
/** 资源类型。radio 是播客 / 电台，由 /api/music/radio 单独代理（Meting 不支持） */
export const TYPES = ['playlist', 'song', 'album', 'artist', 'radio'];

// 首次访问时自动建表（幂等），避免依赖部署流程先手动执行 schema.sql
let schemaPromise: Promise<unknown> | null = null;

export function ensureMusicSchema(DB: D1Database): Promise<unknown> {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await DB.prepare(`CREATE TABLE IF NOT EXISTS music_playlists (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        server     TEXT NOT NULL,
        type       TEXT NOT NULL DEFAULT 'playlist',
        source_id  TEXT NOT NULL,
        is_active  INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`).run();
      await DB.prepare(
        'CREATE INDEX IF NOT EXISTS idx_music_active ON music_playlists(is_active, sort_order)'
      ).run();
    })().catch((err) => {
      // 失败时把缓存的 Promise 清掉，下次调用会重新尝试
      //（否则这个 isolate 会在原地一直用拒绝态）
      schemaPromise = null;
      throw err;
    });
  }
  return schemaPromise;
}

export function validatePlaylist(input: any): MusicPlaylistInput {
  const name = String(input?.name ?? '').trim();
  const server = String(input?.server ?? '').trim().toLowerCase();
  const type = String(input?.type ?? 'playlist').trim().toLowerCase();
  // 允许粘纯数字 ID，也允许带空格
  const sourceId = String(input?.sourceId ?? input?.source_id ?? '').trim().replace(/\s+/g, '');

  if (!name) throw new ValidationError('请填写歌单名称');
  if (name.length > 40) throw new ValidationError('歌单名称最多 40 字');
  if (!SERVERS.includes(server)) throw new ValidationError('不支持的平台：' + server);
  if (!TYPES.includes(type)) throw new ValidationError('不支持的资源类型：' + type);
  if (!sourceId) throw new ValidationError('请填写歌单 ID');
  if (sourceId.length > 64) throw new ValidationError('歌单 ID 过长');
  if (!/^[A-Za-z0-9]+$/.test(sourceId)) throw new ValidationError('歌单 ID 只能是字母和数字');

  return { name, server, type, sourceId };
}

export async function listPlaylists(DB: D1Database): Promise<MusicPlaylistRow[]> {
  const { results } = await DB.prepare(
    'SELECT * FROM music_playlists ORDER BY is_active DESC, sort_order ASC, created_at ASC'
  ).all();
  return (results || []) as unknown as MusicPlaylistRow[];
}

export async function getActivePlaylist(DB: D1Database): Promise<MusicPlaylistRow | null> {
  const row = await DB.prepare(
    'SELECT * FROM music_playlists WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC LIMIT 1'
  ).first();
  return (row as unknown as MusicPlaylistRow) || null;
}

export async function getPlaylist(DB: D1Database, id: string): Promise<MusicPlaylistRow | null> {
  const row = await DB.prepare('SELECT * FROM music_playlists WHERE id = ? LIMIT 1')
    .bind(id).first();
  return (row as unknown as MusicPlaylistRow) || null;
}

export async function countPlaylists(DB: D1Database): Promise<number> {
  const row = await DB.prepare('SELECT COUNT(*) AS n FROM music_playlists').first();
  return Number((row as { n?: number } | null)?.n ?? 0);
}

export async function createPlaylist(
  DB: D1Database,
  input: MusicPlaylistInput
): Promise<MusicPlaylistRow> {
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const now = Date.now();
  // 第一首歌单自动设为当前播放
  const isFirst = (await countPlaylists(DB)) === 0;
  const maxOrder = await DB.prepare(
    'SELECT COALESCE(MAX(sort_order), 0) AS m FROM music_playlists'
  ).first();
  const sortOrder = Number((maxOrder as { m?: number } | null)?.m ?? 0) + 1;

  await DB.prepare(
    `INSERT INTO music_playlists
       (id, name, server, type, source_id, is_active, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id, input.name, input.server, input.type, input.sourceId,
    isFirst ? 1 : 0, sortOrder, now, now
  ).run();

  return {
    id, name: input.name, server: input.server, type: input.type,
    source_id: input.sourceId, is_active: isFirst ? 1 : 0,
    sort_order: sortOrder, created_at: now, updated_at: now,
  };
}

/** 只把传入的字段更新；active=true 时会先清掉其它歌单的激活状态 */
export async function updatePlaylist(
  DB: D1Database,
  id: string,
  patch: {
    name?: string;
    server?: string;
    type?: string;
    sourceId?: string;
    active?: boolean;
  }
): Promise<MusicPlaylistRow | null> {
  const current = await getPlaylist(DB, id);
  if (!current) return null;

  const name = patch.name ?? current.name;
  const server = patch.server ?? current.server;
  const type = patch.type ?? current.type;
  const sourceId = patch.sourceId ?? current.source_id;
  const now = Date.now();

  if (patch.active === true) {
    // 同一事务语义：先全部取消，再激活目标
    await DB.batch([
      DB.prepare('UPDATE music_playlists SET is_active = 0 WHERE is_active = 1'),
      DB.prepare('UPDATE music_playlists SET name = ?, server = ?, type = ?, source_id = ?, is_active = 1, updated_at = ? WHERE id = ?')
        .bind(name, server, type, sourceId, now, id),
    ]);
  } else {
    await DB.prepare(
      'UPDATE music_playlists SET name = ?, server = ?, type = ?, source_id = ?, updated_at = ? WHERE id = ?'
    ).bind(name, server, type, sourceId, now, id).run();
  }

  return getPlaylist(DB, id);
}

export async function deletePlaylist(DB: D1Database, id: string): Promise<boolean> {
  const wasActive = await getPlaylist(DB, id);
  const res = await DB.prepare('DELETE FROM music_playlists WHERE id = ?').bind(id).run();
  const removed = (res.meta?.changes ?? 0) > 0;

  // 删掉的是当前播放的歌单时，自动把最早创建的顶上
  if (removed && wasActive?.is_active === 1) {
    const next = await DB.prepare(
      'SELECT id FROM music_playlists ORDER BY sort_order ASC, created_at ASC LIMIT 1'
    ).first();
    if (next) {
      await DB.prepare('UPDATE music_playlists SET is_active = 1 WHERE id = ?')
        .bind((next as { id: string }).id).run();
    }
  }
  return removed;
}

/** 前台只需要这几个字段，避免把时间戳等内部字段暴露出去 */
export function toPublic(row: MusicPlaylistRow | null) {
  if (!row) return null;
  return {
    name: row.name,
    server: row.server,
    type: row.type,
    sourceId: row.source_id,
  };
}
