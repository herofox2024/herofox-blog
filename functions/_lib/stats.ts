// 访问统计存储（Cloudflare D1）
export interface VisitRow {
  path: string;
  visitor: string;
  created_at: number;
}

// 模块级缓存：同一 isolate 内只执行一次建表
let schemaPromise: Promise<unknown> | null = null;
export function ensureStatsSchema(DB: D1Database): Promise<unknown> {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await DB.prepare(
        `CREATE TABLE IF NOT EXISTS visits (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          path TEXT NOT NULL,
          visitor TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )`
      ).run();
      await DB.prepare('CREATE INDEX IF NOT EXISTS idx_visits_time ON visits(created_at)').run();
      await DB.prepare('CREATE INDEX IF NOT EXISTS idx_visits_path ON visits(path, created_at)').run();
      await DB.prepare('CREATE INDEX IF NOT EXISTS idx_visits_visitor ON visits(visitor)').run();
    })().catch((e) => {
      schemaPromise = null;
      throw e;
    });
  }
  return schemaPromise;
}

export async function recordVisit(DB: D1Database, path: string, visitor: string, now: number) {
  await DB.prepare('INSERT INTO visits (path, visitor, created_at) VALUES (?, ?, ?)')
    .bind(path, visitor, now)
    .run();
}

/** 获取汇总数据：总览 + 最近 N 天每日 PV */
export async function getStats(DB: D1Database, days = 14) {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  // 按东八区切日（国内站点）
  const tzOffset = 8 * 60 * 60 * 1000;

  const [totals, unique] = await Promise.all([
    DB.prepare('SELECT COUNT(*) AS n FROM visits').first<{ n: number }>(),
    DB.prepare('SELECT COUNT(DISTINCT visitor) AS n FROM visits').first<{ n: number }>(),
  ]);

  // 每日桶
  const buckets: Record<string, { date: string; views: number; visitors: Set<string> }> = {};
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now - i * dayMs + tzOffset);
    const key = d.toISOString().slice(0, 10);
    buckets[key] = { date: key, views: 0, visitors: new Set() };
  }
  const visitorRows = await DB.prepare(
    'SELECT visitor, created_at FROM visits WHERE created_at >= ?'
  ).bind(now - days * dayMs).all<{ visitor: string; created_at: number }>();
  for (const r of visitorRows.results || []) {
    const d = new Date(r.created_at + tzOffset);
    const key = d.toISOString().slice(0, 10);
    if (buckets[key]) {
      buckets[key].views++;
      buckets[key].visitors.add(r.visitor);
    }
  }

  const todayKey = new Date(now + tzOffset).toISOString().slice(0, 10);
  const today = buckets[todayKey] || { views: 0, visitors: new Set<string>() };

  return {
    totalViews: Number(totals?.n || 0),
    totalVisitors: Number(unique?.n || 0),
    todayViews: today.views,
    todayVisitors: today.visitors.size,
    days: Object.values(buckets).map((b) => ({
      date: b.date,
      views: b.views,
      visitors: b.visitors.size,
    })),
  };
}
