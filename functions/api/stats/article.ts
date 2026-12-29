import { ensureStatsSchema } from '../../_lib/stats';

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

/**
 * GET /api/stats/article?path=/blog/2026-12-24-essay04
 * 返回单篇文章的浏览量（PV / UV）。
 */
export async function onRequestGet(context: any) {
  const { request, env } = context;
  if (!env?.DB) return json({ error: '统计服务未配置数据库' }, 503);

  const path = new URL(request.url).searchParams.get('path') ?? '';
  if (!path.startsWith('/') || path.length > 200) {
    return json({ error: '缺少 path 参数' }, 400);
  }

  try {
    await ensureStatsSchema(env.DB);
    const row = await env.DB.prepare(
      'SELECT COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM visits WHERE path = ?'
    ).bind(path).first<{ views: number; visitors: number }>();

    return json({
      path,
      views: Number(row?.views ?? 0),
      visitors: Number(row?.visitors ?? 0),
    });
  } catch (e: any) {
    return json({ error: '读取浏览量失败：' + (e?.message || e) }, 500);
  }
}