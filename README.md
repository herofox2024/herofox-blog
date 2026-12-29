# Herofox Blog

用 [Astro](https://astro.build) 搭建的静态博客，部署在 Cloudflare Pages。

## 目录结构

```
├── src/
│   ├── content/blog/     文章（Markdown），新增文章直接往这里放
│   ├── layouts/          页面布局
│   ├── pages/            路由页面
│   ├── content.config.ts 文章字段定义
│   ├── consts.ts         站点标题、描述
│   └── utils.ts          文章/标签/归档的读取工具
├── public/               静态资源（favicon、全局样式）
├── functions/            Cloudflare Pages Functions（评论 / 统计 / 音乐歌单 API）
├── db/                   D1 数据库 schema
├── docs/                 操作手册
├── tools/                豆瓣导入、部署通知脚本
├── astro.config.mjs      站点地址与集成
└── package.json
```

## 常用命令

```bash
npm install        # 安装依赖
npm run dev        # 本地预览 http://localhost:4321
npm run build      # 构建到 dist/
npm run preview    # 预览构建产物
```

## 写一篇文章

> 完整的发布流程（含豆瓣导入、部署）见 [docs/发布文章流程.md](docs/发布文章流程.md)。
> 后台管理（评论、音乐歌单）见 [docs/后台管理.md](docs/后台管理.md)。

在 `src/content/blog/` 下新建 `.md` 文件：

```markdown
---
title: '文章标题'
description: '一句话描述，会显示在列表和 RSS 里'
pubDate: 2026-12-15
tags: ['标签一', '标签二']
---

正文……
```

保存后 `npm run dev` 即可在 `/blog/文件名` 看到。

## 部署（不依赖 GitHub）

```bash
npm run build
npx wrangler pages deploy dist --project-name=herofox-blog
```

第一次执行会打开浏览器登录 Cloudflare 授权。之后每次更新重复这两条命令即可。

## 后台管理

| 页面 | 地址 | 说明 |
|---|---|---|
| 评论管理 | `/admin/` | 查看、回复、删除评论 |
| 音乐歌单管理 | `/admin/music/` | 添加歌单、切换当前播放的歌单 |

两个页面都需要管理口令（环境变量 `ADMIN_TOKEN`）。
详细操作见 [docs/后台管理.md](docs/后台管理.md)。

音乐歌单存在 Cloudflare D1，**改歌单不需要重新部署**，后台保存后前台刷新即可生效。

## 上线前要改的地方

- `astro.config.mjs` 里的 `site`：改成你的真实域名
- `src/consts.ts`：站点标题、描述、作者名
- `src/pages/about.astro`：联系方式等占位内容
- `public/favicon.svg`：站点头像/图标

## 导入豆瓣书评（可选）

`tools/` 里有两个脚本，可以把豆瓣上写过的书评批量转成博客文章。

```bash
# 1. 抓取书评（换成自己的豆瓣 ID 或个性域名）
python tools/fetch_douban_reviews.py herofox -o tools/data/reviews_douban.json

# 2. 转成 Markdown 并下载正文配图
python tools/import_douban_reviews.py

# 3. 照常构建、部署
npm run build
npx wrangler pages deploy dist --project-name=herofox-blog
```

说明：

- 数据来自 `m.douban.com` 的 rexxar 移动端接口，**不需要登录、不需要 Cookie、不需要 API Key**，
  但必须带 `Referer: https://m.douban.com/mine/`。
- `fetch_douban_reviews.py` 支持断点续传：已有书评会跳过，可反复执行。
- `import_douban_reviews.py` 会把 `tools/data/reviews_douban.json` 转成
  `src/content/blog/<日期>-<书评ID>.md`，配图下载到 `public/images/reviews/*.webp`。
  已存在的文件会被覆盖，可用 `--dry-run` 预览、`--only <id>` 只处理指定书评。
- 每篇书评开头会自动加一段书籍信息（书名/作者/出版社/评分/豆瓣原文链接）。
- 标签默认给「推理」，其余按内容归入 `历史 / 工作 / 科幻 / 随笔`；
  需要调整就改 `import_douban_reviews.py` 顶部的 `OVERRIDE_TAGS`。

已知细节：

- 豆瓣图床对部分图片有反爬，同一 URL 在 `img9` 上可能返回 JS 挑战页，
  脚本会自动换 `img1/img2/img3` 重试，并校验返回内容确实是图片。
- 加粗/斜体/删除线统一输出原生 HTML（`<strong>`/`<em>`/`<del>`）而不是 `**`/`~~`：
  Astro 的 Markdown 解析器处理「加粗紧贴中文书名号《》」时会错误配对。
