---
title: '把博客部署到 Cloudflare Pages（不依赖 GitHub）'
description: 'GitHub 访问不稳定时的部署方案：用 Wrangler CLI 直接上传构建产物。'
pubDate: 2026-12-05
tags: ['技术']
---

Cloudflare Pages 官方推荐的方式是连接 GitHub 仓库自动构建。如果 GitHub 访问不稳定，可以用官方提供的另一条路：**用 Wrangler CLI 直接上传构建产物**。

## 准备工作

1. 注册一个免费的 [Cloudflare 账号](https://dash.cloudflare.com/sign-up)
2. 本地装好 Node.js 和 npm

## 部署步骤

在项目根目录执行：

```bash
# 1. 构建
npm run build

# 2. 第一次执行会打开浏览器让你登录授权
npx wrangler pages deploy dist --project-name=herofox-blog
```

成功后会得到一个 `https://herofox-blog.pages.dev` 的地址。

## 以后每次更新

```bash
npm run build
npx wrangler pages deploy dist --project-name=herofox-blog
```

两条命令，一分钟内上线。

## 绑定自己的域名

在 Cloudflare 控制台进入 Pages 项目 → Custom domains，添加你的域名，然后按提示在 DNS 服务商那里加一条 CNAME 记录，等生效即可，HTTPS 自动配置。

## 几个小提醒

- `--project-name` 决定了你的 `xxx.pages.dev` 前缀，第一次创建后不能改
- 免费额度对个人博客完全够用
- 本地构建成功后再上传，可以避免在云端反复试错
