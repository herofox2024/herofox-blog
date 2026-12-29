# -*- coding: utf-8 -*-
"""把线上已有的文章同步回本地，避免发布新文章时把线上文章覆盖掉。

背景：博客部署在 Cloudflare Pages，每次部署都是「整包替换」。
如果本地缺了某篇线上已有的文章，本地构建出的 dist 里就没有它，
部署后那篇文章会从线上消失。

用法：
    python tools/sync_articles.py             # 同步缺失的文章
    python tools/sync_articles.py --check     # 只检查，不下载；有差异时退出码 1
    python tools/sync_articles.py --dry-run   # 显示会做什么，不写文件

退出码：
    0  一致（或同步成功）
    1  --check 模式下发现差异
    2  执行出错
"""
from __future__ import annotations

import argparse
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

from bs4 import BeautifulSoup, NavigableString, Tag

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent
BLOG_DIR = ROOT / "src" / "content" / "blog"
CONFIG = ROOT / "astro.config.mjs"

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


# --------------------------------------------------------------------------
# 站点信息
# --------------------------------------------------------------------------
def site_url() -> str:
    """从 astro.config.mjs 读站点地址，避免硬编码。"""
    if not CONFIG.exists():
        return "https://herofox-blog.pages.dev"
    text = CONFIG.read_text(encoding="utf-8")
    m = re.search(r"site:\s*['\"]([^'\"]+)['\"]", text)
    return (m.group(1) if m else "https://herofox-blog.pages.dev").rstrip("/")


def http_get(url: str, timeout: int = 30) -> str:
    req = urllib.request.Request(
        url, headers={"User-Agent": UA, "Cache-Control": "no-cache"}
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


# --------------------------------------------------------------------------
# 文章列表
# --------------------------------------------------------------------------
def online_slugs(base: str) -> list[str]:
    """从 sitemap 取线上全部文章 slug。"""
    xml = http_get(f"{base}/sitemap-0.xml")
    slugs = []
    for loc in re.findall(r"<loc>([^<]+)</loc>", xml):
        m = re.match(rf"{re.escape(base)}/blog/([^/]+)/?$", loc)
        if m:
            slugs.append(m.group(1))
    return slugs


def local_slugs() -> list[str]:
    return sorted(p.stem for p in BLOG_DIR.glob("*.md"))


# --------------------------------------------------------------------------
# HTML -> Markdown
# --------------------------------------------------------------------------
def inline_one(child) -> str:
    """把单个行内节点转成 Markdown。"""
    if isinstance(child, NavigableString):
        # HTML 里换行/连续空格在渲染时会被折叠成一个空格；
        # 这里同样折叠，否则 <br> 后面紧跟的换行会变成多余的空行（分段）。
        return re.sub(r"\s+", " ", str(child))
    if not isinstance(child, Tag):
        return ""
    name = child.name
    if name in ("strong", "b"):
        return f"**{inline_md(child).strip()}**"
    if name in ("em", "i"):
        return f"*{inline_md(child).strip()}*"
    if name == "code":
        return f"`{child.get_text()}`"
    if name == "a":
        href = child.get("href", "")
        text = inline_md(child).strip()
        return f"[{text}]({href})" if text else href
    if name == "br":
        return "  \n"
    if name == "img":
        return f"![{child.get('alt', '')}]({child.get('src', '')})"
    if name in ("del", "s"):
        return f"~~{inline_md(child).strip()}~~"
    return inline_md(child)


def inline_md(node) -> str:
    """把一个节点的所有子节点转成行内 Markdown。"""
    return "".join(inline_one(c) for c in node.children)


def block_md(el: Tag) -> str:
    """把块级节点转成 Markdown；不认识的标签原样保留 HTML。"""
    name = el.name

    if name == "p":
        return inline_md(el).strip()

    if name in ("h1", "h2", "h3", "h4", "h5", "h6"):
        level = int(name[1])
        # 文章标题本身是 h1，正文里不该出现；真出现了就降级成 h2
        if level == 1:
            level = 2
        return "#" * level + " " + inline_md(el).strip()

    if name == "pre":
        code = el.find("code")
        text = (code or el).get_text()
        lang = ""
        if code is not None and code.get("class"):
            for c in code["class"]:
                if c.startswith("language-"):
                    lang = c[len("language-"):]
        return f"```{lang}\n{text.rstrip()}\n```"

    if name == "blockquote":
        inner = "\n\n".join(
            block_md(c) for c in el.children if isinstance(c, Tag)
        )
        return "\n".join(("> " + ln).rstrip() for ln in inner.split("\n"))

    if name in ("ul", "ol"):
        lines = []
        for i, li in enumerate(el.find_all("li", recursive=False), 1):
            prefix = f"{i}. " if name == "ol" else "- "
            nested = []
            for child in li.children:
                if isinstance(child, Tag) and child.name in ("ul", "ol"):
                    nested.append(block_md(child))
            text = "".join(
                inline_one(c)
                for c in li.children
                if not (isinstance(c, Tag) and c.name in ("ul", "ol"))
            )
            text = re.sub(r"\s+", " ", text).strip()
            lines.append(prefix + text)
            for n in nested:
                for ln in n.split("\n"):
                    lines.append("  " + ln)
        return "\n".join(lines)

    if name == "img":
        return f"![{el.get('alt', '')}]({el.get('src', '')})"

    if name == "hr":
        return "---"

    if name == "table":
        return str(el)  # 表格原样保留

    # 其它块级元素（div、自定义组件等）原样保留 HTML
    return str(el)


def html_to_markdown(html: str) -> str:
    soup = BeautifulSoup(html, "lxml")
    root = soup.find(id="post-content")
    if root is None:
        return ""
    blocks = [block_md(c) for c in root.children if isinstance(c, Tag)]
    return "\n\n".join(b for b in blocks if b.strip())


# --------------------------------------------------------------------------
# 元信息
# --------------------------------------------------------------------------
def yaml_scalar(value: str) -> str:
    """需要时给 YAML 标量加引号。"""
    if not value:
        return "''"
    if re.search(r"[:#\[\]{}&*!|>'\"%@`]", value) or value != value.strip():
        return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'
    return value


def extract_article(html: str) -> dict:
    soup = BeautifulSoup(html, "lxml")

    h1 = soup.select_one("h1.post-head__title")
    title = h1.get_text(strip=True) if h1 else ""

    meta = soup.select_one('meta[name="description"]')
    desc = meta.get("content", "") if meta else ""

    time_el = soup.select_one(".post-head__meta time")
    pub_date = ""
    if time_el is not None:
        dt = time_el.get("datetime", "")
        pub_date = dt[:10] if dt else time_el.get_text(strip=True)

    content = soup.find(id="post-content")
    body = html_to_markdown(str(content)) if content is not None else ""

    return {"title": title, "description": desc, "pubDate": pub_date, "body": body}


def find_tags(base: str, slug: str, tag_cache: dict) -> list[str]:
    """文章页不显示标签，只能从各标签页反查。"""
    if not tag_cache:
        index = http_get(f"{base}/tags/")
        for href in re.findall(r'<a class="chip" href="(/tags/[^"]+)"', index):
            tag_cache[href] = None

    found = []
    for href in tag_cache:
        if tag_cache[href] is None:
            try:
                tag_cache[href] = http_get(base + href)
            except Exception:
                tag_cache[href] = ""
        if f"/blog/{slug}" in tag_cache[href]:
            name = href.rstrip("/").split("/")[-1]
            from urllib.parse import unquote

            found.append(unquote(name))
    return found


# --------------------------------------------------------------------------
# 写文件
# --------------------------------------------------------------------------
def write_article(slug: str, data: dict, tags: list[str]) -> Path:
    tags_block = ""
    if tags:
        tags_block = "tags:\n" + "".join(f"  - {t}\n" for t in tags)

    md = (
        "---\n"
        f"title: {yaml_scalar(data['title'])}\n"
        f"description: {yaml_scalar(data['description'])}\n"
        f"pubDate: {data['pubDate']}\n"
        f"{tags_block}"
        "---\n\n"
        f"{data['body'].strip()}\n"
    )
    path = BLOG_DIR / f"{slug}.md"
    path.write_text(md, encoding="utf-8", newline="\n")
    return path


# --------------------------------------------------------------------------
# 主流程
# --------------------------------------------------------------------------
def main() -> int:
    ap = argparse.ArgumentParser(description="同步线上文章到本地")
    ap.add_argument("--check", action="store_true", help="只检查，不下载")
    ap.add_argument("--dry-run", action="store_true", help="显示将做什么，不写文件")
    args = ap.parse_args()

    base = site_url()
    print(f"站点：{base}")
    print(f"本地目录：{BLOG_DIR.relative_to(ROOT)}\n")

    try:
        online = online_slugs(base)
    except Exception as e:
        print(f"✗ 读取线上文章列表失败：{e}", file=sys.stderr)
        return 2

    local = local_slugs()
    online_set, local_set = set(online), set(local)

    missing = sorted(online_set - local_set)
    extra = sorted(local_set - online_set)

    print(f"线上 {len(online_set)} 篇 / 本地 {len(local_set)} 篇")

    if not missing and not extra:
        print("\n✓ 本地与线上一致，无需同步。")
        return 0

    if missing:
        print(f"\n线上有、本地没有（{len(missing)} 篇）：")
        for s in missing:
            print(f"  + {s}")
    if extra:
        print(f"\n本地有、线上没有（{len(extra)} 篇，不会被删除，仅提示）：")
        for s in extra:
            print(f"  - {s}")

    if args.check:
        print("\n✗ 本地与线上不一致，发布前请先运行：python tools/sync_articles.py")
        return 1

    if not missing:
        print("\n没有需要同步的文章。")
        return 0

    if args.dry_run:
        print(f"\n[dry-run] 将下载 {len(missing)} 篇文章，未写文件。")
        return 0

    tag_cache: dict[str, str | None] = {}
    ok, fail = 0, 0
    for slug in missing:
        print(f"\n→ {slug}")
        try:
            html = http_get(f"{base}/blog/{slug}/")
            data = extract_article(html)
            if not data["title"] or not data["body"]:
                raise ValueError("页面结构不符，未取到标题或正文")
            tags = find_tags(base, slug, tag_cache)
            path = write_article(slug, data, tags)
            print(f"  标题：{data['title']}")
            print(f"  日期：{data['pubDate']}  标签：{tags or '（无）'}")
            print(f"  正文：{len(data['body'])} 字符 → {path.name}")
            ok += 1
        except Exception as e:
            print(f"  ✗ 失败：{e}")
            fail += 1

    print(f"\n同步完成：成功 {ok} 篇，失败 {fail} 篇。")
    if ok:
        print("\n建议接着跑一次构建验证：npm run build")
    return 0 if fail == 0 else 2


if __name__ == "__main__":
    sys.exit(main())
