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

### 0. 已踩过的坑

#### 坑一：生产分支叫 `production`，不是 `main`

这个 Cloudflare Pages 项目的**生产分支是 `production`**（控制台 → Pages 项目 → 设置 → 生产分支）。

`wrangler pages deploy` 不加 `--branch` 时，会取**当前 git 分支名**。所以在本机 `main` 分支上
直接跑，部署会落进 **Preview 环境**——命令照样提示「部署成功」，预览地址也能打开，
但 `https://herofox-blog.pages.dev` 一个字都没变。

现象很好认：线上 404，但 `https://<哈希>.herofox-blog.pages.dev` 能打开。

排查命令：

```bash
npx wrangler pages deployment list --project-name=herofox-blog
```

看 `Environment` 列：`Production` 才是线上，`Preview` 只是预览。

**结论：所有部署命令都显式加 `--branch production`。**

```bash
# 本地
npx wrangler pages deploy dist --project-name=herofox-blog --branch production

# CI（workflow 里）
command: pages deploy dist --project-name=herofox-blog --branch production
```

`tools/publish.py` 已经带上了这个参数。

> 另一个思路：去 Cloudflare 控制台把项目的生产分支改成 `main`，
> 这样就不需要 `--branch` 了。但改了之后所有脚本里的参数要跟着去掉，别混着用。

#### 坑二：不要加 `paths-ignore`

第一版 workflow 里写了 `paths-ignore: ['**.md', 'docs/**', '.github/**']`，结果**一次都没触发**。

原因不明（可能是 `**.md` 这个 glob 不被接受，或 `.github/**` 把自己排除了），
但现象是 GitHub 能识别 workflow（state=active），推送后却完全没有运行记录。

现在用的是最简配置，只有 `push` + `workflow_dispatch`，稳定可用。

### 1. 部署后邮件通知不会自动发

`publish.py` 会读 `.env` 里的 SMTP 配置发邮件，但 `.env` 不在仓库里，CI 环境没有。

如果需要邮件通知，有两个办法：

- **继续用本地发布**：改文章时还是跑 `python tools/publish.py`，它既部署又发邮件
- **把 SMTP 配置也放进 Secrets**：加 `BLOG_SMTP_HOST` / `BLOG_SMTP_PORT` / `BLOG_SMTP_USER` / `BLOG_SMTP_PASS` / `BLOG_NOTIFY_TO` 五个 secret，再在 workflow 里加一步 Python 发信

### 2. 本地部署仍然可用

```bash
npm run build
npx wrangler pages deploy dist --project-name=herofox-blog --branch production
```

两种方式互不影响，最后部署的覆盖先部署的。

### 3. 冲突注意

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

先确认部署进的是哪个环境（十有八九是落进 Preview 了，见「坑一」）：

```bash
npx wrangler pages deployment list --project-name=herofox-blog
```

`Environment` 列是 `Preview` 就说明命令少了 `--branch production`。

确认是 `Production` 之后，再等 Cloudflare 边缘缓存刷新（约 1 分钟），
还不行就强制刷新（`Ctrl + F5`）。
