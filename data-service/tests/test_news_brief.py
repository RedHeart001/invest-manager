"""R23 / B5 离线单测：data-service 的资讯回调与简报窗口。

运行方式（无需服务在跑、零出网）：
    data-service/.venv/Scripts/python tests/test_news_brief.py

钉的是四件事：
- `newsEvents` 只走独立事件／简报端点，不混进热点 digest 落库契约；
- 事件落库成功后才请求简报；任一失败只写进 `news` 状态，不改热点结局；
- 无事件不发请求；pre/post-market 的窗口结束时间与 Web 幂等键对齐；
- 内部回调带 `x-ingest-token`（配置时）。
"""

import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")

import app.hotspot.pipeline as pl  # noqa: E402

results: list[tuple[str, bool, str]] = []


def check(name: str, cond, detail: str = "") -> None:
    results.append((name, bool(cond), detail))
    print(f"{'OK ' if cond else 'NG '} {name}" + (f"  ← {detail}" if detail and not cond else ""))


class _Resp:
    def __init__(self, body):
        self._body = body

    def raise_for_status(self):
        return None

    def json(self):
        return self._body


def _event(i: int = 1) -> dict:
    return {"title": f"事件{i}", "summary": "", "url": f"https://example.com/{i}", "via": ["cls"]}


def test_news_stage_success() -> None:
    print("[1] 事件落库 → 简报，顺序与载荷")
    calls: list[tuple[str, dict]] = []

    def fake_post(url, **kw):
        calls.append((url, kw))
        if url.endswith("/api/news/ingest"):
            return _Resp({"inserted": 3, "skipped": 1, "byDomain": {"semiconductor": 3}})
        return _Resp({"status": "done", "generatedCount": 2})

    orig = pl.requests.post
    pl.requests.post = fake_post  # type: ignore[assignment]
    try:
        out = pl._emit_news_stage([_event(1), _event(2)], "pre-market", "2026-12-11T08:30:00+08:00")
    finally:
        pl.requests.post = orig  # type: ignore[assignment]

    urls = [u for u, _ in calls]
    check("① 先 ingest 再 brief", urls == [
        pl.WEB_BASE_URL + "/api/news/ingest",
        pl.WEB_BASE_URL + "/api/news/brief",
    ], urls)
    check("② ingest 带 items/trigger/windowEnd", calls[0][1]["json"]["trigger"] == "pre-market" and len(calls[0][1]["json"]["items"]) == 2, calls[0][1]["json"])
    check("③ brief 只带同一窗口", calls[1][1]["json"] == {"windowEnd": "2026-12-11T08:30:00+08:00", "trigger": "pre-market"}, calls[1][1]["json"])
    check("④ ingest 读数进入结果", out["ingested"] == 3 and out["skipped"] == 1 and out["byDomain"]["semiconductor"] == 3, out)
    check("⑤ brief 结果进入结果", out["brief"] == {"status": "done", "generatedCount": 2}, out.get("brief"))
    check("⑥ 失败字段为空", out["error"] is None and out.get("briefError") is None, out)


def test_news_stage_failures_are_isolated() -> None:
    print("[2] 失败隔离：ingest 失败不再请求 brief")
    calls: list[str] = []

    def fail_ingest(url, **kw):
        calls.append(url)
        raise RuntimeError("web down")

    orig = pl.requests.post
    pl.requests.post = fail_ingest  # type: ignore[assignment]
    try:
        out = pl._emit_news_stage([_event(1)], "manual", "2026-12-11T09:00:00+08:00")
    finally:
        pl.requests.post = orig  # type: ignore[assignment]
    check("① 只请求了 ingest", len(calls) == 1 and calls[0].endswith("/api/news/ingest"), calls)
    check("② 错误写进 news.error", isinstance(out.get("error"), str) and "RuntimeError" in out["error"], out)
    check("③ 不伪造 brief", out["brief"] is None and out.get("briefError") is None, out)

    print("[3] 失败隔离：brief 失败不抹掉 ingest 读数")
    calls.clear()

    def fail_brief(url, **kw):
        calls.append(url)
        if url.endswith("/api/news/ingest"):
            return _Resp({"inserted": 2, "skipped": 0})
        raise RuntimeError("llm down")

    pl.requests.post = fail_brief  # type: ignore[assignment]
    try:
        out = pl._emit_news_stage([_event(1)], "manual", "2026-12-11T09:00:00+08:00")
    finally:
        pl.requests.post = orig  # type: ignore[assignment]
    check("④ ingest 读数保留", out["ingested"] == 2 and out["error"] is None, out)
    check("⑤ brief 错误单独记录", isinstance(out.get("briefError"), str) and "RuntimeError" in out["briefError"], out)


def test_news_stage_empty() -> None:
    print("[4] 无事件不请求")
    calls: list[str] = []

    def fake_post(url, **kw):
        calls.append(url)
        return _Resp({})

    orig = pl.requests.post
    pl.requests.post = fake_post  # type: ignore[assignment]
    try:
        out = pl._emit_news_stage([], "manual", "2026-12-11T09:00:00+08:00")
    finally:
        pl.requests.post = orig  # type: ignore[assignment]
    check("① 零请求", calls == [], calls)
    check("② 明确写 no-events", out["error"] == "no-events", out)


def test_emit_ingest_splits_payload() -> None:
    print("[5] emit_ingest：热点体与事件体分离")
    seen: list[tuple[str, dict, dict]] = []

    def fake_post(url, **kw):
        seen.append((url, kw["json"], kw.get("headers") or {}))
        if url.endswith("/api/hotspots/ingest"):
            return _Resp({"inserted": 2})
        if url.endswith("/api/news/ingest"):
            return _Resp({"inserted": 4, "skipped": 0})
        return _Resp({"status": "done"})

    orig_post, orig_token = pl.requests.post, pl.INGEST_TOKEN
    pl.requests.post = fake_post  # type: ignore[assignment]
    pl.INGEST_TOKEN = "secret"
    try:
        out = pl.emit_ingest(
            {
                "trigger": "pre-market",
                "items": [{"title": "热点"}],
                "newsWindowEnd": "2026-12-11T08:30:00+08:00",
                "newsEvents": [_event(1), _event(2)],
            }
        )
    finally:
        pl.requests.post = orig_post  # type: ignore[assignment]
        pl.INGEST_TOKEN = orig_token

    urls = [u for u, _, _ in seen]
    check("① 三次回调：热点 → 事件 → 简报", len(urls) == 3 and urls[0].endswith("/api/hotspots/ingest"), urls)
    check("② 热点体不含 newsEvents/newsWindowEnd", "newsEvents" not in seen[0][1] and "newsWindowEnd" not in seen[0][1], seen[0][1])
    check("③ 热点体本身保持原样", seen[0][1]["items"] == [{"title": "热点"}], seen[0][1])
    check("④ 事件走独立端点", seen[1][0].endswith("/api/news/ingest") and len(seen[1][1]["items"]) == 2, seen[1])
    check("⑤ 窗口透传给简报", seen[2][1]["windowEnd"] == "2026-12-11T08:30:00+08:00", seen[2][1])
    check("⑥ token 透传", all(h.get("x-ingest-token") == "secret" for _, _, h in seen), seen)
    check("⑦ 结果保留热点与资讯两段", out["inserted"] == 2 and out["news"]["ingested"] == 4, out)


def test_news_stage_carries_failures_and_started_at() -> None:
    """批2／C3：`sourceFailures` 与 `startedAt` 随 ingest body 送给采集账。

    这两个字段是 `/news`「本期来源失败」与账本耗时的唯一来源：不送就等于账本里那两处
    永远是「不知道」（而 UI 会因此不敢说话）。空值不送——「没送」与「送了空」在账本里
    必须能区分（前者标 `startedAtSource=unknown`）。
    """
    print("[7] ingest body 携带 sourceFailures 与 startedAt")
    calls: list[tuple[str, dict]] = []

    def fake_post(url, **kw):
        calls.append((url, kw["json"]))
        if url.endswith("/api/news/ingest"):
            return _Resp({"inserted": 2, "skipped": 0})
        return _Resp({"status": "done"})

    orig = pl.requests.post
    pl.requests.post = fake_post  # type: ignore[assignment]
    try:
        pl._emit_news_stage(
            [_event(1)],
            "post-market",
            "2026-12-11T16:30:00+08:00",
            source_failures=[{"source": "tavily", "reason": "未配置 SEARCH_API_KEY"}],
            started_at="2026-12-11T16:30:02+08:00",
        )
    finally:
        pl.requests.post = orig  # type: ignore[assignment]

    ingest = calls[0][1]
    check("① 失败逐条送出去（结构，不是文案）",
          ingest.get("sourceFailures") == [{"source": "tavily", "reason": "未配置 SEARCH_API_KEY"}], ingest)
    check("② 采集起点送出去（不是 Web 处理回调的时刻）",
          ingest.get("startedAt") == "2026-12-11T16:30:02+08:00", ingest)
    check("③ 原有三个键一字不动",
          ingest.get("trigger") == "post-market" and ingest.get("windowEnd") == "2026-12-11T16:30:00+08:00"
          and len(ingest.get("items") or []) == 1, ingest)

    # 缺省不送：老调用点零改动，账本据「有没有这个键」区分未知与空。
    calls.clear()
    orig = pl.requests.post
    pl.requests.post = fake_post  # type: ignore[assignment]
    try:
        pl._emit_news_stage([_event(1)], "manual", "2026-12-11T09:00:00+08:00")
    finally:
        pl.requests.post = orig  # type: ignore[assignment]
    body = calls[0][1]
    check("④ 不传时不出现这两个键（缺省不编值）",
          "sourceFailures" not in body and "startedAt" not in body, body)


def test_emit_ingest_strips_news_ledger_keys() -> None:
    """批2：`newsSourceFailures`／`newsStartedAt` 与 `newsEvents` 一样只走事件端点。"""
    print("[8] emit_ingest：采集账原料不进热点落库体")
    seen: list[tuple[str, dict]] = []

    def fake_post(url, **kw):
        seen.append((url, kw["json"]))
        if url.endswith("/api/hotspots/ingest"):
            return _Resp({"inserted": 1})
        if url.endswith("/api/news/ingest"):
            return _Resp({"inserted": 3, "skipped": 0})
        return _Resp({"status": "done"})

    orig = pl.requests.post
    pl.requests.post = fake_post  # type: ignore[assignment]
    try:
        pl.emit_ingest(
            {
                "trigger": "post-market",
                "items": [{"title": "热点"}],
                "newsWindowEnd": "2026-12-11T16:30:00+08:00",
                "newsEvents": [_event(1)],
                "newsSourceFailures": [{"source": "cls", "reason": "timeout"}],
                "newsStartedAt": "2026-12-11T16:30:02+08:00",
            }
        )
    finally:
        pl.requests.post = orig  # type: ignore[assignment]

    hotspot_body = seen[0][1]
    news_body = seen[1][1]
    check("① 热点落库体里没有这三枚采集账键",
          not any(k in hotspot_body for k in ("newsEvents", "newsWindowEnd", "newsSourceFailures", "newsStartedAt")),
          hotspot_body)
    check("② 事件端点收到失败与起点",
          news_body.get("sourceFailures") == [{"source": "cls", "reason": "timeout"}]
          and news_body.get("startedAt") == "2026-12-11T16:30:02+08:00", news_body)


def test_retention_stage_only_on_post_market() -> None:
    """批2／决策 0 (A)：90 天清理只挂 post-market 轮收尾。"""
    print("[9] 留存清理：只在盘后轮跑")

    def run(trigger: str) -> tuple[dict, list[str]]:
        urls: list[str] = []

        def fake_post(url, **kw):
            urls.append(url)
            return _Resp({"evidenceLinks": 1, "digests": 2, "newsItems": 3, "observations": 4})

        orig = pl.requests.post
        pl.requests.post = fake_post  # type: ignore[assignment]
        try:
            out = pl._emit_retention_stage(trigger)
        finally:
            pl.requests.post = orig  # type: ignore[assignment]
        return out, urls

    post, post_urls = run("post-market")
    check("① 盘后轮发一次清理", post_urls == [pl.WEB_BASE_URL + "/api/news/retention"], post_urls)
    check("② 清理读数原样带回", post.get("newsItems") == 3 and post.get("ok") is True, post)

    for other in ("pre-market", "manual", "startup-catchup"):
        out, urls = run(other)
        check(f"③ {other} 轮不发清理（零写库）", urls == [] and out.get("skipped") is True, (urls, out))


def test_retention_failure_does_not_touch_result() -> None:
    """清理失败只写进 `retention.error`，热点结局一字不动。"""
    print("[10] 留存清理失败隔离")

    def fail_post(url, **kw):
        raise RuntimeError("web down")

    orig = pl.requests.post
    pl.requests.post = fail_post  # type: ignore[assignment]
    try:
        out = pl._emit_retention_stage("post-market")
    finally:
        pl.requests.post = orig  # type: ignore[assignment]
    check("① 错误进 retention.error，不抛",
          out.get("ok") is False and "RuntimeError" in (out.get("error") or ""), out)


def test_brief_window_shape() -> None:
    print("[6] 简报窗口形状")
    pre = pl._brief_window_end("pre-market")
    post = pl._brief_window_end("post-market")
    manual = pl._brief_window_end("manual")
    check("① 盘前落在 08:30:00", pre.endswith("T08:30:00+08:00"), pre)
    check("② 盘后落在 16:30:00", post.endswith("T16:30:00+08:00"), post)
    check("③ 手动按 30 分钟对齐", bool(re.fullmatch(r"T\d{2}:(00|30):00\+08:00", manual[10:])), manual)


if __name__ == "__main__":
    test_news_stage_success()
    test_news_stage_failures_are_isolated()
    test_news_stage_empty()
    test_emit_ingest_splits_payload()
    test_news_stage_carries_failures_and_started_at()
    test_emit_ingest_strips_news_ledger_keys()
    test_retention_stage_only_on_post_market()
    test_retention_failure_does_not_touch_result()
    test_brief_window_shape()
    fails = [x for x in results if not x[1]]
    print(f"\n===== {len(results) - len(fails)}/{len(results)} 通过 =====")
    if fails:
        print("失败项：")
        for name, _, detail in fails:
            print(f"  - {name}: {detail[:160]}")
    sys.exit(1 if fails else 0)
