---
title: '为什么选 Astro 搭博客'
description: '对比过 Hugo、Hexo、Next.js 之后，我最后选了 Astro。说说理由。'
pubDate: 2026-12-10
tags: ['技术']
---

静态博客的框架不少：Hugo、Hexo、VitePress、Next.js、Astro。选了 Astro，主要因为下面这几点。

## 默认就是静态的

Astro 的默认输出是纯静态 HTML，几乎没有 JS。文章页打开快，SEO 友好，也不需要服务器。

## 内容集合很好用

把 Markdown 文件丢进 `src/content/blog/`，在 `src/content.config.ts` 里定义好字段，就能在页面里类型安全地读取。加一篇文章不需要改任何路由代码。

## 可以在需要时才引入交互

Astro 的岛屿架构允许你只在需要的地方加载 JS。比如这个站的深色模式切换，只用了几行原生脚本。

## 生态够用

官方有 RSS、Sitemap 集成，也有大量社区主题。不想自己写样式的话，直接套一个主题就能上线。

## 其他方案也不是不好

- Hugo 更快，但模板语法要重新学
- Hexo 中文资料多，但生态在老化
- Next.js 功能最强，但对一个博客来说太重

没有最好的框架，只有顺不顺手。先跑起来最重要。
