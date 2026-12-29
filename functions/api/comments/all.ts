import { ensureSchema, listAll } from '../../_lib/store';

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function onRequestGet(context: any) {
  const { request, env } = context;
  if (!env?.DB) return json({ error: '评论服务未配置数据库' }, 503);
  const token = request.headers.get('x-admin-token') || '';
  if (!env.ADMIN_TOKEN || token !== env.ADMIN_TOKEN) {
    return json({ error: '未授权' }, 401);
  }
  try {
    await ensureSchema(env.DB);
    const comments = await listAll(env.DB);
    return json({ comments });
  } catch (e: any) {
    return json({ error: '读取失败：' + (e?.message || e) }, 500);
  }
}
