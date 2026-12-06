"""WP1 离线单测：研报终态必须真实（R16 / PLAN P5 熔断判据）。

覆盖：
- 研究经理未产出有效评级 ⇒ ok=False，不回落默认"中性"。
- 调用预算在经理阶段耗尽 ⇒ ok=False，归因到调用上限。
- 任务总时限在经理完成后才越过 ⇒ ok=False，归因到超时。
- 仅辩论未产出 ⇒ ok=True + degraded=True + note 明写。
- 恰好用完最后一次允许调用且结果有效 ⇒ 不得误报"触发熔断"。
- 任务层：ok=False 写 failed 且不登记当日完成；ok=True 才登记。

全部使用 adapter.collect_all 与 llm_client.chat_json 桩，不启动服务、不调用真实 LLM／网络。
运行：PYTHONPATH=. .venv/Scripts/python tests/test_research_terminal_truth.py
"""

import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")

import app.research.adapter as ad
import app.research.engine as en
from app.research import tasks
from app.utils.timeutil import beijing_today

results: list[tuple[str, bool, str]] = []


def check(name: str, cond, detail: str = "") -> None:
    results.append((name, bool(cond), detail))
    print(f"{'OK ' if cond else 'NG '} {name}" + (f" — {detail}" if detail and not cond else ""))


def _payload() -> dict:
    return {
        "market": {
            "ok": True,
            "source": "akshare",
            "note": None,
            "data": {"price": 10.0, "changePct": 1.2, "currency": "CNY"},
        },
        "kline": {
            "ok": True,
            "source": "akshare",
            "note": None,
            "data": {"candles": [{"date": "2026-12-05", "close": 10.0}], "phases": []},
        },
        "news": {
            "ok": True,
            "source": "cninfo",
            "note": None,
            "data": [{"title": "关于 xx 的公告", "summary": ""}],
        },
        "fundamentals": {
            "ok": True,
            "source": "ths",
            "note": None,
            "data": {"periods": [{"报告期": "2026Q3"}]},
        },
    }


class _LlmStub:
    """按角色 system prompt 分派；manager/debate 可单独注入失败形态。"""

    def __init__(
        self,
        manager: dict | None | str = "valid",
        debate: dict | None | str = "valid",
        absent: tuple[str, ...] = (),
    ) -> None:
        self.calls: list[str] = []
        self.manager = manager
        self.debate = debate
        self.absent = absent

    def chat_json(self, system: str, user: str, timeout: int = 120):
        self.calls.append(system)
        if any(k in system for k in self.absent):
            return None
        if "技术分析师" in system:
            return {"view": "看多", "points": ["近 20 日涨 12%"]}
        if "基本面分析师" in system:
            return {"view": "中性", "points": ["营收同比 +5%"], "dataBased": True}
        if "新闻" in system and "情绪" in system:
            return {"view": "中性", "points": ["无重大新闻"], "dataBased": True}
        if "辩论主持人" in system:
            if self.debate == "valid":
                return {"bull": ["多方：涨 12%"], "bear": ["空方：估值高"]}
            return self.debate
        if "研究经理" in system:
            if self.manager == "valid":
                return {
                    "rating": "中性",
                    "summary": "综合结论。仅供参考，不构成投资建议。",
                    "risk": ["市场有风险"],
                }
            return self.manager
        return None


def _run(stub: _LlmStub) -> dict:
    orig_collect = ad.collect_all
    orig_chat = en.llm_client.chat_json
    payload = _payload()

    def _collect(type_, code):
        return payload, []

    ad.collect_all = _collect
    en.llm_client.chat_json = stub.chat_json
    try:
        return en.run_research("stock", "600519", "贵州茅台")
    finally:
        ad.collect_all = orig_collect
        en.llm_client.chat_json = orig_chat


def _with_max_calls(n: int, fn):
    old = en.MAX_LLM_CALLS
    en.MAX_LLM_CALLS = n
    try:
        return fn()
    finally:
        en.MAX_LLM_CALLS = old


def main() -> None:
    # 1) 研究经理 None ⇒ 整体失败，不得出现默认"中性"评级
    report = _run(_LlmStub(manager=None))
    check("经理未产出 ⇒ ok=False", report.get("ok") is False, json.dumps(report, ensure_ascii=False)[:200])
    check("经理未产出 ⇒ 错误可读且指向研究经理", "研究经理" in str(report.get("error", "")), str(report.get("error")))
    check("经理未产出 ⇒ 不生成伪评级", "rating" not in report, str(report.get("rating")))

    # 2) 研究经理返回非法评级 ⇒ 同样失败，不得回落中性
    report = _run(_LlmStub(manager={"rating": "买入", "summary": "x"}))
    check("非法评级 ⇒ ok=False", report.get("ok") is False, json.dumps(report, ensure_ascii=False)[:200])
    check("非法评级 ⇒ 不回落中性", "rating" not in report, str(report.get("rating")))

    # 3) 预算在经理阶段耗尽 ⇒ 失败并归因到调用上限
    def _max_calls_case():
        stub = _LlmStub()
        return _run(stub), stub

    report, stub = _with_max_calls(4, _max_calls_case)
    check("预算在经理前耗尽 ⇒ ok=False", report.get("ok") is False, json.dumps(report, ensure_ascii=False)[:200])
    check("预算耗尽 ⇒ 错误点名调用上限", "上限" in str(report.get("error", "")), str(report.get("error")))
    check("预算耗尽 ⇒ 只发生 4 次真实 LLM 调用", len(stub.calls) == 4, str(len(stub.calls)))

    # 4) 经理完成后才越过截止时间 ⇒ 最终返回前复查并失败
    class _LateTimeoutBudget(en._Budget):
        def __init__(self) -> None:
            super().__init__()
            self.checks = 0

        def allow(self) -> bool:
            return self.calls < 99

        def timed_out(self) -> bool:
            self.checks += 1
            return self.checks >= 2

    orig_budget = en._Budget
    en._Budget = _LateTimeoutBudget
    try:
        report = _run(_LlmStub())
    finally:
        en._Budget = orig_budget
    check("经理完成后越过截止 ⇒ ok=False", report.get("ok") is False, json.dumps(report, ensure_ascii=False)[:200])
    check("完成后超时 ⇒ 错误点名超时", "超时" in str(report.get("error", "")) or "时限" in str(report.get("error", "")), str(report.get("error")))

    # 5) 仅辩论未产出 ⇒ 可降级完成，但必须显式标 degraded + note
    report = _run(_LlmStub(debate=None))
    check("仅辩论失败 ⇒ ok=True", report.get("ok") is True, json.dumps(report, ensure_ascii=False)[:200])
    meta = report.get("meta") or {}
    check("仅辩论失败 ⇒ degraded=True", meta.get("degraded") is True, str(meta.get("degraded")))
    check("仅辩论失败 ⇒ note 明写辩论未产出", "辩论未产出" in str(meta.get("note") or ""), str(meta.get("note")))
    check(
        "仅辩论失败 ⇒ 空辩论结构带原因",
        isinstance(report.get("debate"), dict) and "未能产出" in str((report.get("debate") or {}).get("note", "")),
        str(report.get("debate")),
    )

    # 6) 恰好用完最后一次允许调用且结果有效 ⇒ 不得误报熔断
    report, stub = _with_max_calls(5, _max_calls_case)
    meta = report.get("meta") or {}
    check("恰好 5 次有效调用 ⇒ ok=True", report.get("ok") is True, json.dumps(report, ensure_ascii=False)[:200])
    check("恰好 5 次有效调用 ⇒ 5 次调用全发生", len(stub.calls) == 5, str(len(stub.calls)))
    check("恰好 5 次有效调用 ⇒ note 不含熔断误报", "熔断" not in str(meta.get("note") or ""), str(meta.get("note")))

    # 7) 部分分析师缺席 ⇒ 维持既有允许降级行为
    report = _run(_LlmStub(absent=("基本面分析师",)))
    meta = report.get("meta") or {}
    check("部分分析师缺席 ⇒ 仍可完成", report.get("ok") is True, json.dumps(report, ensure_ascii=False)[:200])
    check("部分分析师缺席 ⇒ 维持 degraded", meta.get("degraded") is True, str(meta.get("degraded")))
    check(
        "部分分析师缺席 ⇒ 名单可读",
        meta.get("missingAnalysts") == ["基本面分析师"],
        str(meta.get("missingAnalysts")),
    )

    # 8) 任务层：ok=False 写 failed、不登记当日完成
    old_tasks = tasks._tasks.copy()
    old_daily = tasks._daily_done.copy()
    orig_run = en.run_research
    try:
        tasks._tasks.clear()
        tasks._daily_done.clear()
        posted: list[dict] = []

        class _Resp:
            status_code = 200
            text = ""

        class _Requests:
            @staticmethod
            def post(url, json=None, headers=None, timeout=None, proxies=None):
                posted.append(json or {})
                return _Resp()

        import requests as _real_requests

        orig_post = _real_requests.post
        _real_requests.post = _Requests.post
        try:
            en.run_research = lambda *a, **kw: {
                "ok": False,
                "error": "研究经理汇总未能产出（LLM 未产出有效结果）",
                "llmCalls": 5,
            }
            started = tasks.start_research("stock", "600519")
            task_id = started.get("taskId")
            deadline = time.time() + 3
            while time.time() < deadline:
                task = tasks.get_task(task_id or "")
                if task and task.get("status") != "running":
                    break
                time.sleep(0.01)
            task = tasks.get_task(task_id or "")
            check("任务层：ok=False ⇒ status=failed", task is not None and task.get("status") == "failed", str(task))
            check("任务层：失败错误透传", "研究经理" in str((task or {}).get("error", "")), str((task or {}).get("error")))
            check("任务层：失败不登记当日完成", "stock:600519" not in tasks._daily_done, str(tasks._daily_done))
            check("任务层：回调载荷带 error 而非伪成功 report", bool(posted) and "error" in posted[-1] and "report" not in posted[-1], str(posted[-1:]))

            posted.clear()
            en.run_research = lambda *a, **kw: {
                "ok": True,
                "rating": "中性",
                "summary": "完成。仅供参考，不构成投资建议。",
            }
            started = tasks.start_research("stock", "600001")
            task_id = started.get("taskId")
            deadline = time.time() + 3
            while time.time() < deadline:
                task = tasks.get_task(task_id or "")
                if task and task.get("status") != "running":
                    break
                time.sleep(0.01)
            task = tasks.get_task(task_id or "")
            check("任务层：ok=True ⇒ status=done", task is not None and task.get("status") == "done", str(task))
            check("任务层：成功才登记当日完成", tasks._daily_done.get("stock:600001") == beijing_today(), str(tasks._daily_done))
            check("任务层：成功回调带 report", bool(posted) and "report" in posted[-1], str(posted[-1:]))
        finally:
            _real_requests.post = orig_post
    finally:
        en.run_research = orig_run
        tasks._tasks.clear()
        tasks._tasks.update(old_tasks)
        tasks._daily_done.clear()
        tasks._daily_done.update(old_daily)

    failed = [r for r in results if not r[1]]
    print(f"===== {len(results) - len(failed)}/{len(results)} 通过 =====")
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
