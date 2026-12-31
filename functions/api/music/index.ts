import {
  ValidationError,
  createPlaylist,
  ensureMusicSchema,
  getActivePlaylist,
  listPlaylists,
  toPublic,
  validatePlaylist,
} from '../../_lib/music';

/**
 * 读当前歌单。
 *
 * 不先跑 ensureMusicSchema：那条 DDL 在冷启动时要两次数据库往返，
 * 而表在绝大多数情况下早就建好了。先直接读，读失败（表不存在）再建表重试，
 * 前台每次打开页面都走的这条路径就能少两次往返。
 */
async function readActive(DB: D1Database) {
  try {
    return await getActivePlaylist(DB);
  } catch {
    await ensureMusicSchema(DB);
    return await getActivePlaylist(DB);
  }
}

// 公开接口：前台 MusicWidget 需要读当前歌单，允许跨域方便本地预览
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, x-admin-token',
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...CORS,
    },
  });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

function isAdmin(request: Request, env: any): boolean {
  const token = request.headers.get('x-admin-token') || '';
  return Boolean(env.ADMIN_TOKEN) && token === env.ADMIN_TOKEN;
}

/**
 * GET /api/music
 *   公开：返回当前播放的歌单（前台用）
 *   ?all=1 且带管理口令：返回全部歌单（后台用）
 */
export async function onRequestGet(context: any) {
  const { request, env } = context;
  if (!env?.DB) return json({ error: '音乐服务未配置数据库' }, 503);

  const url = new URL(request.url);
  const wantAll = url.searchParams.get('all') === '1';

  try {
    if (wantAll) {
      // 后台用，冷启动慢一点无所谓
      await ensureMusicSchema(env.DB);
      if (!isAdmin(request, env)) return json({ error: '未授权' }, 401);
      const playlists = await listPlaylists(env.DB);
      return json({
        playlists: playlists.map((p) => ({
          id: p.id,
          name: p.name,
          server: p.server,
          type: p.type,
          sourceId: p.source_id,
          isActive: p.is_active === 1,
          updatedAt: p.updated_at,
        })),
      });
    }

    const active = await readActive(env.DB);
    return json({ active: toPublic(active) });
  } catch (e: any) {
    return json({ error: '读取歌单失败：' + (e?.message || e) }, 500);
  }
}

/**
 * POST /api/music
 *   需管理口令：新增歌单
 *   body: { name, server, type, sourceId }
 */
export async function onRequestPost(context: any) {
  const { request, env } = context;
  if (!env?.DB) return json({ error: '音乐服务未配置数据库' }, 503);
  if (!isAdmin(request, env)) return json({ error: '未授权' }, 401);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ error: '请求格式不对' }, 400);
  }

  let input;
  try {
    input = validatePlaylist(body || {});
  } catch (e: any) {
    if (e instanceof ValidationError) return json({ error: e.message }, 400);
    throw e;
  }

  try {
    await ensureMusicSchema(env.DB);
    const created = await createPlaylist(env.DB, input);
    return json({
      playlist: {
        id: created.id,
        name: created.name,
        server: created.server,
        type: created.type,
        sourceId: created.source_id,
        isActive: created.is_active === 1,
        updatedAt: created.updated_at,
      },
    }, 201);
  } catch (e: any) {
    return json({ error: '保存失败：' + (e?.message || e) }, 500);
  }
}
