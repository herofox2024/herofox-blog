import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import swup from '@swup/astro';

// 站点地址：部署到 Cloudflare Pages 后，把它改成你自己的域名，
// 例如 https://herofox.pages.dev 或 https://blog.example.com
export default defineConfig({
  site: 'https://herofox-blog.pages.dev',
  output: 'static',
  integrations: [
    sitemap(),
    swup({
      // 只换 <main>，顶栏 / 页脚保持不动（它们的交互脚本不会重复绑定）
      containers: ['main'],
      theme: 'fade',
      cache: true,
      preload: true,
      accessibility: true,
      smoothScrolling: true,
      updateHead: true,
      reloadScripts: true,
      // 后台页面有自己的脚本，交给整页加载更稳
      // 年终信是独立单页（自带 html/head/body），不能被 Swup 换 <main>
      ignore: ['/admin', '/letter-2026'],
    }),
  ],
});
