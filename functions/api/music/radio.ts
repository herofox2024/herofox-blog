/**
 * 网易云「播客 / 电台」节目代理
 *
 * 为什么需要它：
 *   1. Meting 只认 song / playlist / album / artist，把电台 ID 当歌单传会返回
 *      {"error": ...}，当 url 传返回空。电台得走网易云自己的接口。
 *   2. 网易云不给 CORS 头，浏览器直接 fetch 会被拦（实测 Failed to fetch）。
 *      所以必须在服务端拉，再带 CORS 头回给前端。
 *
 *   （音频本身反而不用代理：<audio> 不带 crossOrigin 时可以直接播
 *     music.163.com 的地址；一旦带 crossOrigin 就会被 CORS 拦掉。）
 *
 * 用法：
 *   GET /api/music/radio?id=1481621998&limit=10
 *     id     电台 ID，取 music.163.com/radio?id=xxx 里的数字
 *     limit  取最近几期，默认 10，最大 50
 *
 * 返回：和 Meting 一模一样的数组，前端不用改解析逻辑
 *   [{ id, name, artist, album, url, pic, lrc }, ...]
 */

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-allow-headers': 'content-type',
};

const NETEASE_PROGRAM_API = 'https://music.163.com/api/dj/program/byradio';

/** 音频走网易云自己的中转，302 到 CDN，每次都现取，不会过期 */
function audioUrl(songId: string | number): string {
  return `https://music.163.com/song/media/outer/url?id=${songId}.mp3`;
}

/** 边缘缓存时间（秒） */
const CACHE_TTL = 600;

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

interface RadioProgram {
  id?: number;
  name?: string;
  coverUrl?: string;
  dj?: { nickname?: string };
  mainSong?: { id?: number; name?: string };
  radio?: { name?: string; picUrl?: string; desc?: string };
}

interface Track {
  id: string;
  name: string;
  artist: string;
  album: string;
  url: string;
  pic: string;
  lrc: string;
}

/** Workers 里 caches 是全局对象，TS 类型不一定带，做一层安全取值 */
function edgeCache(): Cache | null {
  const c = (globalThis as any).caches;
  return c && c.default ? (c.default as Cache) : null;
}

export async function onRequestGet(context: any) {
  const url = new URL(context.request.url);
  const id = (url.searchParams.get('id') || '').trim();
  const parsedLimit = parseInt(url.searchParams.get('limit') || '10', 10);
  const limit = Math.min(Math.max(Number.isFinite(parsedLimit) ? parsedLimit : 10, 1), 50);

  if (!/^\d{1,20}$/.test(id)) {
    return json({ error: '电台 ID 不合法，应该是纯数字' }, 400);
  }

  const cache = edgeCache();
  const cacheKey = new Request(
    `${NETEASE_PROGRAM_API}?radioId=${id}&limit=${limit}&v=1`,
    { method: 'GET' }
  );

  /* ---------- 命中缓存直接返回 ---------- */
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const body = await hit.text();
      return new Response(body, {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': `public, max-age=${CACHE_TTL}`,
          'x-music-cache': 'hit',
          ...CORS,
        },
      });
    }
  }

  /* ---------- 服务端拉网易云 ---------- */
  let payload: any;
  try {
    const upstream = await fetch(
      `${NETEASE_PROGRAM_API}?radioId=${encodeURIComponent(id)}&limit=${limit}&offset=0&asc=false`,
      {
        headers: {
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          referer: 'https://music.163.com/',
        },
      }
    );
    if (!upstream.ok) throw new Error('上游 HTTP ' + upstream.status);
    payload = await upstream.json();
  } catch (e: any) {
    return json({ error: '拉取电台节目失败：' + (e?.message || e) }, 502);
  }

  if (payload?.code !== 200 || !Array.isArray(payload.programs)) {
    return json(
      { error: '电台节目读取失败（code=' + (payload?.code ?? '?') + '）' },
      502
    );
  }

  /* ---------- 转成 Meting 的格式 ---------- */
  const tracks: Track[] = (payload.programs as RadioProgram[])
    .map((p) => {
      const songId = p.mainSong?.id;
      const name = (p.name || p.mainSong?.name || '').trim();
      if (!songId || !name) return null;
      const radio = p.radio || {};
      return {
        id: 'radio-' + p.id,
        name,
        // 主播昵称；拿不到就退回播客名
        artist: p.dj?.nickname || radio.name || '播客',
        album: radio.name || '',
        url: audioUrl(songId),
        pic: p.coverUrl || radio.picUrl || '',
        // 播客没有歌词
        lrc: '',
      };
    })
    .filter((t): t is Track => t !== null);

  if (!tracks.length) {
    return json({ error: '这个电台没有可播放的节目' }, 404);
  }

  const body = JSON.stringify(tracks);
  const response = new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${CACHE_TTL}`,
      'x-music-cache': 'miss',
      ...CORS,
    },
  });

  /* ---------- 写进边缘缓存（写失败不影响本次返回） ---------- */
  if (cache) {
    try {
      await cache.put(
        cacheKey,
        new Response(body, {
          headers: { 'content-type': 'application/json; charset=utf-8' },
        })
      );
    } catch {
      /* 忽略 */
    }
  }

  return response;
}
