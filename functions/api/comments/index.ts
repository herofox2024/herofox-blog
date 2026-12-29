import {
  ValidationError,
  insertComment,
  lastCommentAgeMs,
  listByPath,
  validate,
} from '../../_lib/store';
import { ensureSchema } from '../../_lib/store';

// 公开接口：允许跨域，方便本地预览（localhost）直接读写线上评论
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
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

function clientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return request.headers.get('x-real-ip') || '0.0.0.0';
}

export async function onRequestGet(context: any) {
  const { request, env } = context;
  if (!env?.DB) return json({ error: '评论服务未配置数据库' }, 503);
  const path = new URL(request.url).searchParams.get('path') ?? '';
  if (!path.startsWith('/')) return json({ error: '缺少 path 参数' }, 400);
  try {
    await ensureSchema(env.DB);
    const comments = await listByPath(env.DB, path);
    return json({ comments });
  } catch (e: any) {
    return json({ error: '读取评论失败：' + (e?.message || e) }, 500);
  }
}

export async function onRequestPost(context: any) {
  const { request, env } = context;
  if (!env?.DB) return json({ error: '评论服务未配置数据库' }, 503);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ error: '请求格式不对' }, 400);
  }

  let input;
  try {
    input = validate(body || {});
  } catch (e: any) {
    if (e instanceof ValidationError) return json({ error: e.message }, 400);
    throw e;
  }

  const ip = clientIp(request);
  try {
    await ensureSchema(env.DB);
    // 只有携带正确管理口令，才允许以站长身份发表
    const token = request.headers.get('x-admin-token') || '';
    const isAdmin = Boolean(env.ADMIN_TOKEN) && token === env.ADMIN_TOKEN;
    // 限频只对普通访客生效，站长回复不受限制
    if (!isAdmin) {
      const age = await lastCommentAgeMs(env.DB, ip);
      if (age < 30_000) {
        return json({ error: `发表太频繁，请 ${Math.ceil((30_000 - age) / 1000)} 秒后再试` }, 429);
      }
    }
    const comment = await insertComment(
      env.DB,
      input,
      ip,
      request.headers.get('user-agent') || '',
      isAdmin
    );
    return json({ comment }, 201);
  } catch (e: any) {
    return json({ error: '发表失败：' + (e?.message || e) }, 500);
  }
}
