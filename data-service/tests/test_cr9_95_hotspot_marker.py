"""CR9-95（#68 同族的另一半）离线单测：热点腿「今天这台机器起过一轮」的落盘判据
＋ 2026-12-26 启动新鲜度补跑（方案 A）。

背景（10-13 实测代价＝同步侧白烧 47 发东财，见 FIX-LEDGER 第 68 项）：同步侧那一半已由
CR9-94 治好（`runtime/sync-state.json`）。热点腿的形状**不同**——`_catch_up_decide` 本来
就在问一个现成的结果真值（web 的 `/api/hotspots/ingest?date=今天` 的 count），所以它不像
同步侧那样"数据落了库还重买"；它漏的是另一格：**跑过但 0 产出／失败**的那一轮，digest
计数对它永远答 0 ⇒ 每次重启都重买一整轮 pipeline（akshare＋东财＋Tavily 三源）。

处置＝同一枚 date-keyed marker 扩到热点腿，与 `lastRun`/`lastResult` 同住
`runtime/hotspot-state.json`（不新造第二份状态位），写点在 `_execute` 顶部＝**钱已被承诺
的那一刻**（被 kill 的轮也留痕；线程启动失败那一支走不到这里 ⇒ 零成本的失败不吃掉当天）。
逃出口＝`POST /hotspots/run`（手动触发不读这枚）。

2026-12-26 方案 A（`docs/PLAN.md` M1）：启动补跑不再按「星期／08:30 之前／当日已试过」
早退，改为读 web 最新 digest 的 `createdAt` 与磁盘 `lastAttemptAt`：
  · 两者都在 60 分钟新鲜窗口内才跳过；否则（含周末与 08:30 前）立即抓一轮；
  · `lastAttemptAt` 在 `_mark_attempt` 落盘，因此失败/0 产出同样计入 60 分钟冷却；
  · web 查询失败／非 2xx／响应形状异常仍跳过并置 `catchUpResolved`（C1/CR9-4 不变）。

运行方式（无需任何服务在跑、零出网）：
    PYTHONPATH=. .venv/Scripts/python tests/test_cr9_95_hotspot_marker.py
"""

import json
import os
import shutil
import sys
import tempfile
from datetime import datetime, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# CR9-14：用例名含 🔁 等非 GBK 字符，Windows GBK 控制台会 UnicodeEncodeError。
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")

# 隔离＝本套件交付物的一部分（CR9-94 那一课）：真的 `runtime/hotspot-state.json` 在正常
# 日子里就带着今天的 `lastRun`；一旦本套件的假轮把 `lastAttemptDate=今天` 写进那份真文件，
# 之后当天任何一次重启都会在新加的早退分支上跳过补跑——**静默挡掉当天合法动作**。
_TMPDIR = tempfile.mkdtemp(prefix="cr995-hotspot-marker-")
os.environ["HOTSPOT_STATE_FILE"] = os.path.join(_TMPDIR, "hotspot-state.json")
_STATE = os.environ["HOTSPOT_STATE_FILE"]
_DEFAULT_STATE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "runtime", "hotspot-state.json"
)

import app.hotspot.scheduler as hs  # noqa: E402
from app.utils.timeutil import beijing_today  # noqa: E402

results: list[tuple[str, bool, str]] = []


def check(name: str, cond, detail: str = "") -> None:
    results.append((name, bool(cond), detail))
    print(f"{'OK ' if cond else 'NG '} {name}" + (f" — {detail}" if detail and not cond else ""))


# ---------- 替身与工具 ----------


class _Recorder:
    """`run_pipeline` 的替身：记调用次数，可按剧本返回／抛异常，可在**跑的中途**读盘。"""

    def __init__(self, items=None, raises=None, mid=None):
        self.calls = 0
        self._items = [{"code": "x"}] if items is None else items
        self._raises = raises
        self._mid = mid
        self.mid_disk = None

    def __call__(self, trigger: str = "manual") -> dict:
        self.calls += 1
        if self._mid is not None:
            self.mid_disk = _read_file()  # 写点在钱之前的那一枚牙齿
        if self._raises is not None:
            raise self._raises
        return {"items": self._items, "sources": ["cls"], "source": "cls",
                "missing": [], "degraded": False, "note": None, "stats": {}, "samples": {}}


class _Resp:
    def __init__(self, body, ok=True, status_code=200):
        self._body = body
        self.ok = ok
        self.status_code = status_code

    def json(self):
        if isinstance(self._body, Exception):
            raise self._body
        return self._body


class _WebQuery:
    """`requests.get` 的替身：记录 URL/params/proxies，按剧本给 `/api/hotspots` 响应或抛异常。"""

    def __init__(self, rows=None, *, raises=None, ok=True, body=None):
        self.calls = 0
        self._rows = [] if rows is None else rows
        self._raises = raises
        self._ok = ok
        self._body = body
        self.urls: list = []
        self.params_seen: list = []
        self.proxies_seen: list = []

    def __call__(self, url, params=None, timeout=None, **kw):
        self.calls += 1
        self.urls.append(url)
        self.params_seen.append(params)
        # W1（11-27）：`_catch_up_decide` 的 web 查询带 `proxies=direct_proxies()`。
        # 这里既收下它（否则 TypeError 会让整条 catch-up 判据失真），也留一份证据。
        self.proxies_seen.append(kw.get("proxies"))
        if self._raises is not None:
            raise self._raises
        payload = self._body if self._body is not None else {"date": None, "rows": self._rows}
        return _Resp(payload, ok=self._ok)


def _read_file() -> dict | None:
    try:
        with open(_STATE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def _clear_file() -> None:
    try:
        os.remove(_STATE)
    except OSError:
        pass


_CLEAN = {
    "running": False, "lastRun": None, "lastResult": None, "runs": 0,
    "catchUpResolved": None, "lastAttemptDate": None, "lastAttemptTrigger": None,
    "lastAttemptOutcome": None, "lastAttemptAt": None, "stateWriteFailed": False,
    "catchUpSkipReason": None,
}


def _reset() -> None:
    hs._state.update(_CLEAN)  # 保持 dict 身份（同步侧按模块属性读同一个对象）
    _clear_file()


def _patched(rec=None, web=None, today_seq=None):
    """把 pipeline／web 查询／`beijing_today` 换成替身，返回 restore。"""
    orig_pipe, orig_get, orig_today = hs.run_pipeline, None, hs.beijing_today
    import requests

    orig_get = requests.get
    if rec is not None:
        hs.run_pipeline = rec
    if web is not None:
        requests.get = web
    if today_seq is not None:
        box = {"i": 0}

        def _today():
            v = today_seq[min(box["i"], len(today_seq) - 1)]
            box["i"] += 1
            return v

        hs.beijing_today = _today

    def restore():
        hs.run_pipeline = orig_pipe
        requests.get = orig_get
        hs.beijing_today = orig_today

    return restore


def _run_decide(at=None, web=None, rec=None):
    """跑一次 `_catch_up_decide`（可钉时刻）；`at` 用替身时钟，其余照真码走。

    同时把 `beijing_today` 钉到 `at` 所在日期：旧实现按「当日是否试过」判断，这样反向
    验证不受运行测试的真实日期影响。
    """
    restore = _patched(rec=rec, web=web)
    orig_dt = hs.datetime
    orig_today = hs.beijing_today
    if at is not None:
        class _DT:
            @staticmethod
            def now(tz=None):
                return at

            @staticmethod
            def fromisoformat(s):
                return datetime.fromisoformat(s)

        hs.datetime = _DT  # type: ignore[assignment]
        hs.beijing_today = lambda: at.date().isoformat()
    try:
        hs._catch_up_decide()
    finally:
        hs.beijing_today = orig_today
        hs.datetime = orig_dt  # type: ignore[assignment]
        restore()


def _run_execute(rec):
    restore = _patched(rec=rec)
    hs._state["running"] = True  # 调用方（_single_flight／request_run）已认领
    try:
        return hs._execute("unit-test")
    finally:
        restore()


# ---------- A 组：写点在钱之前，收尾写真结局 ----------


def test_marked_before_pipeline_and_outcome_after() -> None:
    """①② marker 在 `run_pipeline` **之前**就落了盘，收尾把 outcome 从 running 改成真结局。"""
    _reset()
    rec = _Recorder(mid=True)
    _run_execute(rec)
    disk = rec.mid_disk or {}
    check("CR9-95①：pipeline 还没返回时盘上已有今天的 marker（写点＝钱已被承诺的那一刻）",
          disk.get("lastAttemptDate") == beijing_today()
          and disk.get("lastAttemptOutcome") == "running"
          and disk.get("lastAttemptTrigger") == "unit-test", str(disk)[:220])
    after = _read_file() or {}
    check("CR9-95②：收尾把 outcome 覆写成 completed，且日期/trigger 仍是起跑那一份",
          after.get("lastAttemptOutcome") == "completed"
          and after.get("lastAttemptDate") == beijing_today()
          and after.get("lastAttemptTrigger") == "unit-test", str(after)[:220])
    check("CR9-95②：`lastRun`/`lastResult` 那两件既有落盘没被挤掉（同一份文件两用途）",
          bool(after.get("lastRun")) and isinstance(after.get("lastResult"), dict),
          str(sorted(after.keys())))


def test_failed_and_zero_items_are_distinguishable() -> None:
    """③④ failed 与 zero-items 是两档：后者正是 digest 计数永远答 0 的那一形。"""
    _reset()
    _run_execute(_Recorder(raises=RuntimeError("boom")))
    d1 = _read_file() or {}
    check("CR9-95③：失败轮 outcome=failed，且盘上日期仍是今天（重启不该重买这一轮）",
          d1.get("lastAttemptOutcome") == "failed" and d1.get("lastAttemptDate") == beijing_today(),
          str(d1)[:200])
    _reset()
    _run_execute(_Recorder(items=[]))
    d2 = _read_file() or {}
    check("CR9-95④：跑通但 0 产出 ⇒ outcome=zero-items（与 completed 不同档，不与 failed 混读）",
          d2.get("lastAttemptOutcome") == "zero-items", str(d2)[:200])


def test_date_is_the_start_day_across_midnight() -> None:
    """⑤ 跨午夜的轮：日期沿用**起跑时**那一份（收尾不重读 `beijing_today`）。"""
    _reset()
    rec = _Recorder(mid=True)
    restore = _patched(rec=rec, today_seq=["2026-10-13", "2026-10-14"])
    hs._state["running"] = True
    try:
        hs._execute("unit-test-midnight")
    finally:
        restore()
    d = _read_file() or {}
    check("CR9-95⑤：起跑在 10-13、收尾时 `beijing_today()` 已翻到 10-14 ⇒ 盘上仍记 10-13",
          d.get("lastAttemptDate") == "2026-10-13" and d.get("lastAttemptOutcome") == "completed",
          str(d)[:200])


# ---------- B 组：启动新鲜度补跑（方案 A） ----------

NOW = datetime(2026, 12, 26, 12, 0, 0, tzinfo=hs.TZ)
STALE_DIGEST = {"createdAt": "2026-12-26T01:00:00.000Z"}  # 北京 09:00，3h 前
FRESH_DIGEST = {"createdAt": "2026-12-26T03:50:00.000Z"}  # 北京 11:50，10m 前


def test_recent_attempt_blocks_recatchup_without_web() -> None:
    """⑥ 60 分钟冷却：`lastAttemptAt` 未满窗口 ⇒ 不查 web、不重买；失败/0 产出同样算数。"""
    for outcome in ("failed", "zero-items"):
        _reset()
        hs._state.update({
            "lastAttemptDate": "2026-12-26",
            "lastAttemptTrigger": "startup-catchup",
            "lastAttemptOutcome": outcome,
            "lastAttemptAt": "2026-12-26T11:50:00+08:00",
        })
        hs._write_state()
        rec, web = _Recorder(), _WebQuery(rows=[STALE_DIGEST])
        _run_decide(at=NOW, web=web, rec=rec)
        reason = str(hs._state.get("catchUpSkipReason"))
        check(f"方案A⑥ 最近尝试（outcome={outcome}）未满 60 分钟 ⇒ 零 pipeline、零 web",
              rec.calls == 0 and web.calls == 0,
              f"pipeline={rec.calls} web={web.calls}")
        check(f"方案A⑥ outcome={outcome} 也计入冷却，原因带出 3600s 与磁盘态 outcome",
              "cooldown" in reason and "3600s" in reason and outcome in reason,
              reason[:240])


def test_fresh_window_boundary() -> None:
    """⑥b 边界：59m59s 仍跳过；满 60m 即放行（证明 60 分钟常量真的在算）。"""
    check("方案A⑥b STARTUP_FRESH_WINDOW_S == 3600（试行 60 分钟）",
          getattr(hs, "STARTUP_FRESH_WINDOW_S", None) == 3600, str(getattr(hs, "STARTUP_FRESH_WINDOW_S", None)))
    _reset()
    hs._state.update({
        "lastAttemptDate": "2026-12-26", "lastAttemptTrigger": "manual",
        "lastAttemptOutcome": "completed", "lastAttemptAt": "2026-12-26T11:00:01+08:00",
    })
    hs._write_state()
    rec, web = _Recorder(), _WebQuery(rows=[])
    _run_decide(at=NOW, web=web, rec=rec)
    check("方案A⑥b 59m59s ⇒ 仍在冷却，不查 web、不跑 pipeline",
          rec.calls == 0 and web.calls == 0, f"pipeline={rec.calls} web={web.calls}")

    _reset()
    hs._state.update({
        "lastAttemptDate": "2026-12-26", "lastAttemptTrigger": "manual",
        "lastAttemptOutcome": "completed", "lastAttemptAt": "2026-12-26T11:00:00+08:00",
    })
    hs._write_state()
    rec2, web2 = _Recorder(), _WebQuery(rows=[])
    _run_decide(at=NOW, web=web2, rec=rec2)
    check("方案A⑥b 满 60m（且无 digest）⇒ 放行补跑（冷却不是恒真闸）",
          web2.calls == 1 and rec2.calls == 1, f"web={web2.calls} pipeline={rec2.calls}")


def test_fresh_digest_skips_without_pipeline() -> None:
    """⑦ 最新 digest 在 60 分钟内 ⇒ 只查一次 web 后跳过（Z 时间按 UTC 正确换算）。"""
    _reset()
    rec, web = _Recorder(), _WebQuery(rows=[FRESH_DIGEST])
    _run_decide(at=NOW, web=web, rec=rec)
    reason = str(hs._state.get("catchUpSkipReason"))
    check("方案A⑦ 新鲜 digest ⇒ 零 pipeline（不重买上游/LLM）",
          rec.calls == 0, f"pipeline={rec.calls}")
    expected_url = f"{os.environ.get('WEB_BASE_URL', 'http://127.0.0.1:3000')}/api/hotspots"
    check("方案A⑦ 查询路径是 /api/hotspots?limit=1 且直连（容器间不走代理，W1/C37）",
          web.calls == 1 and web.urls == [expected_url]
          and web.params_seen == [{"limit": 1}]
          and web.proxies_seen == [hs.direct_proxies()],
          f"{web.urls} / {web.params_seen} / {web.proxies_seen}")
    check("方案A⑦ 跳过原因带出 fresh、createdAt 与 age=600s（Z→+08 换算正确）",
          "digest" in reason and "fresh" in reason and "age=600s" in reason
          and "3600s" in reason, reason[:240])

    _reset()
    hs._state.update({
        "lastAttemptDate": "2026-12-26", "lastAttemptTrigger": "pre-market",
        "lastAttemptOutcome": "completed", "lastAttemptAt": "2026-12-26T10:00:00+08:00",
    })
    hs._write_state()
    rec2, web2 = _Recorder(), _WebQuery(rows=[FRESH_DIGEST])
    _run_decide(at=NOW, web=web2, rec=rec2)
    check("方案A⑦ 陈旧尝试 + 新鲜 digest（OR 口径）⇒ 仍跳过、不重买",
          web2.calls == 1 and rec2.calls == 0, f"web={web2.calls} pipeline={rec2.calls}")


def test_stale_digest_and_attempt_trigger_and_clear_reason() -> None:
    """⑧ 最新 digest 与最近尝试都超过窗口 ⇒ 补跑一轮，并清掉旧跳过原因。"""
    _reset()
    hs._state.update({
        "lastAttemptDate": "2026-12-26", "lastAttemptTrigger": "pre-market",
        "lastAttemptOutcome": "completed", "lastAttemptAt": "2026-12-26T10:00:00+08:00",
        "catchUpSkipReason": "上一轮留下的噪声",
    })
    hs._write_state()
    rec, web = _Recorder(), _WebQuery(rows=[STALE_DIGEST])
    _run_decide(at=NOW, web=web, rec=rec)
    check("方案A⑧ 2h 前的尝试 + 3h 前的 digest ⇒ 真触发一轮补跑",
          web.calls == 1 and rec.calls == 1, f"web={web.calls} pipeline={rec.calls}")
    check("方案A⑧ 真触发路径清掉旧跳过原因（状态位不常驻噪声）",
          hs._state.get("catchUpSkipReason") is None, str(hs._state.get("catchUpSkipReason")))


def test_weekend_stale_startup_triggers_and_fresh_skips() -> None:
    """⑱🔁 周末启动不再被星期门挡住；但仍服从新鲜度窗口（cron 仍 mon-fri）。"""
    _reset()
    sunday = datetime(2026, 11, 29, 15, 0, tzinfo=hs.TZ)
    rec, web = _Recorder(), _WebQuery(rows=[])
    _run_decide(at=sunday, web=web, rec=rec)
    check("方案A⑱ 周日 15:00 且无 digest/无尝试 ⇒ 照常补跑",
          web.calls == 1 and rec.calls == 1, f"web={web.calls} pipeline={rec.calls}")

    _reset()
    rec2, web2 = _Recorder(), _WebQuery(rows=[{"createdAt": "2026-11-29T06:50:00.000Z"}])
    _run_decide(at=sunday, web=web2, rec=rec2)
    check("方案A⑱🔁 周末也仍服从新鲜度：10 分钟前的 digest ⇒ 跳过不补跑",
          web2.calls == 1 and rec2.calls == 0, f"web={web2.calls} pipeline={rec2.calls}")


def test_before_0830_stale_startup_triggers() -> None:
    """⑩ 原「08:30 前启动跳过」已由新鲜度判据取代：数据陈旧时 07:00 也照常补跑。"""
    _reset()
    early = datetime(2026, 11, 30, 7, 0, tzinfo=hs.TZ)
    rec, web = _Recorder(), _WebQuery(rows=[])
    _run_decide(at=early, web=web, rec=rec)
    check("方案A⑩ 08:30 前启动且无 digest/无尝试 ⇒ 照常补跑",
          web.calls == 1 and rec.calls == 1, f"web={web.calls} pipeline={rec.calls}")


def test_fresh_digest_boundary_and_unreadable_attempt() -> None:
    """⑦b 新鲜 digest 边界（59m59s 跳过／满 60m 触发）；坏的 lastAttemptAt 只忽略、不误拦。"""
    _reset()
    rec, web = _Recorder(), _WebQuery(rows=[{"createdAt": "2026-12-26T03:00:01.000Z"}])
    _run_decide(at=NOW, web=web, rec=rec)
    check("方案A⑦b digest 59m59s ⇒ 仍在窗口内跳过",
          web.calls == 1 and rec.calls == 0, f"pipeline={rec.calls}")
    _reset()
    rec2, web2 = _Recorder(), _WebQuery(rows=[{"createdAt": "2026-12-26T03:00:00.000Z"}])
    _run_decide(at=NOW, web=web2, rec=rec2)
    check("方案A⑦b digest 满 60m ⇒ 放行补跑（边界与尝试同一把尺）",
          web2.calls == 1 and rec2.calls == 1, f"pipeline={rec2.calls}")

    _reset()
    hs._state.update({"lastAttemptDate": "2026-12-26", "lastAttemptAt": "not-a-time"})
    hs._write_state()
    rec3, web3 = _Recorder(), _WebQuery(rows=[FRESH_DIGEST])
    _run_decide(at=NOW, web=web3, rec=rec3)
    check("方案A⑦b 坏 lastAttemptAt 日志忽略后仍按新鲜 digest 跳过",
          web3.calls == 1 and rec3.calls == 0, f"pipeline={rec3.calls} web={web3.calls}")

    for bad in ("2026-12-26T12:00:00", 123, None):
        try:
            hs._parse_iso_timestamp(bad)
            rejected = False
        except ValueError:
            rejected = True
        check(f"方案A⑦b 无时区／非字符串时间 {bad!r} 被拒（不靠主机时区猜）", rejected)
    future = (NOW + timedelta(minutes=5)).isoformat(timespec="seconds")
    check("方案A⑦b 未来时间按最鲜计（age=0，不因负龄重买）",
          hs._age_seconds(hs._parse_iso_timestamp(future), NOW) == 0.0)


def test_web_failure_and_bad_payload_skip() -> None:
    """⑨ Web 不可达/非 2xx/响应形状异常 ⇒ 不补跑，原因进状态位（错误不得变成上游购买）。"""
    _reset()
    rec, web = _Recorder(), _WebQuery(raises=ConnectionError("web down"))
    _run_decide(at=NOW, web=web, rec=rec)
    check("方案A⑨ web 连接异常 ⇒ 不补跑，原因含异常类型",
          rec.calls == 0 and web.calls == 1
          and "ConnectionError" in str(hs._state.get("catchUpSkipReason")),
          str(hs._state.get("catchUpSkipReason"))[:200])

    _reset()
    rec2, web2 = _Recorder(), _WebQuery(ok=False, body={"error": "list failed"})
    _run_decide(at=NOW, web=web2, rec=rec2)
    check("方案A⑨ web 非 2xx ⇒ 不补跑，原因写进 catchUpSkipReason",
          rec2.calls == 0 and "catch-up check failed" in str(hs._state.get("catchUpSkipReason")),
          str(hs._state.get("catchUpSkipReason"))[:200])

    _reset()
    rec3, web3 = _Recorder(), _WebQuery(body={"rows": "not-a-list"})
    _run_decide(at=NOW, web=web3, rec=rec3)
    check("方案A⑨ 响应 shape 异常（rows 非列表）⇒ 不补跑且原因显式",
          rec3.calls == 0 and "ValueError" in str(hs._state.get("catchUpSkipReason")),
          str(hs._state.get("catchUpSkipReason"))[:200])

    _reset()
    rec4, web4 = _Recorder(), _WebQuery(rows=[{"createdAt": "not-a-time"}])
    _run_decide(at=NOW, web=web4, rec=rec4)
    check("方案A⑨ createdAt 解析失败 ⇒ 不误买上游（显式跳过并说明）",
          rec4.calls == 0 and "ValueError" in str(hs._state.get("catchUpSkipReason")),
          str(hs._state.get("catchUpSkipReason"))[:200])

    _reset()
    rec5, web5 = _Recorder(), _WebQuery(body=["not", "an", "object"])
    _run_decide(at=NOW, web=web5, rec=rec5)
    check("方案A⑨ 响应顶层非对象 ⇒ 不补跑且原因显式",
          rec5.calls == 0 and "ValueError" in str(hs._state.get("catchUpSkipReason")),
          str(hs._state.get("catchUpSkipReason"))[:200])


def test_resolved_still_set_when_cooldown_blocks() -> None:
    """⑪ 冷却早退仍置 `catchUpResolved=今天`（同步侧不会死等，C1/CR9-4 不变）。"""
    _reset()
    now = datetime.now(hs.TZ)
    hs._state.update({
        "lastAttemptDate": now.date().isoformat(),
        "lastAttemptTrigger": "pre-market",
        "lastAttemptOutcome": "completed",
        "lastAttemptAt": (now - timedelta(minutes=10)).isoformat(timespec="seconds"),
    })
    hs._write_state()
    rec, web = _Recorder(), _WebQuery(rows=[])
    restore = _patched(rec=rec, web=web)
    orig_sleep = hs.time.sleep
    hs.time.sleep = lambda s: None  # 免掉启动等待那 5s
    try:
        hs._catch_up_if_needed()
    finally:
        hs.time.sleep = orig_sleep
        restore()
    check("方案A⑪ 冷却早退仍置 catchUpResolved=今天（同步侧不死等）",
          hs._state.get("catchUpResolved") == beijing_today()
          and rec.calls == 0 and web.calls == 0,
          f"resolved={hs._state.get('catchUpResolved')} pipeline={rec.calls} web={web.calls}")


def test_resolved_still_set_when_web_check_fails() -> None:
    """⑪b Web 查询失败早退仍置 `catchUpResolved=今天`（同步侧照常继续）。"""
    _reset()
    rec, web = _Recorder(), _WebQuery(raises=ConnectionError("web down"))
    restore = _patched(rec=rec, web=web)
    orig_sleep = hs.time.sleep
    hs.time.sleep = lambda s: None
    try:
        hs._catch_up_if_needed()
    finally:
        hs.time.sleep = orig_sleep
        restore()
    check("方案A⑪b Web 失败分支仍置 catchUpResolved=今天且不买上游",
          hs._state.get("catchUpResolved") == beijing_today() and rec.calls == 0,
          f"resolved={hs._state.get('catchUpResolved')} pipeline={rec.calls}")


# ---------- C 组：观测位与既有契约 ----------


def test_status_exposes_attempt_and_keeps_old_contracts() -> None:
    """⑫⑬⑭ `/hotspots/status` 的新三件，以及被既有套件钉住的两条契约没被挤掉。"""
    _reset()
    hs._state.update({"lastAttemptDate": beijing_today(), "lastAttemptTrigger": "pre-market",
                      "lastAttemptOutcome": "zero-items"})
    hs._write_state()
    s = hs.status()
    check("CR9-95⑫：runs=0 而盘上有今天的 marker ⇒ lastAttempt 读得到、fromDisk=True",
          bool(s.get("lastAttempt")) and s["lastAttempt"]["lastAttemptOutcome"] == "zero-items"
          and s["lastAttemptFromDisk"] is True, str(s.get("lastAttempt"))[:200])

    _reset()
    _run_execute(_Recorder())
    s2 = hs.status()
    check("CR9-95⑬🔁：本进程真跑过一轮 ⇒ lastAttemptFromDisk=False（两格不许同形）",
          s2["runs"] == 1 and s2["lastAttemptFromDisk"] is False
          and bool(s2.get("lastAttempt")), f"runs={s2['runs']} fromDisk={s2['lastAttemptFromDisk']}")

    _reset()
    hs._state.update({"catchUpResolved": beijing_today(), "runs": 3})
    hs._write_state()
    disk_keys = sorted((_read_file() or {}).keys())
    s3 = hs.status()
    check("CR9-95⑭：`catchUpResolved` 仍**不进**状态位文件、`runs` 仍是本进程原义（既有两条 pin）",
          "catchUpResolved" not in disk_keys and s3["runs"] == 3, f"{disk_keys} runs={s3['runs']}")


def test_corrupt_state_file_is_still_tolerated() -> None:
    """⑮ 文件损坏一律当"没有"：新键不许把这条兜底弄破（观测位不能让 status 500）。"""
    _reset()
    with open(_STATE, "w", encoding="utf-8") as f:
        f.write("{ 半截的 JSON")
    s = hs.status()
    check("CR9-95⑮：损坏文件 ⇒ read_state 不抛、status 里 lastAttempt=None、fromDisk=False",
          hs.read_state() is None and s.get("lastAttempt") is None and s["fromDisk"] is False,
          str(s)[:160])
    _reset()
    with open(_STATE, "w", encoding="utf-8") as f:
        f.write("{ 半截的 JSON")
    rec = _Recorder(mid=True)
    _run_decide(at=NOW, web=_WebQuery(rows=[]), rec=rec)
    check("CR9-95⑮：盘上读不出（损坏）＋无 digest ⇒ 判「没有可用尝试」照常补跑，不许 fail-closed 饿掉",
          rec.calls == 1, f"pipeline={rec.calls}")


def test_unwritable_state_does_not_break_the_round() -> None:
    """⑯ CR9-45：写不进去只 warning＋状态位置 True，那一轮 pipeline 照常跑完。"""
    _reset()
    blocker = os.path.join(_TMPDIR, "blocker")
    with open(blocker, "w", encoding="utf-8") as f:
        f.write("占位：blocker 是个文件，它下面的目录建不出来")
    prev = os.environ["HOTSPOT_STATE_FILE"]
    os.environ["HOTSPOT_STATE_FILE"] = os.path.join(blocker, "sub", "hotspot-state.json")
    rec = _Recorder()
    try:
        res = _run_execute(rec)
        check("CR9-95⑯：状态位写不进去 ⇒ 那一轮照常跑完、返回真结果（观测不得拖垮主功能）",
              rec.calls == 1 and isinstance(res.get("items"), list), str(res)[:120])
        check("CR9-95⑯：写失败要在状态位上留机器可读位（否则保护失效的样子是「什么都不发生」）",
              hs._state.get("stateWriteFailed") is True and hs.status()["stateWriteFailed"] is True,
              str(hs._state.get("stateWriteFailed")))
    finally:
        os.environ["HOTSPOT_STATE_FILE"] = prev
        hs._state["stateWriteFailed"] = False


def test_isolation_from_the_real_state_file() -> None:
    """⑰ 隔离自证：本套件碰的是临时那份，仓库里那份真的没被动过。"""
    check("CR9-95⑰：HOTSPOT_STATE_FILE 指向临时目录且**不是**仓库里那份默认路径",
          hs._state_path() == _STATE and os.path.abspath(_STATE) != os.path.abspath(_DEFAULT_STATE),
          f"{hs._state_path()} vs {_DEFAULT_STATE}")


def main() -> int:
    test_marked_before_pipeline_and_outcome_after()
    test_failed_and_zero_items_are_distinguishable()
    test_date_is_the_start_day_across_midnight()
    test_recent_attempt_blocks_recatchup_without_web()
    test_fresh_window_boundary()
    test_fresh_digest_skips_without_pipeline()
    test_stale_digest_and_attempt_trigger_and_clear_reason()
    test_weekend_stale_startup_triggers_and_fresh_skips()
    test_before_0830_stale_startup_triggers()
    test_fresh_digest_boundary_and_unreadable_attempt()
    test_web_failure_and_bad_payload_skip()
    test_resolved_still_set_when_cooldown_blocks()
    test_resolved_still_set_when_web_check_fails()
    test_status_exposes_attempt_and_keeps_old_contracts()
    test_corrupt_state_file_is_still_tolerated()
    test_unwritable_state_does_not_break_the_round()
    test_isolation_from_the_real_state_file()
    passed = sum(1 for _n, ok, _d in results if ok)
    fails = [x for x in results if not x[1]]
    for name, _ok, detail in fails:
        print(f"[FAIL] {name}  <- {detail[:200]}")
    print(f"===== {passed}/{len(results)} 通过 =====")
    shutil.rmtree(_TMPDIR, ignore_errors=True)
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())
