#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
豆瓣书评抓取器（rexxar 移动端接口，无需登录 / Cookie / API Key）
================================================================
两步取数：
  1) 书评清单：GET https://m.douban.com/rexxar/api/v2/user/{uid}/reviews
       ?start=0&count=20&type=book           → 标题、评分、时间、所属书、摘要
  2) 单篇正文：GET https://m.douban.com/rexxar/api/v2/review/{review_id}?for_mobile=1
       → content（HTML 正文）、photos（正文内嵌配图的地址与图注）

实测要点：
  * 两个接口都必须带 Referer: https://m.douban.com/mine/，否则 400。
  * 清单每页 20 条，需要按 start 翻页；total 可能包含重复条目，保存时按 id 去重。
  * 书评正文在详情接口的 content 字段里，是 HTML；图片 <img> 没有 src，
    实际地址在 photos[].image.*.url（tag_name = img_ 的 id）。
  * book.douban.com/review/{id}/ 网页版抓 30 篇左右就会被 403 限流，
    rexxar 详情接口稳定得多；仍建议 delay ≥ 0.8s，遇 403/429 指数退避。
  * 标题含假名/繁体是正常的（日版/台版书）。

用法：
    python fetch_douban_reviews.py herofox -o data/reviews_douban.json
    python fetch_douban_reviews.py herofox --delay 1.0 --limit 2000

输出 JSON：{ "<review_id>": { title, content_html, created, edited, rating, ... } }
已存在的 id 会跳过（断点续传）。
"""
import argparse
import json
import os
import random
import sys
import time
import urllib.parse
import urllib.request

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

MUA = ("Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) "
       "AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148")
HEADERS = {"User-Agent": MUA, "Referer": "https://m.douban.com/mine/", "Accept": "application/json"}
LIST_API = "https://m.douban.com/rexxar/api/v2/user/{uid}/reviews"
DETAIL_API = "https://m.douban.com/rexxar/api/v2/review/{rid}?for_mobile=1"


def get_json(url, retries=4):
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # HTTPError / timeout / json decode
            last = e
            code = getattr(e, "code", None)
            wait = (6 * (attempt + 1) if code in (403, 429, 418) else 1.5 * (attempt + 1))
            time.sleep(wait + random.random())
    raise RuntimeError(f"请求失败（重试 {retries} 次）：{url}\n{last}")


def list_reviews(uid, limit=5000, delay=1.0):
    """翻页拉取用户全部书评清单（按创建时间倒序）。"""
    items, start, total = [], 0, None
    while start < limit:
        url = LIST_API.format(uid=urllib.parse.quote(str(uid), safe="")) + "?" + urllib.parse.urlencode(
            {"start": start, "count": 20, "type": "book"})
        d = get_json(url)
        if total is None:
            total = int(d.get("total") or 0)
        batch = d.get("reviews") or []
        if not batch:
            break
        items.extend(batch)
        start += len(batch)
        print(f"  清单 {min(start, total)}/{total}", flush=True)
        if len(items) >= total:
            break
        time.sleep(delay + random.random() * 0.5)
    return items, total


def detail(rid, retries=4):
    d = get_json(DETAIL_API.format(rid=rid), retries=retries)
    content = d.get("content") or ""
    if not content.strip():
        raise RuntimeError(f"{rid} 没有正文（可能被删除或仅自己可见）")
    subj = d.get("subject") or {}
    return {
        "id": str(rid),
        "title": d.get("title") or "",
        "content_html": content,
        "created": d.get("create_time") or "",
        "edited": d.get("edit_time") or "",
        "rating": (d.get("rating") or {}).get("value"),
        "spoiler": bool(d.get("spoiler")),
        "ip_location": d.get("ip_location") or "",
        "photos": d.get("photos") or [],
        "book": {
            "title": subj.get("title") or "",
            "author": subj.get("author") or [],
            "press": subj.get("press") or [],
            "pubdate": subj.get("pubdate") or [],
            "cover": subj.get("pic") or {},
            "url": d.get("url") or "",
            "intro": subj.get("intro") or "",
        },
        "useful_count": d.get("useful_count"),
        "read_count": d.get("read_count"),
    }


def main():
    ap = argparse.ArgumentParser(description="抓取豆瓣用户的书评（rexxar API）")
    ap.add_argument("user_id", help="豆瓣数字 ID 或个性域名（如 herofox）")
    ap.add_argument("-o", "--out", default="reviews_douban.json", help="输出 JSON")
    ap.add_argument("--delay", type=float, default=1.0, help="每次请求间隔秒数（≥0.8）")
    ap.add_argument("--limit", type=int, default=5000, help="清单最多读取条数")
    args = ap.parse_args()

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    full = {}
    if os.path.exists(args.out):
        try:
            full = json.load(open(args.out, encoding="utf-8"))
            print(f"已有缓存 {len(full)} 篇，将续传")
        except Exception:
            full = {}

    print("① 读取书评清单 …", flush=True)
    listed, total = list_reviews(args.user_id, args.limit, args.delay)
    uniq = {}
    for r in listed:
        uniq.setdefault(str(r["id"]), r)
    print(f"清单共 {len(listed)} 条，去重后 {len(uniq)} 篇书评", flush=True)

    todo = [rid for rid in uniq if rid not in full]
    print(f"② 抓取正文：待抓 {len(todo)} 篇", flush=True)
    failed = []
    for i, rid in enumerate(todo, 1):
        try:
            full[rid] = detail(rid)
        except Exception as e:
            failed.append(rid)
            print(f"  × {rid} {str(e)[:80]}", flush=True)
        if i % 10 == 0 or i == len(todo):
            json.dump(full, open(args.out, "w", encoding="utf-8"), ensure_ascii=False)
            print(f"  {i}/{len(todo)} 已保存 {len(full)} 篇，失败 {len(failed)}", flush=True)
        time.sleep(args.delay + random.random() * 0.5)

    # 只保留清单里存在的条目（保持时间倒序）
    ordered = {rid: full[rid] for rid in uniq if rid in full}
    json.dump(ordered, open(args.out, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"\n完成：{len(ordered)} 篇 → {args.out}")
    if failed:
        print(f"失败 {len(failed)} 篇：{failed}")


if __name__ == "__main__":
    main()
