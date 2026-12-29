import {
  ValidationError,
  deletePlaylist,
  ensureMusicSchema,
  updatePlaylist,
} from '../../_lib/music';

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function isAdmin(request: Request, env: any): boolean {
  const token = request.headers.get('x-admin-token') || '';
  return Boolean(env.ADMIN_TOKEN) && token === env.ADMIN_TOKEN;
}

/**
 * PUT /api/music/:id
 *   需管理口令。可改 name / server / type / sourceId，也可只传 { active: true } 切换当前歌单。
 */
export async function onRequestPut(context: any) {
  const { request, env, params } = context;
  if (!env?.DB) return json({ error: '音乐服务未配置数据库' }, 503);
  if (!isAdmin(request, env)) return json({ error: '未授权' }, 401);

  const id = String(params?.id || '');
  if (!id) return json({ error: '缺少歌单 id' }, 400);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ error: '请求格式不对' }, 400);
  }

  const patch: {
    name?: string;
    server?: string;
    type?: string;
    sourceId?: string;
    active?: boolean;
  } = {};

  // 只切换当前歌单时，不需要校验其它字段
  if (body?.active === true) patch.active = true;

  const hasFields = body?.name !== undefined || body?.server !== undefined ||
    body?.type !== undefined || body?.sourceId !== undefined;

  if (hasFields) {
    try {
      const name = String(body.name ?? '').trim();
      const server = String(body.server ?? '').trim().toLowerCase();
      const type = String(body.type ?? 'playlist').trim().toLowerCase();
      const sourceId = String(body.sourceId ?? '').trim().replace(/\s+/g, '');

      if (body.name !== undefined) {
        if (!name) throw new ValidationError('请填写歌单名称');
        if (name.length > 40) throw new ValidationError('歌单名称最多 40 字');
        patch.name = name;
      }
      if (body.server !== undefined) {
        if (!['netease', 'tencent', 'kugou', 'xiami', 'baidu'].includes(server)) {
          throw new ValidationError('不支持的平台：' + server);
        }
        patch.server = server;
      }
      if (body.type !== undefined) {
        if (!['playlist', 'song', 'album', 'artist'].includes(type)) {
          throw new ValidationError('不支持的资源类型：' + type);
        }
        patch.type = type;
      }
      if (body.sourceId !== undefined) {
        if (!sourceId) throw new ValidationError('请填写歌单 ID');
        if (sourceId.length > 64) throw new ValidationError('歌单 ID 过长');
        if (!/^[A-Za-z0-9]+$/.test(sourceId)) throw new ValidationError('歌单 ID 只能是字母和数字');
        patch.sourceId = sourceId;
      }
    } catch (e: any) {
      if (e instanceof ValidationError) return json({ error: e.message }, 400);
      throw e;
    }
  }

  if (!patch.active && !hasFields) {
    return json({ error: '没有要修改的内容' }, 400);
  }

  try {
    await ensureMusicSchema(env.DB);
    const updated = await updatePlaylist(env.DB, id, patch);
    if (!updated) return json({ error: '歌单不存在' }, 404);
    return json({
      playlist: {
        id: updated.id,
        name: updated.name,
        server: updated.server,
        type: updated.type,
        sourceId: updated.source_id,
        isActive: updated.is_active === 1,
        updatedAt: updated.updated_at,
      },
    });
  } catch (e: any) {
    return json({ error: '保存失败：' + (e?.message || e) }, 500);
  }
}

/**
 * DELETE /api/music/:id
 *   需管理口令。删掉当前歌单时会自动把最早创建的顶上。
 */
export async function onRequestDelete(context: any) {
  const { request, env, params } = context;
  if (!env?.DB) return json({ error: '音乐服务未配置数据库' }, 503);
  if (!isAdmin(request, env)) return json({ error: '未授权' }, 401);

  const id = String(params?.id || '');
  if (!id) return json({ error: '缺少歌单 id' }, 400);

  try {
    await ensureMusicSchema(env.DB);
    const ok = await deletePlaylist(env.DB, id);
    return json({ ok });
  } catch (e: any) {
    return json({ error: '删除失败：' + (e?.message || e) }, 500);
  }
}