import { deleteComment, ensureSchema } from '../../_lib/store';

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function onRequestDelete(context: any) {
  const { request, env, params } = context;
  if (!env?.DB) return json({ error: '评论服务未配置数据库' }, 503);
  const token = request.headers.get('x-admin-token') || '';
  if (!env.ADMIN_TOKEN || token !== env.ADMIN_TOKEN) {
    return json({ error: '未授权' }, 401);
  }
  const id = String(params?.id || '');
  if (!id) return json({ error: '缺少评论 id' }, 400);
  try {
    await ensureSchema(env.DB);
    const ok = await deleteComment(env.DB, id);
    return json({ ok });
  } catch (e: any) {
    return json({ error: '删除失败：' + (e?.message || e) }, 500);
  }
}
