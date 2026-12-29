# GitHub Actions 自动部署配置

配置好后，`git push` 到 `main` 分支就会自动构建并部署到 Cloudflare Pages，不需要再手动跑 `wrangler pages deploy`。

---

## 一、准备工作

需要两个值：

| 值 | 从哪来 |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 控制台 → Workers & Pages → 右侧「Account ID」 |
| `CLOUDFLARE_API_TOKEN` | Cloudflare 控制台 → 头像 → My Profile → API Tokens |

---

## 二、创建 API Token

1. 打开 **https://dash.cloudflare.com/profile/api-tokens**
2. 点 **Create Token**
3. 用自定义 Token，权限加两条：

| 权限 | 级别 |
|---|---|
| `Cloudflare Pages` | **Edit** |
| `Cloudflare Pages:Branch` | **Edit**（可选，用于指定分支） |

4. Account Resources 勾选你的账号（`42845734@qq.com's Account`）
5. 点 **Continue to summary** → **Create Token**
6. **立刻复制** token（只显示一次）

> ⚠️ 不要用 Global API Key，那个权限太大。

---

## 三、填到 GitHub Secrets

1. 打开仓库 **https://github.com/herofox2024/herofox-blog/settings/secrets/actions**
2. 点 **New repository secret**，加两条：

| Name | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | 刚才复制的 token |
| `CLOUDFLARE_ACCOUNT_ID` | `05e6fd7c63dd06ccdd4f38351cc292c0` |

---

## 四、触发部署

配置好后有两种方式：

### 自动

```bash
git push origin main
```

推送到 `main` 就会触发。

### 手动

GitHub 仓库 → **Actions** 标签 → 左侧选 `Deploy to Cloudflare Pages` → 右侧 **Run workflow** → **Run workflow**

---

## 五、注意事项

### 0. 已踩过的坑：不要加 `paths-ignore`

第一版 workflow 里写了 `paths-ignore: ['**.md', 'docs/**', '.github/**']`，结果**一次都没触发**。

原因不明（可能是 `**.md` 这个 glob 不被接受，或 `.github/**` 把自己排除了），
但现象是 GitHub 能识别 workflow（state=active），推送后却完全没有运行记录。

现在用的是最简配置，只有 `push` + `workflow_dispatch`，稳定可用。

### 1. 部署后邮件通知不会自动发

`publish.py` 会读 `.env` 里的 SMTP 配置发邮件，但 `.env` 不在仓库里，CI 环境没有。

如果需要邮件通知，有两个办法：

- **继续用本地发布**：改文章时还是跑 `python tools/publish.py`，它既部署又发邮件
- **把 SMTP 配置也放进 Secrets**：加 `BLOG_SMTP_HOST` / `BLOG_SMTP_PORT` / `BLOG_SMTP_USER` / `BLOG_SMTP_PASS` / `BLOG_NOTIFY_TO` 五个 secret，再在 workflow 里加一步 Python 发信

### 2. 哪些文件变更会触发部署

workflow 里配了 `paths-ignore`，以下改动**不会**触发：

- `**.md`（文档）
- `docs/**`
- `.github/**`

也就是说只改 README 或文档不会重新部署，省时间。

### 3. 本地部署仍然可用

```bash
npm run build
npx wrangler pages deploy dist --project-name=herofox-blog
```

两种方式互不影响，最后部署的覆盖先部署的。

### 4. 冲突注意

如果 CI 和本地同时部署，后完成的会覆盖先完成的。建议：

- 日常改文章 → 用 `publish.py`（带邮件通知）
- 纯代码改动 → `git push` 让 CI 部署

---

## 六、排查

### 部署失败

GitHub 仓库 → **Actions** → 点失败的那次运行 → 看红色步骤的日志。

常见原因：

| 错误 | 原因 |
|---|---|
| `Authentication error` | token 失效或权限不够 |
| `Unknown account` | Account ID 填错 |
| `Build failed` | 代码有问题，本地 `npm run build` 应该也会失败 |

### 部署成功但线上没变化

Cloudflare 边缘缓存约 1 分钟刷新。还不行就强制刷新（`Ctrl + F5`）。
