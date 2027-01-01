"""task-15 回归测试：P2-3 热点硬预算、P2-4 Tavily 时间/merge、P3-9 共享 overseas session。

运行：PYTHONPATH=. .venv/Scripts/python -m pytest tests/test_review_hotspot.py -q
"""

from __future__ import annotations

import os
import sys
import tempfile
import types
from contextlib import ExitStack
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app.hotspot.pipeline as pl  # noqa: E402
import app.utils.http as http  # noqa: E402

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")


class _Clock:
    """可控单调时钟；pipeline 只用 monotonic 做预算、用 time 做耗时字段。"""

    def __init__(self, now: float = 100.0) -> None:
        self.now = now

    def monotonic(self) -> float:
        return self.now

    def time(self) -> float:
        return 1_700_000_000.0 + (self.now - 100.0)

    def advance_to(self, value: float) -> None:
        self.now = max(self.now, value)


class _Resp:
    def __init__(self, body=None) -> None:
        self._body = {} if body is None else body

    def raise_for_status(self) -> None:
        return None

    def json(self):
        return self._body


class _FakeSession:
    def __init__(self, handler) -> None:
        self.handler = handler
        self.posts: list[tuple[str, dict]] = []
        self.closed = 0

    def post(self, url, **kw):
        self.posts.append((url, kw))
        return self.handler(url, kw)

    def close(self) -> None:
        self.closed += 1


# ---------- P2-4：时间解析与合并 ----------


def test_parse_news_time_iso_and_rfc2822() -> None:
    assert pl.parse_news_time("2026-12-30T10:00:00+08:00") == "2026-12-30T02:00:00Z"
    assert pl.parse_news_time("2026-12-30T10:00:00Z") == "2026-12-30T10:00:00Z"
    assert pl.parse_news_time("2026-12-30 10:00:00") == "2026-12-30T02:00:00Z"
    # RFC-2822：带偏移按偏移换算；GMT=UTC；naive 回退按 UTC（不是北京）
    assert pl.parse_news_time("Thu, 31 Dec 2026 10:00:00 +0800") == "2026-12-31T02:00:00Z"
    assert pl.parse_news_time("Thu, 31 Dec 2026 02:00:00 GMT") == "2026-12-31T02:00:00Z"
    assert pl.parse_news_time("Thu, 31 Dec 2026 10:00:00") == "2026-12-31T10:00:00Z"
    assert pl.parse_news_time("Wed, 30 Dec 2026 21:00:00 -0500") == "2026-12-31T02:00:00Z"
    for bad in ("", "   ", "2026-12-30", "2026-02-30", "not a date", "2026-12-30 10:00:00 发布", None, 123):
        assert pl.parse_news_time(bad) is None, bad


def test_merge_news_keeps_valid_incumbent_time_on_replacement() -> None:
    attempts = [
        {
            "source": "eastmoney-news",
            "error": None,
            "items": [
                {
                    "title": "央行宣布降准释放长期流动性",
                    "summary": "短",
                    "url": "https://a/1",
                    "time": "2026-12-30T02:00:00Z",
                }
            ],
        },
        {
            "source": "tavily",
            "error": None,
            "items": [
                {
                    "title": "央行宣布降准释放长期流动性",
                    "summary": "更长更完整的摘要",
                    "url": "https://b/2",
                    "time": "not-a-time",
                }
            ],
        },
    ]
    out = pl.merge_news(attempts)
    assert len(out["items"]) == 1
    it = out["items"][0]
    assert it["url"] == "https://b/2" and it["summary"] == "更长更完整的摘要"
    assert it["time"] == "2026-12-30T02:00:00Z"
    assert it["via"] == ["eastmoney-news", "tavily"]
    assert out["stats"]["mergedAway"] == 1

    # 候选时间有效时按候选覆盖
    attempts[1]["items"][0]["time"] = "2026-12-31T02:00:00Z"
    out2 = pl.merge_news(attempts)
    assert out2["items"][0]["time"] == "2026-12-31T02:00:00Z"

    # 原有链接优先逻辑不变：无链接的长摘要不能顶掉带链接的 incumbent
    attempts3 = [
        {
            "source": "eastmoney-news",
            "error": None,
            "items": [
                {
                    "title": "央行宣布降准释放长期流动性",
                    "summary": "短",
                    "url": "https://a/1",
                    "time": "2026-12-30T02:00:00Z",
                }
            ],
        },
        {
            "source": "cls",
            "error": None,
            "items": [
                {
                    "title": "央行宣布降准释放长期流动性",
                    "summary": "长很多很多摘要",
                    "url": "",
                    "time": "2026-12-31T02:00:00Z",
                }
            ],
        },
    ]
    out3 = pl.merge_news(attempts3)
    assert out3["items"][0]["url"] == "https://a/1"
    assert out3["items"][0]["time"] == "2026-12-30T02:00:00Z"


# ---------- P2-4 + P3-9：Tavily 请求体、时间字段与共享会话 ----------


def test_tavily_include_published_date_and_shared_session() -> None:
    def handler(url, kw):
        assert url == "https://api.tavily.com/search"
        assert kw["json"]["include_published_date"] is True
        assert kw["json"]["topic"] == "news"
        assert kw["timeout"] == 25.0
        if kw["json"]["query"].startswith("今日"):
            return _Resp(
                {
                    "results": [
                        {
                            "title": "A",
                            "content": "x" * 300,
                            "url": "https://a",
                            "published_date": "Thu, 31 Dec 2026 10:00:00 +0800",
                        },
                        {
                            "title": "B",
                            "content": "b",
                            "url": "https://b",
                            "published_date": "2026-12-30T02:00:00Z",
                        },
                    ]
                }
            )
        return _Resp(
            {
                "results": [
                    {
                        "title": "B2",
                        "content": "b2",
                        "url": "https://b",
                        "published_date": "2026-12-30T03:00:00Z",
                    },
                    {"title": "C", "content": "c", "url": "https://c", "published_date": ""},
                ]
            }
        )

    fake = _FakeSession(handler)
    with patch.object(http, "_overseas_session", fake), patch.object(
        pl, "search_api_key", return_value="test-key"
    ):
        before = pl.overseas_session()
        assert before is fake
        out1 = pl._tavily(6)
        assert pl.overseas_session() is before
        assert fake.closed == 0
        assert [i["title"] for i in out1] == ["A", "B", "C"]
        assert out1[0]["summary"] == "x" * 200
        assert out1[0]["time"] == "Thu, 31 Dec 2026 10:00:00 +0800"
        assert out1[2]["time"] == ""
        assert len(fake.posts) == 2

        # 共享会话可继续复用（旧实现 finally s.close() 会在这里露馅）
        out2 = pl._tavily(6)
        assert [i["title"] for i in out2] == ["A", "B", "C"]
        assert pl.overseas_session() is before
        assert fake.closed == 0
        assert len(fake.posts) == 4

        # 只有显式 reset 才关闭并丢弃
        http.reset_overseas_session()
        assert fake.closed == 1
        assert http._overseas_session is None


def test_tavily_timeout_and_later_query_skipped_when_budget_exhausted() -> None:
    clock = _Clock(100.0)
    deadline = 107.0
    posts: list[dict] = []

    def handler(url, kw):
        posts.append(kw)
        clock.advance_to(deadline)
        return _Resp(
            {
                "results": [
                    {
                        "title": "A",
                        "content": "a",
                        "url": "https://a",
                        "published_date": "2026-12-30T02:00:00Z",
                    }
                ]
            }
        )

    fake = _FakeSession(handler)
    with patch.object(pl, "time", clock), patch.object(http, "_overseas_session", fake), patch.object(
        pl, "search_api_key", return_value="k"
    ):
        with pl._deadline_scope(deadline):
            out = pl._tavily(6)
        assert [i["title"] for i in out] == ["A"]
        assert len(posts) == 1
        assert posts[0]["timeout"] == 7.0
        assert fake.closed == 0

        # 预算已尽：第二条查询不发请求；若一条都没到货则显式失败
        with pl._deadline_scope(deadline):
            try:
                pl._tavily(6)
            except TimeoutError:
                pass
            else:
                raise AssertionError("budget exhausted must raise TimeoutError")
        assert len(posts) == 1


# ---------- P2-3：看门狗/限速器截断、fetch 与 map 硬预算 ----------


def test_ak_guarded_and_em_acquire_truncate_wait() -> None:
    clock = _Clock(100.0)
    calls: list[tuple[float, str]] = []

    def fake_rwt(fn, seconds, name="external-call"):
        calls.append((seconds, name))
        return fn(), None

    class _Lim:
        def __init__(self) -> None:
            self.timeouts: list[float] = []

        def acquire(self, timeout=None):
            self.timeouts.append(timeout)
            return True

    lim = _Lim()
    with patch.object(pl, "time", clock), patch.object(pl, "run_with_timeout", fake_rwt), patch.object(
        pl, "_EM", lim
    ):
        with pl._deadline_scope(105.0):
            assert pl._ak_guarded(lambda: "ok", 45.0, "guarded") == "ok"
            assert calls == [(5.0, "guarded")]
            assert pl._acquire_em() is True
            assert lim.timeouts == [5.0]

        clock.advance_to(105.0)
        with pl._deadline_scope(105.0):
            try:
                pl._ak_guarded(lambda: "never", 45.0, "guarded")
            except RuntimeError as e:
                assert isinstance(e.__cause__, TimeoutError)
            else:
                raise AssertionError("budget exhausted must fail without starting watchdog")
            assert pl._acquire_em() is None
        assert calls == [(5.0, "guarded")]
        assert lim.timeouts == [5.0]

        # 无预算时默认值不变
        assert pl._ak_guarded(lambda: "ok", 45.0, "guarded") == "ok"
        assert calls[-1] == (45.0, "guarded")
        assert pl._acquire_em(15.0) is True
        assert lim.timeouts[-1] == 15.0


def test_fetch_news_merges_arrived_and_skips_remaining_when_budget_exhausted() -> None:
    clock = _Clock(100.0)
    deadline = 105.0
    calls: list[tuple] = []
    waits: list[float] = []
    orig_rwt = pl.run_with_timeout

    def rec_rwt(fn, seconds, name="external-call"):
        waits.append(seconds)
        return orig_rwt(fn, seconds, name)

    def em(limit):
        calls.append(("eastmoney-news", limit, pl._budget_remaining()))
        clock.advance_to(deadline)
        return [
            {
                "title": "东财快讯：政策利好落地",
                "summary": "已到货的新闻",
                "url": "https://em/1",
                "time": "2026-12-30T02:00:00Z",
            }
        ]

    def cls(limit):
        calls.append(("cls", limit, None))
        raise AssertionError("cls must not start after budget exhausted")

    def tav(limit):
        calls.append(("tavily", limit, None))
        raise AssertionError("tavily must not start after budget exhausted")

    with patch.object(pl, "time", clock), patch.object(pl, "run_with_timeout", rec_rwt), patch.object(
        pl, "_em_global_news", em
    ), patch.object(pl, "_cls_telegraph", cls), patch.object(pl, "_tavily", tav), patch.object(
        pl, "search_api_key", return_value="k"
    ):
        news = pl.fetch_news(deadline=deadline)
        assert pl._DEADLINE.get() is None

    assert calls == [("eastmoney-news", pl.NEWS_LIMIT, 5.0)]
    assert waits == [5.0]
    assert news["sources"] == ["eastmoney-news"]
    assert [i["title"] for i in news["items"]] == ["东财快讯：政策利好落地"]
    assert news["items"][0]["via"] == ["eastmoney-news"]
    assert news["degraded"] is True
    assert news["stats"]["perSource"] == {"eastmoney-news": 1}
    assert len(news["missing"]) == 2
    assert [f["source"] for f in news["failures"]] == ["cls", "tavily"]
    assert all("pipeline 预算已尽，未尝试" in f["reason"] for f in news["failures"])


def test_map_board_products_stops_after_budget_exhausted() -> None:
    clock = _Clock(100.0)
    deadline = 103.0

    class _Lim:
        def __init__(self) -> None:
            self.timeouts: list[float] = []
            self.success = 0
            self.failure = 0

        def acquire(self, timeout=None):
            self.timeouts.append(timeout)
            return True

        def on_success(self) -> None:
            self.success += 1

        def on_failure(self) -> None:
            self.failure += 1

    lim = _Lim()
    calls: list[str] = []

    def cons(symbol):
        calls.append(symbol)
        clock.advance_to(deadline)
        raise TimeoutError("slow board leg")

    ak = types.SimpleNamespace(
        stock_board_concept_cons_em=cons,
        stock_board_industry_cons_em=cons,
    )
    sina_calls: list[str] = []

    def sina(board, limit):
        sina_calls.append(board)
        raise AssertionError("budget exhausted must not call sina")

    with patch.object(pl, "time", clock), patch.object(pl, "_EM", lim), patch.object(
        pl, "_board_code", return_value=None
    ), patch.object(pl, "_sina_board_products", sina), patch.dict(sys.modules, {"akshare": ak}):
        with pl._deadline_scope(deadline):
            mapped = pl.map_board_products("人工智能", 6)

    assert lim.timeouts == [3.0]
    assert calls == ["人工智能"]
    assert sina_calls == []
    assert mapped["stocks"] == [] and mapped["source"] == "none"
    assert "pipeline 预算已尽" in mapped["note"]
    assert mapped["pathForms"] == ["name"]
    assert mapped["legOutcomes"] == ["em-concept:TimeoutError"]
    assert lim.failure == 1 and lim.success == 0


# ---------- P2-3：run_pipeline / scheduler / 落库与留存阶段 ----------


def _enter_budget_scenario(stack: ExitStack, clock: _Clock, calls: list, waits: list | None = None):
    """真实 fetch_news（首源慢腿耗尽预算）＋下游阶段一律禁跑。"""
    orig_rwt = pl.run_with_timeout

    def rec_rwt(fn, seconds, name="external-call"):
        if waits is not None:
            waits.append(seconds)
        return orig_rwt(fn, seconds, name)

    def em(limit):
        calls.append(("eastmoney-news", limit))
        clock.advance_to(105.0)
        return [
            {
                "title": "东财快讯：政策利好落地",
                "summary": "已到货的新闻",
                "url": "https://em/1",
                "time": "2026-12-30T02:00:00Z",
            }
        ]

    def forbidden(name):
        def _fn(*a, **kw):
            calls.append((name, a, kw))
            raise AssertionError(f"{name} must not run after budget exhausted")

        return _fn

    stack.enter_context(patch.object(pl, "time", clock))
    stack.enter_context(patch.object(pl, "run_with_timeout", rec_rwt))
    stack.enter_context(patch.object(pl, "_em_global_news", em))
    stack.enter_context(patch.object(pl, "_cls_telegraph", forbidden("cls")))
    stack.enter_context(patch.object(pl, "_tavily", forbidden("tavily")))
    stack.enter_context(patch.object(pl, "search_api_key", return_value="k"))
    stack.enter_context(patch.object(pl, "structure_topics", forbidden("structure_topics")))
    stack.enter_context(patch.object(pl, "build_items", forbidden("build_items")))
    stack.enter_context(patch.object(pl, "emit_ingest", forbidden("emit_ingest")))
    stack.enter_context(patch.object(pl, "_emit_retention_stage", forbidden("_emit_retention_stage")))
    stack.enter_context(patch.object(pl.requests, "post", forbidden("requests.post")))
    stack.enter_context(patch.dict(os.environ, {"HOTSPOT_PIPELINE_TIMEOUT_S": "5"}))


def test_run_pipeline_skips_remaining_stages_and_records_budget() -> None:
    clock = _Clock(100.0)
    calls: list = []
    waits: list[float] = []
    with ExitStack() as stack:
        _enter_budget_scenario(stack, clock, calls, waits)
        result = pl.run_pipeline("test")

    assert waits == [5.0]
    assert not [c for c in calls if c[0] != "eastmoney-news"], calls
    assert result["budgetExhausted"] is True
    assert result["skippedStages"] == [
        "structure",
        "build",
        "ingest",
        "news-ingest",
        "brief",
        "retention",
    ]
    assert "pipeline 预算耗尽" in result["note"] and "已跳过" in result["note"]
    assert result["topics"] == 0
    assert result["engine"] == "none"
    assert result["ingested"] == 0
    assert result["retention"] == {"skipped": True, "reason": "budget-exhausted"}
    assert result["newsSources"] == ["eastmoney-news"]
    assert result["newsEvents"] == 1
    assert result["newsStats"]["perSource"] == {"eastmoney-news": 1}
    assert pl._DEADLINE.get() is None


def test_scheduler_execute_releases_running_on_budget_exhaustion() -> None:
    # 延后导入并把状态文件隔离在临时目录，避免污染真实 runtime/hotspot-state.json。
    with tempfile.TemporaryDirectory(prefix="task15-hotspot-") as tmp:
        old_env = os.environ.get("HOTSPOT_STATE_FILE")
        os.environ["HOTSPOT_STATE_FILE"] = os.path.join(tmp, "hotspot-state.json")
        try:
            import app.hotspot.scheduler as hs
        finally:
            if old_env is None:
                os.environ.pop("HOTSPOT_STATE_FILE", None)
            else:
                os.environ["HOTSPOT_STATE_FILE"] = old_env

    clock = _Clock(100.0)
    calls: list = []
    saved_state = dict(hs._state)
    with ExitStack() as stack:
        stack.enter_context(patch.object(hs, "_write_state", lambda: True))
        stack.enter_context(patch.object(hs, "run_pipeline", pl.run_pipeline))
        _enter_budget_scenario(stack, clock, calls)
        hs._state["running"] = True
        try:
            result = hs._execute("test")
            running_after = hs._state["running"]
        finally:
            hs._state.clear()
            hs._state.update(saved_state)

    assert "error" not in result, result
    assert result["budgetExhausted"] is True
    assert result["skippedStages"][-1] == "retention"
    assert running_after is False
    assert not [c for c in calls if c[0] != "eastmoney-news"], calls


def test_emit_news_and_retention_respect_deadline() -> None:
    clock = _Clock(100.0)
    posts: list[tuple[str, dict]] = []

    def post(url, **kw):
        posts.append((url, kw))
        if url.endswith("/api/news/ingest"):
            return _Resp({"inserted": 2, "skipped": 0, "byDomain": {"x": 2}})
        if url.endswith("/api/news/brief"):
            return _Resp({"ok": True})
        if url.endswith("/api/news/retention"):
            return _Resp({"deleted": 4})
        raise AssertionError(url)

    with patch.object(pl, "time", clock), patch.object(pl.requests, "post", post):
        deadline = 105.0
        with pl._deadline_scope(deadline):
            out = pl._emit_news_stage([{"title": "a"}], "test", "2026-12-30T07:00:00Z")
            assert out["ingested"] == 2
            assert out["brief"] == {"ok": True}
            assert [p[0].rsplit("/", 1)[-1] for p in posts] == ["ingest", "brief"]
            # 30s ingest 与 120s 简报都按剩余 5s 截断
            assert [p[1]["timeout"] for p in posts] == [5.0, 5.0]

            clock.advance_to(deadline)
            posts.clear()
            out2 = pl._emit_news_stage([{"title": "a"}], "test", "2026-12-30T07:00:00Z")
            assert out2["error"] and "预算" in out2["error"]
            assert out2["budgetExhausted"] is True
            assert out2["skippedStages"] == ["news-ingest", "brief"]
            assert posts == []
            ret = pl._emit_retention_stage("post-market")
            assert ret == {"skipped": True, "reason": "budget-exhausted"}
            assert posts == []

        # 留存：剩余 10s 截断 30s timeout；预算尽时不发请求
        clock2 = _Clock(100.0)
        posts.clear()
        with patch.object(pl, "time", clock2), patch.object(pl.requests, "post", post):
            with pl._deadline_scope(110.0):
                ret2 = pl._emit_retention_stage("post-market")
            assert ret2["ok"] is True and ret2["deleted"] == 4
            assert len(posts) == 1
            assert posts[0][0].endswith("/api/news/retention")
            assert posts[0][1]["timeout"] == 10.0

        # 新闻 ingest 已到货、但把预算耗尽 ⇒ 简报不再发请求
        clock3 = _Clock(100.0)
        posts.clear()

        def post_slow_ingest(url, **kw):
            posts.append((url, kw))
            if url.endswith("/api/news/ingest"):
                clock3.advance_to(110.0)
                return _Resp({"inserted": 1})
            raise AssertionError("brief must be skipped after ingest exhausts budget")

        with patch.object(pl, "time", clock3), patch.object(pl.requests, "post", post_slow_ingest):
            with pl._deadline_scope(110.0):
                out3 = pl._emit_news_stage([{"title": "a"}], "test", "2026-12-30T07:00:00Z")
        assert out3["ingested"] == 1
        assert out3["brief"] == {"skipped": True, "reason": "budget-exhausted"}
        assert "预算" in out3["briefError"]
        assert out3["budgetExhausted"] is True and out3["skippedStages"] == ["brief"]
        assert len(posts) == 1 and posts[0][1]["timeout"] == 10.0


def test_emit_ingest_respects_deadline_and_skips_news_callback() -> None:
    clock = _Clock(100.0)
    posts: list[tuple[str, dict]] = []
    payload = {
        "date": "2026-12-30",
        "trigger": "test",
        "engine": "keyword",
        "newsSources": ["cls"],
        "degraded": False,
        "note": None,
        "items": [],
        "newsEvents": [
            {"title": "a", "summary": "b", "url": "", "time": "", "via": ["cls"]}
        ],
        "newsWindowEnd": "2026-12-30T07:00:00Z",
        "newsSourceFailures": [],
        "newsStartedAt": "2026-12-30T00:00:00+08:00",
    }

    def post(url, **kw):
        posts.append((url, kw))
        if url.endswith("/api/hotspots/ingest"):
            clock.advance_to(110.0)
            return _Resp({"inserted": 3})
        raise AssertionError("news endpoint must be skipped after budget exhausted")

    with patch.object(pl, "time", clock), patch.object(pl.requests, "post", post):
        with pl._deadline_scope(110.0):
            body = pl.emit_ingest(payload)
        assert body["inserted"] == 3
        assert body["news"]["budgetExhausted"] is True
        assert body["news"]["skippedStages"] == ["news-ingest", "brief"]
        assert body["news"]["error"] and "预算" in body["news"]["error"]
        assert len(posts) == 1
        assert posts[0][0].endswith("/api/hotspots/ingest")
        assert posts[0][1]["timeout"] == 10.0
        assert "newsEvents" not in posts[0][1]["json"]

        # 进入前预算已尽：热点落库也不发请求
        posts.clear()
        with pl._deadline_scope(110.0):
            try:
                pl.emit_ingest(payload)
            except TimeoutError as e:
                assert "预算" in str(e)
            else:
                raise AssertionError("expected TimeoutError")
        assert posts == []


def test_run_pipeline_does_not_mark_completed_brief_as_skipped() -> None:
    """预算在回调返回时耗尽：简报已成功，不得误记入 skippedStages。"""
    clock = _Clock(100.0)
    deadline = 105.0
    calls: list[str] = []

    def fake_emit(payload):
        calls.append("emit_ingest")
        clock.advance_to(deadline)
        return {
            "inserted": 1,
            "news": {"ingested": 1, "brief": {"ok": True}, "error": None},
        }

    news = {
        "items": [{"title": "a", "summary": "b", "url": "https://a", "time": "", "via": ["cls"]}],
        "sources": ["cls"],
        "degraded": False,
        "note": None,
        "stats": {},
        "samples": {},
        "failures": [],
    }

    def forbidden_retention(*a, **kw):
        calls.append("retention")
        raise AssertionError("retention must be skipped")

    with patch.object(pl, "time", clock), patch.dict(
        os.environ, {"HOTSPOT_PIPELINE_TIMEOUT_S": "5"}
    ), patch.object(pl, "fetch_news", return_value=news), patch.object(
        pl, "project_news_events", return_value=[{"title": "a"}]
    ), patch.object(
        pl,
        "structure_topics",
        return_value={"topics": [{"title": "t", "summary": "s", "boards": []}], "engine": "llm", "note": None},
    ), patch.object(
        pl,
        "build_items",
        return_value=(
            [{"title": "t", "summary": "s", "boardTags": [], "sourceUrls": [], "publishedAt": None, "relatedCodes": []}],
            [],
            {**pl._board_path_stats([]), "legs": pl._board_leg_stats([])},
        ),
    ), patch.object(pl, "emit_ingest", side_effect=fake_emit), patch.object(
        pl, "_emit_retention_stage", side_effect=forbidden_retention
    ):
        result = pl.run_pipeline("post-market")

    assert calls == ["emit_ingest"]
    assert result["budgetExhausted"] is True
    assert result["news"]["brief"] == {"ok": True}
    assert "brief" not in result["skippedStages"]
    assert result["skippedStages"] == ["retention"]
    assert result["retention"] == {"skipped": True, "reason": "budget-exhausted"}
    assert "已跳过：retention" in result["note"] and "brief" not in result["note"]


if __name__ == "__main__":
    # gate.mjs 逐套直接运行文件并解析本汇总行；pytest 风格的测试函数在直跑时逐个调用。
    import traceback

    _tests = [(name, fn) for name, fn in list(globals().items()) if name.startswith("test_") and callable(fn)]
    _failed = 0
    for _name, _fn in _tests:
        try:
            _fn()
        except Exception:
            _failed += 1
            print(f"FAIL: {_name}")
            traceback.print_exc()
    print(f"\n===== {len(_tests) - _failed}/{len(_tests)} 通过 =====")
    if _failed:
        raise SystemExit(1)
