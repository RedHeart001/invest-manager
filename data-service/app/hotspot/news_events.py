"""R23 / B4：热点新闻的“截断前有界事件投影”。

`fetch_news` 为了热点卡片会把条目截到 `NEWS_LIMIT=25`，而五领域订阅需要看到
`TOPIC_LIMIT` 之前、且不被 25 条挤掉的长尾。本模块只做纯函数投影：
- 保留 title / summary / url / time / via；
- 有 URL 按 URL 去重，无 URL 按“标题＋时间”去重；
- 摘要截断，条目上限默认 200（Web 侧再按每领域 20、单批 60 收敛）；
- 不判断领域、不调用 LLM、不落库。
"""

from __future__ import annotations

from typing import Any

EVENT_PROJECTION_LIMIT = 200
TITLE_LIMIT = 200
SUMMARY_LIMIT = 500


def _clean(value: Any, limit: int) -> str:
    text = str(value or "")
    for ch in ("\u200b", "\u200c", "\u200d", "\ufeff"):
        text = text.replace(ch, "")
    return " ".join(text.split())[:limit]


def project_news_events(news: dict | None, limit: int = EVENT_PROJECTION_LIMIT) -> list[dict]:
    """把 `fetch_news` 的结果投影成有界事件列表（纯函数，零网络）。"""
    if not isinstance(news, dict):
        return []
    raw = news.get("events")
    if not isinstance(raw, list):
        raw = news.get("items")
    if not isinstance(raw, list):
        return []
    out: list[dict] = []
    seen: set[str] = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        title = _clean(item.get("title"), TITLE_LIMIT)
        summary = _clean(item.get("summary"), SUMMARY_LIMIT)
        if not title and not summary:
            continue
        url = str(item.get("url") or "").strip()
        time = str(item.get("time") or item.get("publishedAt") or "").strip()
        via = [str(x).strip() for x in (item.get("via") or []) if str(x).strip()]
        key = url or f"{title}\n{time}"
        if key in seen:
            continue
        seen.add(key)
        out.append(
            {
                "title": title or summary,
                "summary": summary,
                "url": url,
                "time": time,
                "via": list(dict.fromkeys(via)),
            }
        )
        if len(out) >= limit:
            break
    return out
