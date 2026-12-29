# -*- coding: utf-8 -*-
"""发送文章发布通知邮件（QQ 邮箱 SMTP）。

从项目根目录的 .env 读取配置：
    BLOG_SMTP_HOST / BLOG_SMTP_PORT / BLOG_SMTP_USER / BLOG_SMTP_PASS / BLOG_NOTIFY_TO

用法：
    python tools/notify.py "文章标题" "https://herofox-blog.pages.dev/blog/xxx"
"""
import os
import smtplib
import sys
from email.header import Header
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = ROOT / ".env"


def load_env(path: Path) -> dict:
    env = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip('"').strip("'")
    # 真实环境变量优先
    for k in list(env):
        if os.getenv(k):
            env[k] = os.getenv(k)
    return env


def send(subject: str, body_html: str, body_text: str) -> None:
    env = load_env(ENV_FILE)
    required = ["BLOG_SMTP_HOST", "BLOG_SMTP_PORT", "BLOG_SMTP_USER",
                "BLOG_SMTP_PASS", "BLOG_NOTIFY_TO"]
    missing = [k for k in required if not env.get(k)]
    if missing:
        sys.exit("缺少配置：" + ", ".join(missing) + f"（应在 {ENV_FILE} 中填写）")

    msg = MIMEMultipart("alternative")
    msg["From"] = env["BLOG_SMTP_USER"]
    msg["To"] = env["BLOG_NOTIFY_TO"]
    msg["Subject"] = Header(subject, "utf-8")
    msg.attach(MIMEText(body_text, "plain", "utf-8"))
    msg.attach(MIMEText(body_html, "html", "utf-8"))

    with smtplib.SMTP_SSL(env["BLOG_SMTP_HOST"], int(env["BLOG_SMTP_PORT"]), timeout=30) as s:
        s.login(env["BLOG_SMTP_USER"], env["BLOG_SMTP_PASS"])
        s.sendmail(env["BLOG_SMTP_USER"], [env["BLOG_NOTIFY_TO"]], msg.as_string())


def main() -> None:
    if len(sys.argv) < 3:
        sys.exit('用法：python tools/notify.py "标题" "网址"')
    title, url = sys.argv[1], sys.argv[2]

    subject = f"【博客发布】{title}"
    text = f"{title}\n\n已发布：{url}\n"
    html = (
        f'<div style="font-family:-apple-system,\'PingFang SC\',\'Microsoft YaHei\',sans-serif;'
        f'max-width:520px;margin:0 auto;padding:24px;color:#1e293b">'
        f'<h2 style="margin:0 0 16px;font-size:18px">文章发布成功</h2>'
        f'<p style="margin:0 0 8px">{title}</p>'
        f'<p style="margin:0 0 20px"><a href="{url}" '
        f'style="color:#0f766e;text-decoration:none">{url}</a></p>'
        f'<p style="margin:0;color:#64748b;font-size:13px">来自 Herofox Blog</p>'
        f'</div>'
    )
    send(subject, html, text)
    print(f"OK 已发送：{subject} -> {load_env(ENV_FILE)['BLOG_NOTIFY_TO']}")


if __name__ == "__main__":
    main()
