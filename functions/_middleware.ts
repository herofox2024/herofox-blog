// Pages Functions 中间件：记录页面访问（只统计 HTML 页面浏览，排除 API 与静态资源）
import { ensureStatsSchema, recordVisit } from './_lib/stats';

// 简单哈希：把 IP + UA + 日期 变成访客标识（不存原始 IP）
async function visitorId(request: Request, ip: string): Promise<string> {
  const ua = request.headers.get('user-agent') || '';
  const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const raw = `${ip}|${ua}|${day}`;
  const buf = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(raw)
  );
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 24);
}

function clientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return request.headers.get('x-real-ip') || '0.0.0.0';
}

/** 需要统计的页面路径：只记录真实页面（HTML），跳过 api / 静态资源 / 特殊路径 */
function isPage(pathname: string): boolean {
  if (!pathname.startsWith('/')) return false;
  if (pathname.startsWith('/api/')) return false;
  if (pathname.startsWith('/_astro/') || pathname.startsWith('/images/') || pathname.startsWith('/styles/')) return false;
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return false;
  if (pathname === '/favicon.svg' || pathname === '/robots.txt' || pathname === '/rss.xml' || pathname === '/sitemap-index.xml') return false;
  // 带扩展名的文件（.xml/.js/.css/.png/.webp/.svg/.ico/.webmanifest 等）不算页面
  if (/\.[a-z0-9]{2,12}$/i.test(pathname)) return false;
  return true;
}

export async function onRequest(context: any) {
  const { request, env, next } = context;
  const url = new URL(request.url);

  // 只有 GET 页面请求、且有数据库时才记录
  let shouldRecord = request.method === 'GET' && env?.DB && isPage(url.pathname);

  // 浏览器 prefetch / 自动化探测不计入
  if (shouldRecord) {
    const purpose = request.headers.get('purpose') || request.headers.get('sec-purpose') || '';
    if (purpose.toLowerCase().includes('prefetch')) shouldRecord = false;
    const ua = request.headers.get('user-agent') || '';
    if (/bot|crawler|spider|curl|wget|python-requests|headless/i.test(ua)) shouldRecord = false;
  }

  if (shouldRecord) {
    try {
      await ensureStatsSchema(env.DB);
      const vid = await visitorId(request, clientIp(request));
      // 同一天同一访客对同一路径只记一次浏览（去重，避免刷新刷量）
      // 按东八区取当天零点：先把时间戳加 8 小时取整到天、再减回来，
      // 避免「UTC 日期 + 时区偏移」叠加导致去重窗口错位
      const dayStart = Math.floor((Date.now() + 8 * 3600e3) / 86400e3) * 86400e3 - 8 * 3600e3;
      const exists = await env.DB.prepare(
        'SELECT 1 AS x FROM visits WHERE visitor = ? AND path = ? AND created_at >= ? LIMIT 1'
      ).bind(vid, url.pathname, dayStart).first();
      if (!exists) {
        await recordVisit(env.DB, url.pathname, vid, Date.now());
      }
    } catch (e) {
      // 统计失败绝不影响页面正常访问
    }
  }

  return next();
}
