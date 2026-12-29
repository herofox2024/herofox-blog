# -*- coding: utf-8 -*-
"""构建并部署博客，成功后发送通知邮件。

用法：
    python tools/publish.py --title "文章标题" --path "/blog/2026-12-17-xxx"

流程：
    1. npm run build
    2. npx wrangler pages deploy dist --project-name=herofox-blog --branch=production
    3. 部署成功 → 发邮件；失败 → 不发，直接报错退出

注意：
    Cloudflare 这个项目的生产分支叫 production（不是 main）。
    不加 --branch 时 wrangler 会取当前 git 分支名（main），
    部署会落进 Preview 环境，线上站点不会更新。
"""
import argparse
import subprocess
import sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://herofox-blog.pages.dev"


def run(cmd: list[str]) -> int:
    # Windows 上 npm / npx 是 .cmd，必须经 shell 解析
    line = " ".join(cmd)
    print(f"\n$ {line}", flush=True)
    return subprocess.run(line, cwd=ROOT, shell=True).returncode


def main() -> None:
    ap = argparse.ArgumentParser(description="构建、部署并邮件通知")
    ap.add_argument("--title", required=True, help="文章标题（写进邮件）")
    ap.add_argument("--path", required=True, help="文章路径，如 /blog/2026-12-17-xxx")
    ap.add_argument("--no-mail", action="store_true", help="跳过邮件通知")
    args = ap.parse_args()

    url = SITE + args.path

    if run(["npm", "run", "build"]) != 0:
        sys.exit("构建失败，已中止（未发送邮件）")

    code = run([
        "npx", "--yes", "wrangler", "pages", "deploy", "dist",
        "--project-name=herofox-blog",
        # 必须显式指定生产分支，否则会部署到 Preview 环境
        "--branch=production",
    ])
    if code != 0:
        sys.exit("部署失败，已中止（未发送邮件）")

    print(f"\n✅ 部署成功：{url}")

    if args.no_mail:
        return

    try:
        sys.path.insert(0, str(ROOT / "tools"))
        import notify  # type: ignore
        notify.send(f"【博客发布】{args.title}", f"{args.title}<br>{url}", f"{args.title}\n\n已发布：{url}\n")
        print("📧 通知邮件已发送")
    except SystemExit:
        raise
    except Exception as e:
        # 邮件失败不影响「已发布」这个事实，但要明确告知
        print(f"⚠️ 文章已发布，但通知邮件发送失败：{e}", file=sys.stderr)


if __name__ == "__main__":
    main()
