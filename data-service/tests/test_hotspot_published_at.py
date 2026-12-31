"""热点消息时间与来源时间（离线单测）。

运行：data-service/.venv/Scripts/python tests/test_hotspot_published_at.py
"""

import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")

import app.hotspot.pipeline as pl  # noqa: E402

results: list[tuple[str, bool, str]] = []


def check(name: str, cond, detail: str = "") -> None:
    results.append((name, bool(cond), detail))
    print(f"{'OK ' if cond else 'NG '} {name}" + (f"  ← {detail}" if detail and not cond else ""))


def test_parse_news_time() -> None:
    print("[1] parse_news_time：带时区换算、无时区按北京、非法/仅日期为 None")
    cases = [
        ("2026-12-30T10:00:00+08:00", "2026-12-30T02:00:00Z"),
        ("2026-12-30T10:00:00Z", "2026-12-30T10:00:00Z"),
        ("2026-12-30 10:00", "2026-12-30T02:00:00Z"),
        ("2026-12-30 10:00:30", "2026-12-30T02:00:30Z"),
        ("2026-12-30", None),
        ("2026-12-30 10:00 发布", None),
        ("昨天 10:00", None),
        ("2026-02-30 10:00", None),
        ("", None),
        (None, None),
        (20261230, None),
    ]
    for raw, expected in cases:
        got = pl.parse_news_time(raw)
        check(f"parse_news_time({raw!r}) -> {expected!r}", got == expected, repr(got))


def test_topic_urls_and_topic_time() -> None:
    print("[2] 来源各自带 publishedAt，主题时间取匹配新闻最新有效时间")
    news = [
        {"url": "https://a/1", "title": "芯片设备领涨", "summary": "半导体 板块", "time": "2026-12-30 10:00"},
        {"url": "", "title": "芯片设备电报", "summary": "半导体", "time": "2026-12-30 12:00"},
        {"url": "https://a/2", "title": "另一条芯片新闻", "summary": "设备", "time": "2026-12-30T09:00:00+08:00"},
        {"url": "https://a/3", "title": "无关新闻", "summary": "消费", "time": "2026-12-31 12:00"},
        {"url": "https://a/4", "title": "无时间新闻", "summary": "芯片", "time": ""},
    ]
    topic = {"title": "芯片设备", "boards": ["半导体"]}
    urls = pl._topic_urls(topic, news, limit=5)
    check("来源只保留有链接的匹配新闻", all(x["url"] for x in urls) and len(urls) >= 2, str(urls))
    by_url = {x["url"]: x for x in urls}
    check("北京时间无时区来源规范为 UTC ISO", by_url.get("https://a/1", {}).get("publishedAt") == "2026-12-30T02:00:00Z", str(by_url.get("https://a/1")))
    check("带偏移来源规范为 UTC ISO", by_url.get("https://a/2", {}).get("publishedAt") == "2026-12-30T01:00:00Z", str(by_url.get("https://a/2")))
    check("无 time 来源 publishedAt 为 None", by_url.get("https://a/4", {}).get("publishedAt", "missing") is None, str(by_url.get("https://a/4")))
    check("主题时间取所有匹配新闻（含无链接）最新有效时间", pl._topic_published_at(topic, news) == "2026-12-30T04:00:00Z", repr(pl._topic_published_at(topic, news)))

    no_match_topic = {"title": "量子猫", "boards": []}
    fallback_urls = pl._topic_urls(no_match_topic, news)
    check("无匹配时 _topic_urls 仍回退前 N 条且带 publishedAt", len(fallback_urls) > 0 and all("publishedAt" in x for x in fallback_urls), str(fallback_urls))
    check("无匹配主题时 _topic_published_at 不采用回退新闻时间", pl._topic_published_at(no_match_topic, news) is None, repr(pl._topic_published_at(no_match_topic, news)))
    invalid_news = [{"url": "https://a/5", "title": "芯片设备", "summary": "", "time": "2026-12-30"}]
    check("仅有日期不算有效消息时间", pl._topic_published_at(topic, invalid_news) is None, repr(pl._topic_published_at(topic, invalid_news)))


def test_build_items_carries_published_at() -> None:
    print("[3] build_items 落项包含 publishedAt")
    orig = pl.map_board_products
    pl.map_board_products = lambda board: {"stocks": [], "pathForms": [], "legOutcomes": [], "note": ""}
    try:
        news_meta = {
            "items": [
                {"url": "https://a/1", "title": "芯片设备领涨", "summary": "半导体", "time": "2026-12-30 10:00"},
                {"url": "https://a/2", "title": "芯片设备后续", "summary": "半导体", "time": "2026-12-30 11:30"},
                {"url": "https://a/3", "title": "无关新闻", "summary": "消费", "time": "2026-12-31 12:00"},
            ]
        }
        items, notes, paths = pl.build_items(
            [{"title": "芯片设备", "summary": "", "boards": ["半导体"]}],
            news_meta,
            deadline=time.monotonic() + 999,
        )
        item = items[0]
        check("build_items item.publishedAt 为匹配新闻最新有效时间", item.get("publishedAt") == "2026-12-30T03:30:00Z", repr(item.get("publishedAt")))
        check("build_items 来源各自带 publishedAt", [s.get("publishedAt") for s in item["sourceUrls"]] == ["2026-12-30T02:00:00Z", "2026-12-30T03:30:00Z"], str(item["sourceUrls"]))
        check("build_items 无有效匹配时间时为 None", pl.build_items(
            [{"title": "量子猫", "summary": "", "boards": []}],
            {"items": [{"url": "https://b/1", "title": "芯片设备", "summary": "", "time": "2026-12-30 10:00"}]},
            deadline=time.monotonic() + 999,
        )[0][0].get("publishedAt") is None)
    finally:
        pl.map_board_products = orig


if __name__ == "__main__":
    test_parse_news_time()
    test_topic_urls_and_topic_time()
    test_build_items_carries_published_at()
    fails = [x for x in results if not x[1]]
    print(f"\n===== {len(results) - len(fails)}/{len(results)} 通过 =====")
    if fails:
        for name, _, detail in fails:
            print(f"FAIL: {name} {detail}")
        sys.exit(1)
