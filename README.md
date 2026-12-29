# Herofox Blog

一个用 [Astro](https://astro.build) 构建的个人博客，部署在 [Cloudflare Pages](https://pages.cloudflare.com)。

线上地址：**https://herofox-blog.pages.dev**

---

## 功能

| 模块 | 说明 |
|---|---|
| **文章系统** | Markdown 写作，支持标签、归档、RSS、Sitemap |
| **三栏布局** | 左（个人资料 + 公告）中（内容）右（音乐 + 统计 + 标签），全站统一 |
| **文章目录** | 构建期生成，不依赖 JS，滚动高亮当前章节 |
| **全站搜索** | Pagefind 构建期建索引，点开才加载，零后端 |
| **图片灯箱** | 点图放大，支持左右切换、滚轮缩放、移动端手势 |
| **音乐播放器** | Meting API + 网易云歌单，后台可视化切换 |
| **剧透卡** | 反白遮罩封存正文，点击后逐字显现 |
| **评论系统** | 自建，存在 Cloudflare D1，带管理后台 |
| **访问统计** | 自建 PV/UV 统计，存在 D1，不依赖第三方 |
| **无刷新跳转** | Swup 实现，翻页不白屏 |
| **深色模式** | 跟随系统，可手动切换 |
| **阅读设置** | 字号 / 行高 / 宽度三档可调，记住偏好 |
| **移动端适配** | 抽屉式导航，三栏自动收单栏 |

---

## 技术栈

- **Astro 7** — 静态站点生成
- **Cloudflare Pages** — 托管 + Functions
- **Cloudflare D1** — SQLite 数据库（评论、统计、歌单）
- **Pagefind** — 全文搜索
- **Swup** — 页面过渡
- **Fancybox** — 图片灯箱
- **原生 CSS** — Material Design 3 风格，oklch 色彩空间

---

## 目录结构

```
herofox-blog/
├── src/
│   ├── components/        可复用组件（布局、播放器、搜索、灯箱…）
│   ├── content/blog/      文章（Markdown）
│   ├── config/            配置（音乐歌单）
│   ├── data/              数据（动态、友链）
│   ├── layouts/           页面布局
│   ├── pages/             路由页面
│   ├── scripts/           前端脚本
│   ├── consts.ts          站点常量
│   └── utils.ts           工具函数
├── public/
│   ├── images/            图片
│   ├── fonts/             字体
│   └── styles/            全局样式
├── functions/             Cloudflare Pages Functions
│   ├── api/comments/      评论 API
│   ├── api/stats/         统计 API
│   ├── api/music/         歌单 API
│   └── _lib/              存储层
├── db/                    D1 建表 SQL
├── docs/                  操作手册
├── tools/                 豆瓣导入、发布脚本
├── astro.config.mjs
├── package.json
└── README.md
```

---

## 快速开始

### 环境要求

- Node.js **≥ 22.23.4**
- npm ≥ 9.6.5

### 安装依赖

```bash
npm install
```

### 本地开发

```bash
npm run dev
```

打开 http://localhost:4321

### 构建

```bash
npm run build
```

产物在 `dist/`，同时会自动生成 Pagefind 搜索索引。

---

## 部署

**方式一：GitHub Actions 自动部署**（推荐）

推送到 `main` 分支自动构建并部署，无需本地操作。配置步骤见
[docs/GitHub-Actions-自动部署.md](docs/GitHub-Actions-自动部署.md)。

**方式二：本地手动部署**

```bash
npm run build
npx wrangler pages deploy dist --project-name=herofox-blog --branch=production
```

第一次执行会打开浏览器登录 Cloudflare 授权。

> `--branch=production` 不能省：这个项目的生产分支叫 `production`。
> 不加的话 wrangler 会取当前 git 分支名（`main`），部署进 Preview 环境，线上不会更新。

**方式三：一键脚本**（构建 + 部署 + 邮件通知）

```bash
python tools/publish.py --title "文章标题" --path "/blog/xxx"
```

---

## 后台管理

| 页面 | 地址 | 功能 |
|---|---|---|
| 评论管理 | `/admin/` | 查看、回复、删除评论 |
| 歌单管理 | `/admin/music/` | 添加歌单、切换当前播放 |

两个页面都需要管理口令（环境变量 `ADMIN_TOKEN`）。

详细操作见 [docs/后台管理.md](docs/后台管理.md)。

---

## 文档

| 文档 | 内容 |
|---|---|
| [发布文章流程](docs/发布文章流程.md) | 自己写文章 / 豆瓣导入 / 部署流程 |
| [后台管理](docs/后台管理.md) | 评论管理、歌单管理、接口一览 |
| [迁移到另一台电脑](docs/迁移到另一台电脑.md) | 换电脑的完整步骤 |
| [GitHub Actions 自动部署](docs/GitHub-Actions-自动部署.md) | CI/CD 配置、Token 申请、排查 |

---

## 环境变量

项目根目录需要 `.env`（**不要提交到仓库**）：

```ini
# SMTP 邮件通知
BLOG_SMTP_HOST=smtp.qq.com
BLOG_SMTP_PORT=465
BLOG_SMTP_USER=你的邮箱
BLOG_SMTP_PASS=邮箱授权码
BLOG_NOTIFY_TO=接收通知的邮箱
```

Cloudflare 控制台还需要配置：

| 变量 | 说明 |
|---|---|
| `ADMIN_TOKEN` | 后台管理口令 |
| `DB` | D1 数据库绑定 |

---

## 换电脑

```bash
git clone git@github.com:herofox2024/herofox-blog.git
cd herofox-blog
npm install
# 把 .env 从旧电脑拷过来
npx wrangler login
```

数据（文章、评论、统计、歌单）都在 Cloudflare D1，跟着账号走，不用搬。

详细步骤见 [docs/迁移到另一台电脑.md](docs/迁移到另一台电脑.md)。

---

## 说明

- 文章数据在 `src/content/blog/`，新增 `.md` 文件即可
- 图片放 `public/images/`，正文用 `![描述](/images/xxx.webp)` 引用
- 豆瓣书评可用 `tools/fetch_douban_reviews.py` + `tools/import_douban_reviews.py` 批量导入
- 多电脑协作时，发布前先跑 `python tools/sync_articles.py` 同步线上文章

---

## 许可证

MIT
