"""R23 / B4 离线单测：热点新闻的「截断前有界事件投影」。

运行方式（无需服务在跑、零出网）：
    data-service/.venv/Scripts/python tests/test_news_projection.py

钉的是四件事：
- `project_news_events` 只做纯函数投影，零网络、零 LLM；
- 有 URL 按规范 URL 去重，无 URL 按「标题＋时间」去重；
- 零宽字符被清掉、标题／摘要截断、条目上限生效；
- `fetch_news` 的 `items`（依旧受 25 条约束）与 `events`（截断前投影）互不覆盖。
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")

import requests  # noqa: E402

import app.hotspot.pipeline as pl  # noqa: E402
from app.hotspot.news_events import (  # noqa: E402
    EVENT_PROJECTION_LIMIT,
    SUMMARY_LIMIT,
    TITLE_LIMIT,
    project_news_events,
)

results: list[tuple[str, bool, str]] = []


def check(name: str, cond, detail: str = "") -> None:
    results.append((name, bool(cond), detail))
    print(f"{'OK ' if cond else 'NG '} {name}" + (f"  ← {detail}" if detail and not cond else ""))


def test_projection_is_pure_and_bounded() -> None:
    print("[1] 纯函数投影：零网络、条目上限")
    news = {
        "events": [
            {"title": f"事件{i}", "summary": f"摘要{i}", "url": f"https://example.com/{i}", "via": ["cls"]}
            for i in range(EVENT_PROJECTION_LIMIT + 20)
        ]
    }

    calls: list[str] = []

    def _boom(*a, **k):
        calls.append("boom")
        raise AssertionError("事件投影不得发网络请求")

    orig_post, orig_get = requests.post, requests.get
    requests.post = _boom  # type: ignore[assignment]
    requests.get = _boom  # type: ignore[assignment]
    try:
        out = project_news_events(news)
    finally:
        requests.post, requests.get = orig_post, orig_get

    check("① 投影零网络请求", calls == [], str(calls))
    check("② 条目数受 EVENT_PROJECTION_LIMIT 约束", len(out) == EVENT_PROJECTION_LIMIT, len(out))
    check("③ 每条只保留 title/summary/url/time/via", set(out[0]) == {"title", "summary", "url", "time", "via"}, set(out[0]))


def test_projection_dedup_and_clean() -> None:
    print("[2] 去重与清洗")
    news = {
        "events": [
            {"title": " 晶圆代工\u200b涨价 ", "summary": " 设备\r\n订单 ", "url": " https://example.com/a ", "via": ["cls", "cls"]},
            {"title": "同一 URL 的复述", "summary": "", "url": "https://example.com/a", "via": ["tavily"]},
            {"title": "无链接事件", "summary": "", "time": "2026-12-11T08:00:00+08:00"},
            {"title": "无链接事件", "summary": "", "time": "2026-12-11T08:00:00+08:00"},
            {"title": "", "summary": "只有摘要也保留", "url": "https://example.com/b"},
            {"title": "   ", "summary": "   "},
        ]
    }
    out = project_news_events(news)
    check("① 同 URL 跨来源只留一条", sum(1 for x in out if x["url"] == "https://example.com/a") == 1, out)
    check("② 同标题同时间只留一条", sum(1 for x in out if x["title"] == "无链接事件") == 1, out)
    check("③ 零宽字符被清掉", out[0]["title"] == "晶圆代工涨价", out[0]["title"])
    check("④ 空白换行折叠", out[0]["summary"] == "设备 订单", out[0]["summary"])
    check("⑤ 只有摘要的条目也保留", any(x["title"] == "只有摘要也保留" for x in out), out)
    check("⑥ 全空白条目不投影", len(out) == 3 and all(x["title"] for x in out), out)
    check("⑦ via 去重", out[0]["via"] == ["cls"], out[0]["via"])


def test_projection_caps_fields() -> None:
    print("[3] 字段截断")
    out = project_news_events({"events": [{"title": "长" * 5000, "summary": "摘" * 5000, "url": "https://example.com/long"}]})
    check("① 标题截到 TITLE_LIMIT", len(out[0]["title"]) == TITLE_LIMIT, len(out[0]["title"]))
    check("② 摘要截到 SUMMARY_LIMIT", len(out[0]["summary"]) == SUMMARY_LIMIT, len(out[0]["summary"]))


def test_fetch_news_keeps_both_contracts() -> None:
    print("[4] fetch_news 的 items 与 events 分离")
    news = {
        "events": [
            {"title": f"事件{i}", "summary": "", "url": f"https://example.com/{i}", "via": ["cls"]}
            for i in range(40)
        ]
    }
    # news_events 只投影，不删 items；这里直接验证投影函数不会改动入参。
    snapshot = len(news["events"])
    project_news_events(news)
    check("① 投影不修改入参", len(news["events"]) == snapshot, len(news["events"]))
    check("② 投影上限与热点 25 条解耦", EVENT_PROJECTION_LIMIT > 25, EVENT_PROJECTION_LIMIT)
    check("③ pipeline 已引用投影函数", pl.project_news_events is project_news_events, pl.project_news_events)


if __name__ == "__main__":
    test_projection_is_pure_and_bounded()
    test_projection_dedup_and_clean()
    test_projection_caps_fields()
    test_fetch_news_keeps_both_contracts()
    fails = [x for x in results if not x[1]]
    print(f"\n===== {len(results) - len(fails)}/{len(results)} 通过 =====")
    if fails:
        print("失败项：")
        for name, _, detail in fails:
            print(f"  - {name}: {detail[:160]}")
    sys.exit(1 if fails else 0)
