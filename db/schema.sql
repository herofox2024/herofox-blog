-- 评论表（Cloudflare D1 / SQLite）
CREATE TABLE IF NOT EXISTS comments (
  id         TEXT PRIMARY KEY,
  path       TEXT NOT NULL,               -- 文章路径，如 /blog/2026-12-16-xxx
  nick       TEXT NOT NULL,               -- 昵称
  email      TEXT,                        -- 邮箱（不公开，仅用于头像哈希）
  site       TEXT,                        -- 个人站点（可空）
  content    TEXT NOT NULL,               -- 评论内容（纯文本，前端转义）
  parent_id  TEXT,                        -- 父评论 id，支持一层回复
  ip         TEXT,                        -- 访客 IP，用于限频
  ua         TEXT,                        -- User-Agent
  created_at INTEGER NOT NULL,            -- Unix 毫秒
  visible    INTEGER NOT NULL DEFAULT 1,   -- 1=显示，0=已删除
  is_admin   INTEGER NOT NULL DEFAULT 0    -- 1=站长回复
);

CREATE INDEX IF NOT EXISTS idx_comments_path ON comments(path, created_at);
CREATE INDEX IF NOT EXISTS idx_comments_ip ON comments(ip, created_at);
