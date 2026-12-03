# -*- coding: utf-8 -*-
"""CR10-53 离线单测：启动补跑前的有界 DNS 就绪等待。

背景（2026-12-03 实测）：开机瞬间容器先起来、宿主 DNS 尚未就绪，启动补跑在数秒内
以全类 `NameResolutionError` 收场，并把当天 marker 写成“已尝试” ⇒ 当天只能等下一个
02:00。修法不是重跑整轮，而是在真正 `run_now` 前做一次有界等待：

- DNS 已就绪 ⇒ 立即起跑（等待接近 0）；
- 过几秒才就绪 ⇒ 等到就绪再起跑；
- 一直不就绪 ⇒ 到上限仍起跑（fail-open），失败保持原样可见，不伪装成“今天不用同步”；
- 未走到起跑分支（未到点／当日已同步／当日已试过／让位热点超时）⇒ 不等待、不写读数。

运行（零出网、零 SQLite）：
    PYTHONPATH=. .venv/Scripts/python tests/test_cr10_53_catchup_dns.py
"""

import os
import socket
import sys
import tempfile
import time as _time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")

# 隔离 marker：本套件绝不读写仓库里的 data-service/runtime/sync-state.json。
_TMP = tempfile.mkdtemp(prefix="cr1053-dns-")
os.environ["SYNC_STATE_FILE"] = os.path.join(_TMP, "sync-state.json")
os.environ.pop("SYNC_CATCHUP", None)

import app.sync_scheduler as ss  # noqa: E402
from app.hotspot import scheduler as hs  # noqa: E402

results: list[tuple[str, bool, str]] = []


def check(name: str, cond, detail: str = "") -> None:
    results.append((name, bool(cond), detail))
    print(f"{'OK ' if cond else 'NG '} {name}" + (f"  {detail}" if detail and not cond else ""))


def _reset_state() -> None:
    ss._state["lastDate"] = None
    ss._state["skippedReason"] = None
    ss._state["catchupDnsWaitS"] = None
    ss._state["catchupDnsReady"] = None
    ss._state["markerReadError"] = None


def test_dns_ready_uses_any_probe_host() -> None:
    """任一探测域名可解析即就绪；第一个失败不会阻止继续探第二个。"""
    orig = ss.socket.getaddrinfo
    calls: list[str] = []

    def _fake(host, port, *a, **k):
        calls.append(host)
        if host == ss.CATCHUP_DNS_PROBE_HOSTS[0]:
            raise socket.gaierror("temporary failure in name resolution")
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", port))]

    ss.socket.getaddrinfo = _fake  # type: ignore[assignment]
    try:
        ok = ss._dns_ready()
        check("CR10-53①：第一个域名失败、第二个成功 ⇒ 判就绪", ok is True, str(ok))
        check("CR10-53①：命中后不再探后面的域名",
              calls == list(ss.CATCHUP_DNS_PROBE_HOSTS[:2]), str(calls))

        calls.clear()

        def _all_fail(host, port, *a, **k):
            calls.append(host)
            raise socket.gaierror("temporary failure in name resolution")

        ss.socket.getaddrinfo = _all_fail  # type: ignore[assignment]
        ok = ss._dns_ready()
        check("CR10-53②：全部域名解析失败 ⇒ 判未就绪", ok is False, str(ok))
        check("CR10-53②：失败时把所有探测域名都试过",
              calls == list(ss.CATCHUP_DNS_PROBE_HOSTS), str(calls))
    finally:
        ss.socket.getaddrinfo = orig  # type: ignore[assignment]


def test_wait_returns_immediately_when_ready() -> None:
    """DNS 已就绪 ⇒ 不睡、等待接近 0。"""
    orig_ready = ss._dns_ready
    orig_max = ss.CATCHUP_DNS_WAIT_MAX_S
    orig_interval = ss.CATCHUP_DNS_POLL_INTERVAL_S
    ss._dns_ready = lambda: True  # type: ignore[assignment]
    ss.CATCHUP_DNS_WAIT_MAX_S = 5.0
    ss.CATCHUP_DNS_POLL_INTERVAL_S = 1.0
    try:
        started = _time.monotonic()
        waited, ready = ss._wait_for_catchup_dns()
        elapsed = _time.monotonic() - started
        check("CR10-53③：已就绪 ⇒ ready=True", ready is True, str(ready))
        check("CR10-53③：已就绪 ⇒ 不产生可感知等待（<0.5s）", elapsed < 0.5, f"{elapsed:.3f}s")
        check("CR10-53③：返回的等待秒数同样接近 0", waited < 0.5, f"{waited:.3f}s")
    finally:
        ss._dns_ready = orig_ready  # type: ignore[assignment]
        ss.CATCHUP_DNS_WAIT_MAX_S = orig_max
        ss.CATCHUP_DNS_POLL_INTERVAL_S = orig_interval


def test_wait_polls_until_ready() -> None:
    """先失败几次、随后就绪 ⇒ 等到就绪再返回，且没有等到上限。"""
    orig_ready = ss._dns_ready
    orig_max = ss.CATCHUP_DNS_WAIT_MAX_S
    orig_interval = ss.CATCHUP_DNS_POLL_INTERVAL_S
    calls = {"n": 0}

    def _ready_after_three() -> bool:
        calls["n"] += 1
        return calls["n"] >= 3

    ss._dns_ready = _ready_after_three  # type: ignore[assignment]
    ss.CATCHUP_DNS_WAIT_MAX_S = 0.3
    ss.CATCHUP_DNS_POLL_INTERVAL_S = 0.01
    try:
        waited, ready = ss._wait_for_catchup_dns()
        check("CR10-53④：轮询到就绪 ⇒ ready=True", ready is True, str(ready))
        check("CR10-53④：确实轮询了三次", calls["n"] == 3, str(calls["n"]))
        check("CR10-53④：没有白等到上限（<0.3s）", waited < 0.3, f"{waited:.3f}s")
    finally:
        ss._dns_ready = orig_ready  # type: ignore[assignment]
        ss.CATCHUP_DNS_WAIT_MAX_S = orig_max
        ss.CATCHUP_DNS_POLL_INTERVAL_S = orig_interval


def test_wait_fails_open_at_deadline() -> None:
    """一直不就绪 ⇒ 到上限返回 False，不无限等。"""
    orig_ready = ss._dns_ready
    orig_max = ss.CATCHUP_DNS_WAIT_MAX_S
    orig_interval = ss.CATCHUP_DNS_POLL_INTERVAL_S
    calls = {"n": 0}

    def _never_ready() -> bool:
        calls["n"] += 1
        return False

    ss._dns_ready = _never_ready  # type: ignore[assignment]
    ss.CATCHUP_DNS_WAIT_MAX_S = 0.03
    ss.CATCHUP_DNS_POLL_INTERVAL_S = 0.005
    try:
        waited, ready = ss._wait_for_catchup_dns()
        check("CR10-53⑤：一直未就绪 ⇒ ready=False", ready is False, str(ready))
        check("CR10-53⑤：到上限返回，等待秒数不小于上限附近", waited >= 0.02, f"{waited:.3f}s")
        check("CR10-53⑤：确实做了多次探测", calls["n"] >= 2, str(calls["n"]))
    finally:
        ss._dns_ready = orig_ready  # type: ignore[assignment]
        ss.CATCHUP_DNS_WAIT_MAX_S = orig_max
        ss.CATCHUP_DNS_POLL_INTERVAL_S = orig_interval


_REAL_DATETIME = ss.datetime


class _PinnedDatetime:
    """只替 `datetime.now(TZ)`；日期仍取真实北京今日。"""

    @staticmethod
    def now(tz=None):
        return _REAL_DATETIME.now(tz or ss.TZ).replace(
            hour=9, minute=0, second=0, microsecond=0
        )


def test_catchup_records_wait_and_runs_when_not_ready() -> None:
    """集成：未就绪也照跑（fail-open），并把读数留在状态位上。"""
    _reset_state()
    orig_dt = ss.datetime
    orig_run_now = ss.run_now
    orig_sleep = ss.time.sleep
    orig_ready = ss._dns_ready
    orig_max = ss.CATCHUP_DNS_WAIT_MAX_S
    orig_interval = ss.CATCHUP_DNS_POLL_INTERVAL_S
    orig_hs_state = hs._state
    seen: dict = {}

    def _fake_run_now(trigger=None, force=False):
        seen["trigger"] = trigger
        seen["dnsReadyAtRun"] = ss._state.get("catchupDnsReady")
        seen["dnsWaitAtRun"] = ss._state.get("catchupDnsWaitS")
        return {"accepted": True}

    ss.datetime = _PinnedDatetime  # type: ignore[misc]
    ss.run_now = _fake_run_now  # type: ignore[assignment]
    ss.time.sleep = lambda _s: None  # type: ignore[assignment]
    ss._dns_ready = lambda: False  # type: ignore[assignment]
    ss.CATCHUP_DNS_WAIT_MAX_S = 0.02
    ss.CATCHUP_DNS_POLL_INTERVAL_S = 0.005
    hs._state = {"running": False, "catchUpResolved": ss.beijing_today()}  # type: ignore[misc]
    try:
        ss._catch_up_if_needed()
        check("CR10-53⑥：未就绪仍起跑（fail-open）",
              seen.get("trigger") == ss.CATCHUP_TRIGGER, str(seen))
        check("CR10-53⑥：起跑时状态位已写 ready=False",
              seen.get("dnsReadyAtRun") is False, str(seen))
        check("CR10-53⑥：起跑时状态位已写等待秒数（数值型）",
              isinstance(seen.get("dnsWaitAtRun"), (int, float)), str(seen))
        check("CR10-53⑥：调用结束后状态位仍可读",
              ss._state.get("catchupDnsReady") is False
              and isinstance(ss._state.get("catchupDnsWaitS"), (int, float)),
              str({k: ss._state.get(k) for k in ("catchupDnsReady", "catchupDnsWaitS")}))
    finally:
        ss.datetime = orig_dt  # type: ignore[misc]
        ss.run_now = orig_run_now  # type: ignore[assignment]
        ss.time.sleep = orig_sleep  # type: ignore[assignment]
        ss._dns_ready = orig_ready  # type: ignore[assignment]
        ss.CATCHUP_DNS_WAIT_MAX_S = orig_max
        ss.CATCHUP_DNS_POLL_INTERVAL_S = orig_interval
        hs._state = orig_hs_state  # type: ignore[misc]


def test_early_skip_does_not_touch_dns_readings() -> None:
    """未走到起跑分支 ⇒ 不等待、不写 `catchupDns*`（None 不是“等过且为 0”）。"""
    _reset_state()
    ss._state["lastDate"] = ss.beijing_today()
    orig_dt = ss.datetime
    orig_run_now = ss.run_now
    orig_sleep = ss.time.sleep
    orig_ready = ss._dns_ready
    orig_hs_state = hs._state
    ran = {"n": 0}

    ss.datetime = _PinnedDatetime  # type: ignore[misc]
    ss.run_now = lambda **k: ran.__setitem__("n", ran["n"] + 1)  # type: ignore[assignment]
    ss.time.sleep = lambda _s: None  # type: ignore[assignment]
    ss._dns_ready = lambda: (_ for _ in ()).throw(AssertionError("不应探测 DNS"))  # type: ignore[assignment]
    hs._state = {"running": False, "catchUpResolved": ss.beijing_today()}  # type: ignore[misc]
    try:
        ss._catch_up_if_needed()
        check("CR10-53⑦：当日已同步 ⇒ 不起跑", ran["n"] == 0, str(ran))
        check("CR10-53⑦：未起跑 ⇒ 不探测 DNS、不写读数",
              ss._state.get("catchupDnsWaitS") is None
              and ss._state.get("catchupDnsReady") is None,
              str({k: ss._state.get(k) for k in ("catchupDnsReady", "catchupDnsWaitS")}))
    finally:
        ss.datetime = orig_dt  # type: ignore[misc]
        ss.run_now = orig_run_now  # type: ignore[assignment]
        ss.time.sleep = orig_sleep  # type: ignore[assignment]
        ss._dns_ready = orig_ready  # type: ignore[assignment]
        hs._state = orig_hs_state  # type: ignore[misc]


def main() -> int:
    test_dns_ready_uses_any_probe_host()
    test_wait_returns_immediately_when_ready()
    test_wait_polls_until_ready()
    test_wait_fails_open_at_deadline()
    test_catchup_records_wait_and_runs_when_not_ready()
    test_early_skip_does_not_touch_dns_readings()
    passed = sum(1 for _, ok, _ in results if ok)
    print(f"\n===== {passed}/{len(results)} 通过 =====")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
