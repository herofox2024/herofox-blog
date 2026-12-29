#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把豆瓣书评导入成博客 Markdown 文章
==================================
输入：tools/data/reviews_douban.json（由 fetch_douban_reviews.py 生成）
输出：src/content/blog/<日期>-<书评ID>.md
      public/images/reviews/p*.webp（正文配图，自动下载并转 WebP）

转换规则：
  * <p>/<h2>~<h5>/blockquote/ul/ol/hr → Markdown 段落、标题、引用、列表、分隔线
  * 老式书评（2009-2015）正文只有 <br>，按 <br> 切段
  * strong → **、span[line-through] → ~~、span[italic] → *、a → [文字](链接)
  * 正文配图：<img id="img_xxx"> 本身没有 src，地址在同篇的 photos 字段里，
    按 tag_name 对应后下载并转成 WebP
  * 转义会被 Markdown 误解析的字符：< > （行首除外）、连续 ~~~ 分隔线
  * 标签：默认「推理」；非推理类按内容归入 历史 / 工作 / 科幻 / 随笔

用法：
    python import_douban_reviews.py                 # 正式导入
    python import_douban_reviews.py --dry-run       # 只打印，不写文件
    python import_douban_reviews.py --only 17955865 # 只处理指定书评
"""
import argparse
import json
import re
import sys
import time
import urllib.request
from collections import Counter
from pathlib import Path

from bs4 import BeautifulSoup, NavigableString, Tag

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parent
BLOG_DIR = ROOT / "src" / "content" / "blog"
IMG_DIR = ROOT / "public" / "images" / "reviews"
REVIEWS_JSON = TOOLS / "data" / "reviews_douban.json"
BOOKS_JSON = TOOLS / "data" / "herofox_books.json"

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

# 已在博客手动发布过的书评，导入时跳过，避免重复
SKIP_IDS = {"17955865"}   # 《心灵侦探倒叙集II》→ 2026-12-16-mystery01.md

# 非推理类目的判定（按书评 ID 精确指定，来自逐篇人工核对）
OVERRIDE_TAGS = {
    "2950868": "随笔",   # 一枚黄金蝶（小学生冒险）
    "4981868": "随笔",   # 沙漠（校园青春）
    "7171479": "随笔",   # A KING（奇幻轮回）
    "7799806": "随笔",   # 吾国教育病理（教育社科）
    "7872911": "历史",   # 历史的个性：江湖
    "7965998": "随笔",   # 世界在前，你在左边（旅行）
    "8352122": "随笔",   # 明天的我与昨天的你约会（纯爱轻小说）
    "8366226": "随笔",   # 人生转轨处（家庭教育）
    "8964011": "历史",   # 无夏之年
    "12240022": "工作",  # 半泽直树 1
    "12560237": "工作",  # 半泽直树 3
    "12613875": "随笔",  # 安德鲁不想孤独终老
    "14247897": "历史",  # 最后的武士（新选组）
    "16043521": "科幻",  # 负零（时空旅行）
    "16249532": "历史",  # 西游八十一案（唐代探案）
    "16692503": "工作",  # 太白金星有点烦（天庭职场）
    "16744098": "工作",  # 长安的荔枝（古代职场）
    "17818026": "随笔",  # 星が人を愛すことなかれ（偶像恋爱）
    "17894279": "历史",  # 秦二世必须死（历史小说）
}

# 用户自己在豆瓣上给这本书打过的标签里，出现这些词就基本可确定是推理
STRONG_TAGS = (
    "推理", "悬疑", "侦探", "探案", "密室", "不可能犯罪", "本格", "社会派",
    "叙述性诡计", "叙述诡计", "倒叙推理", "警察小说", "犯罪小说", "罪案",
    "法医", "犯罪心理学", "新本格", "妖怪推理", "日常推理", "设定系", "变格",
)
# 书名/作者/标题里出现这些词，也倾向推理
TITLE_KW = ("推理", "侦探", "悬疑", "探案", "密室", "诡计", "本格", "犯罪",
            "凶案", "命案", "杀人", "谋杀", "凶手", "警察", "案件", "嫌疑人")
# 正文里这些词出现 ≥2 次，判定为推理
BODY_KW = ("推理", "侦探", "诡计", "密室", "本格", "社会派", "凶手", "凶案",
           "命案", "案件", "破案", "嫌疑人", "警察", "真相", "反转")


# ============================================================
# 分类
# ============================================================
def build_tag_index():
    idx = {}
    if not BOOKS_JSON.exists():
        return idx
    for r in json.load(open(BOOKS_JSON, encoding="utf-8")):
        t = (r.get("title") or "").strip().lower()
        if t:
            idx[t] = (r.get("tags") or "")
    return idx


def classify(rid, title, book_title, authors, body_text, book_tags):
    if rid in OVERRIDE_TAGS:
        return OVERRIDE_TAGS[rid]
    if any(k in book_tags for k in STRONG_TAGS):
        return "推理"
    hay = f"{title} {book_title} {'/'.join(authors)}"
    if any(k in hay for k in TITLE_KW):
        return "推理"
    if sum(body_text.count(k) for k in BODY_KW) >= 2:
        return "推理"
    return "随笔"


# ============================================================
# HTML → Markdown
# ============================================================
def clean_text(s):
    s = s.replace("\xa0", " ").replace("\u3000", " ")
    s = re.sub(r"[ \t]+", " ", s)
    return s.strip()


def esc(s):
    """转义成 HTML 实体。

    用实体而不是反斜杠：Markdown 正文和原始 HTML（我们输出的 <strong> 等）
    都会把 &lt; &gt; 正确渲染成 < >。
    """
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def inline(node, photos):
    """把内联节点渲染成 Markdown 片段。

    加粗/斜体/删除线一律输出原生 HTML 标签，不用 ** 和 ~~：
    Astro 的 Markdown 解析器在处理「** 紧贴《」这类中文书名号时
    会错误配对（CommonMark 的 flanking 规则），导致 ** 泄漏成字面量。
    """
    if isinstance(node, NavigableString):
        return esc(str(node))
    if not isinstance(node, Tag):
        return ""
    name = node.name
    if name == "br":
        return "\n"
    if name in ("strong", "b"):
        inner = "".join(inline(c, photos) for c in node.children).strip()
        return f"<strong>{inner}</strong>" if inner else ""
    if name in ("em", "i"):
        inner = "".join(inline(c, photos) for c in node.children).strip()
        return f"<em>{inner}</em>" if inner else ""
    if name == "span":
        style = node.get("style") or ""
        inner = "".join(inline(c, photos) for c in node.children)
        if "line-through" in style:
            return f"<del>{inner}</del>" if inner.strip() else ""
        if "italic" in style:
            return f"<em>{inner}</em>" if inner.strip() else ""
        return inner
    if name == "a":
        href = node.get("href") or ""
        text = "".join(inline(c, photos) for c in node.children).strip()
        return f"[{text}]({href})" if href and text else text
    if name == "img":
        return image_md(node, photos)
    return "".join(inline(c, photos) for c in node.children)


def image_md(container, photos):
    """把豆瓣的 image-container 渲染成 Markdown 图片。"""
    img = container.find("img") if container.name != "img" else container
    if not img:
        return ""
    iid = img.get("id")
    photo = photos.get(iid)
    cap_el = container.select_one(".image-caption") if hasattr(container, "select_one") else None
    caption = clean_text(cap_el.get_text(" ", strip=True)) if cap_el else ""
    if not photo:
        return ""
    img_info = photo.get("image") or {}
    url = ((img_info.get("normal") or {}).get("url")
           or (img_info.get("large") or {}).get("url") or "")
    # alt 里若含方括号会破坏 Markdown 图片语法，去掉
    alt = re.sub(r"[\[\]]", "", caption or photo.get("description") or "插图")
    local = download_image(url, str(photo.get("id") or iid))
    if not local:
        return ""
    return f"![{alt}](/images/reviews/{local})"


def render_blocks(node, photos):
    """把正文节点渲染成 Markdown 段落列表。"""
    blocks = []
    buf = []

    def flush():
        if buf:
            text = "".join(buf)
            buf.clear()
            text = "\n".join(clean_text(ln) for ln in text.split("\n"))
            text = re.sub(r"\n{3,}", "\n\n", text).strip()
            if text:
                blocks.append(text)

    def walk(n):
        for child in n.children:
            if isinstance(child, NavigableString):
                buf.append(str(child))
            elif not isinstance(child, Tag):
                continue
            elif child.name == "br":
                buf.append("\n")
            elif child.name in ("h2", "h3"):
                flush()
                t = esc(clean_text(child.get_text(" ", strip=True)))
                if t:
                    blocks.append(f"## {t}")
            elif child.name in ("h4", "h5"):
                flush()
                t = esc(clean_text(child.get_text(" ", strip=True)))
                if t:
                    blocks.append(f"### {t}")
            elif child.name == "p":
                flush()
                t = inline(child, photos)
                t = "\n".join(clean_text(ln) for ln in t.split("\n")).strip()
                if t:
                    blocks.append(t)
            elif child.name == "blockquote":
                flush()
                t = esc(clean_text(inline(child, photos)))
                if t:
                    blocks.append("> " + t)
            elif child.name in ("ul", "ol"):
                flush()
                items = []
                for li in child.find_all("li", recursive=False):
                    t = clean_text(inline(li, photos))
                    if t:
                        items.append(f"- {t}")
                if items:
                    blocks.append("\n".join(items))
            elif child.name == "hr":
                flush()
                blocks.append("---")
            elif child.name == "div" and "image-container" in (child.get("class") or []):
                flush()
                md = image_md(child, photos)
                if md:
                    blocks.append(md)
            elif child.name == "div":
                flush()
                walk(child)
            else:
                buf.append(inline(child, photos))

    walk(node)
    flush()
    return blocks


# ============================================================
# 后处理：避免 Markdown 误解析
# ============================================================
def postprocess(md):
    lines = md.split("\n")
    out = []
    for ln in lines:
        # 连续 ~~~ 会被当成删除线/代码块，改成全角波浪号（视觉相近且不会被解析）
        ln = re.sub(r"~{2,}", lambda m: "～" * len(m.group(0)), ln)
        out.append(ln)
    md = "\n".join(out)
    md = re.sub(r"\n{3,}", "\n\n", md)
    return md.strip()


# ============================================================
# 图片下载
# ============================================================
def _is_image(data):
    """按魔数判断是不是真图片（豆瓣对部分图片会返回反爬 JS 页面）。"""
    if not data:
        return False
    return (data[:3] == b"\xff\xd8\xff"                # JPEG
            or data[:8] == b"\x89PNG\r\n\x1a\n"        # PNG
            or data[:6] in (b"GIF87a", b"GIF89a")      # GIF
            or (data[:4] == b"RIFF" and data[8:12] == b"WEBP"))


def _fetch_image(url):
    req = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Referer": "https://book.douban.com/",
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    })
    return urllib.request.urlopen(req, timeout=30).read()


def download_image(url, name, delay=0.5):
    """下载正文配图并转成 WebP。

    豆瓣图床有反爬：同一个 URL 在 img9 上可能返回一段 JS 挑战页，
    换 img1/img2/img3 就正常。所以这里做两件事：
      1) 按魔数校验，非图片内容不算成功；
      2) 依次换主机重试。
    """
    if not url:
        return ""
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    webp = IMG_DIR / f"{name}.webp"
    if webp.exists():
        return webp.name

    candidates = [url]
    m = re.match(r"https?://(img\d?\.doubanio\.com)/(.*)$", url)
    if m:
        for host in ("img1.doubanio.com", "img2.doubanio.com", "img3.doubanio.com"):
            candidates.append(f"https://{host}/{m.group(2)}")

    raw = b""
    for cand in candidates:
        try:
            data = _fetch_image(cand)
        except Exception as e:
            print(f"    ! 图片请求失败 {cand}: {str(e)[:60]}", flush=True)
            continue
        if _is_image(data):
            raw = data
            break
        print(f"    ! 返回的不是图片（疑似反爬），换主机重试：{cand}", flush=True)
        time.sleep(0.6)
    if not raw:
        print(f"    ! 图片全部尝试失败，正文中将省略该图：{url}", flush=True)
        return ""

    tmp = IMG_DIR / f".{name}.tmp"
    tmp.write_bytes(raw)
    try:
        from PIL import Image
        with Image.open(tmp) as im:
            im = im.convert("RGB")
            if im.width > 1400:
                im = im.resize((1400, int(im.height * 1400 / im.width)), Image.LANCZOS)
            im.save(webp, "WEBP", quality=84, method=5)
        tmp.unlink(missing_ok=True)
    except Exception:
        # 没有 Pillow 或转换失败：退回原始格式
        ext = ".png" if raw[:8] == b"\x89PNG\r\n\x1a\n" else ".jpg"
        out = IMG_DIR / f"{name}{ext}"
        out.write_bytes(raw)
        tmp.unlink(missing_ok=True)
        return out.name
    time.sleep(delay)
    return webp.name


# ============================================================
# Frontmatter / 正文组装
# ============================================================
def yaml_single(s):
    return "'" + str(s).replace("'", "''") + "'"


def stars_text(rating):
    if not rating:
        return "未评分"
    return "★" * rating + "☆" * (5 - rating)


def make_description(blocks):
    for b in blocks:
        if b.startswith(("##", ">", "---", "![")):
            continue
        t = re.sub(r"<[^>]+>", "", b)          # 去掉 HTML 标签
        t = re.sub(r"[*_~`#\[\]()]", "", t)
        t = re.sub(r"\s+", " ", t).strip()   # 压成单行，避免 frontmatter 里出现换行
        if len(t) >= 20:
            return t[:100] + ("…" if len(t) > 100 else "")
    return "豆瓣书评导入"


def build_post(rec, book_tags):
    rid = str(rec["id"])
    book = rec.get("book") or {}
    book_title = clean_text(book.get("title") or "")
    authors = [clean_text(a) for a in (book.get("author") or []) if clean_text(a)]
    press = [clean_text(p) for p in (book.get("press") or []) if clean_text(p)]
    pubdate = clean_text((book.get("pubdate") or [""])[0] or "")
    url = book.get("url") or f"https://book.douban.com/review/{rid}/"

    photos = {p.get("tag_name"): p for p in (rec.get("photos") or [])}
    soup = BeautifulSoup(rec.get("content_html") or "", "lxml")
    root = soup.find(id="content") or soup
    blocks = render_blocks(root, photos)
    body = postprocess("\n\n".join(blocks))

    created = (rec.get("created") or "")[:10]
    edited = (rec.get("edited") or "")[:10]
    tag = classify(rid, rec.get("title") or "", book_title, authors,
                   soup.get_text(" "), book_tags)

    meta = f"> <strong>《{book_title}》</strong> · 作者：{'、'.join(authors) or '未知'}" \
           f" · 出版社：{'、'.join(press) or '未知'}" \
           + (f" · 出版年：{pubdate[:4]}" if pubdate else "") \
           + f"　｜　我的评分：{stars_text(rec.get('rating'))}" \
           f" · 豆瓣原文：[book.douban.com/review/{rid}]({url})"
    meta_block = meta

    fm = ["---",
          f"title: {yaml_single(rec.get('title') or f'评《{book_title}》')}",
          f"description: {yaml_single(make_description(blocks))}",
          f"pubDate: {created}",
          f"tags: [{yaml_single(tag)}]"]
    if edited and edited != created:
        fm.append(f"updatedDate: {edited}")
    fm.append("---")

    md = "\n".join(fm) + "\n\n" + meta_block + "\n\n" + body + "\n"
    return md, tag


def main():
    ap = argparse.ArgumentParser(description="把豆瓣书评导入博客")
    ap.add_argument("--dry-run", action="store_true", help="只统计，不写文件")
    ap.add_argument("--only", help="只处理指定书评 ID（逗号分隔）")
    args = ap.parse_args()

    reviews = json.load(open(REVIEWS_JSON, encoding="utf-8"))
    tag_index = build_tag_index()

    ids = [str(r["id"]) for r in reviews.values()]
    if args.only:
        want = set(args.only.split(","))
        ids = [i for i in ids if i in want]

    # 按发布时间倒序处理
    recs = sorted((reviews[i] for i in ids), key=lambda r: r.get("created") or "")
    print(f"待处理 {len(recs)} 篇", flush=True)

    written, skipped, failed = 0, [], []
    tag_counter = Counter()
    for rec in recs:
        rid = str(rec["id"])
        if rid in SKIP_IDS:
            skipped.append(rid)
            continue
        book = rec.get("book") or {}
        book_title = clean_text(book.get("title") or "")
        btags = tag_index.get(book_title.lower(), "")
        try:
            md, tag = build_post(rec, btags)
        except Exception as e:
            failed.append((rid, str(e)[:80]))
            print(f"  × {rid} {rec.get('title')} → {str(e)[:80]}", flush=True)
            continue
        tag_counter[tag] += 1
        if args.dry_run:
            print(f"  [dry] {rid} → {tag} | {rec.get('title')}", flush=True)
            continue
        date = (rec.get("created") or "0000-00-00")[:10]
        path = BLOG_DIR / f"{date}-{rid}.md"
        path.write_text(md, encoding="utf-8")
        written += 1
        if written % 20 == 0:
            print(f"  已写入 {written} 篇", flush=True)

    if args.dry_run:
        print(f"\n[dry-run] 标签分布：{dict(tag_counter)}")
        return
    print(f"\n完成：写入 {written} 篇，跳过 {len(skipped)} 篇（已发布），失败 {len(failed)}")
    print(f"标签分布：{dict(tag_counter.most_common())}")
    if failed:
        print("失败：", failed)
    print(f"配图目录：{IMG_DIR}")


if __name__ == "__main__":
    main()
