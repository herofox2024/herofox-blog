import { ensureStatsSchema, getStats } from '../../_lib/stats';

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export async function onRequestGet(context: any) {
  const { env } = context;
  if (!env?.DB) return json({ error: '统计服务未配置数据库' }, 503);
  try {
    await ensureStatsSchema(env.DB);
    const stats = await getStats(env.DB, 14);
    return json(stats);
  } catch (e: any) {
    return json({ error: '读取统计失败：' + (e?.message || e) }, 500);
  }
}
