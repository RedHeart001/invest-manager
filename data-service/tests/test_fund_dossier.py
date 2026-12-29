"""基金档案（/fund/dossier）守护测试：纯函数合成输入 + Provider 缓存/降级 + 接口序列化。

运行方式（在 data-service 目录，无需 pytest）：
    .venv/Scripts/python tests/test_fund_dossier.py
"""

import importlib
import inspect
import json
import math
import os
import sys
import time

import pandas as pd

# 数据端测试统一为可直接执行的离线脚本（scripts/gate.mjs 直接跑 python tests/test_x.py）。
# 这里提供最小的 fixture/参数化执行器，不引入 requirements 之外的 pytest 依赖。
_results: list[tuple[str, bool]] = []


class _MonkeyPatch:
    def __init__(self):
        self._undo: list = []

    def setattr(self, obj, name, value):
        old = getattr(obj, name)
        self._undo.append(lambda: setattr(obj, name, old))
        setattr(obj, name, value)

    def setitem(self, mapping, key, value):
        missing = object()
        old = mapping.get(key, missing)
        self._undo.append(lambda: mapping.pop(key, None) if old is missing else mapping.__setitem__(key, old))
        mapping[key] = value

    def setenv(self, name, value):
        old = os.environ.get(name)
        self._undo.append(lambda: os.environ.pop(name, None) if old is None else os.environ.__setitem__(name, old))
        os.environ[name] = value

    def delenv(self, name, raising=True):
        old = os.environ.get(name)
        if old is not None:
            self._undo.append(lambda: os.environ.__setitem__(name, old))
            del os.environ[name]
        elif raising:
            raise KeyError(name)

    def undo(self):
        while self._undo:
            self._undo.pop()()


def _invoke(fn):
    params = inspect.signature(fn).parameters
    mp = _MonkeyPatch()
    try:
        kwargs = {}
        if "monkeypatch" in params:
            kwargs["monkeypatch"] = mp
        if "patched_limiter_env" in params:
            kwargs["patched_limiter_env"] = _patched_limiter_env(mp)
        return fn(**kwargs)
    finally:
        mp.undo()


def _check(name, fn):
    try:
        fn()
    except Exception as exc:  # noqa: BLE001 - 离线脚本显式收集失败用例
        _results.append((name, False))
        print(f"NG {name} — {type(exc).__name__}: {exc}")
    else:
        _results.append((name, True))
        print(f"OK {name}")


def _approx(expected, rel=1e-6, abs_tol=1e-12):
    class _Cmp:
        def __eq__(self, other):
            return abs(other - expected) <= max(rel * abs(expected), abs_tol)

    return _Cmp()


class _raises:
    def __init__(self, exc):
        self.exc = exc

    def __enter__(self):
        return self

    def __exit__(self, typ, val, tb):
        if typ is None:
            raise AssertionError(f"预期抛出 {self.exc.__name__}")
        return issubclass(typ, self.exc)


def parametrize(argnames, values, ids=None):
    names = [n.strip() for n in argnames.split(",")]

    def deco(fn):
        def wrapper():
            for index, row in enumerate(values):
                vals = row if len(names) > 1 else (row,)
                label = f"{fn.__name__}[{ids[index] if ids else index}]"
                kwargs = dict(zip(names, vals))
                params = inspect.signature(fn).parameters
                mp = _MonkeyPatch()
                if "monkeypatch" in params:
                    kwargs["monkeypatch"] = mp
                if "patched_limiter_env" in params:
                    kwargs["patched_limiter_env"] = _patched_limiter_env(mp)

                def call(kwargs=kwargs, mp=mp):
                    try:
                        fn(**kwargs)
                    finally:
                        mp.undo()

                _check(label, call)

        wrapper.__name__ = fn.__name__
        wrapper._case_group = True
        return wrapper

    return deco

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app.main as main  # noqa: E402
from app.fund_dossier import (  # noqa: E402
    build_dossier,
    classify_fund_support,
    compute_peer,
    compute_performance,
    describe_window_gaps,
    parse_fee_pct,
    parse_nav_frame,
    parse_overview_row,
    parse_personnel_announcements,
    parse_rank_frame,
    parse_size,
    peer_group_for_type,
    unavailable_dossier,
)
from app.providers.base import ProviderError  # noqa: E402


# ===================== 合成输入 =====================

BASE_OVERVIEW = {
    "基金全称": "易方达消费行业股票型证券投资基金",
    "基金简称": "易方达消费行业股票",
    "基金代码": "110022",
    "基金类型": "股票型",
    "发行日期": "2010年07月26日",
    "成立日期/规模": "2010年08月20日 / 63.727亿份",
    "净资产规模": "101.09亿元（截止至：2026年09月30日）",
    "份额规模": "31.5086亿份（截止至：2026年09月30日）",
    "基金管理人": "易方达基金管理有限公司",
    "基金托管人": "中国工商银行股份有限公司",
    "基金经理人": "萧楠",
    "成立来分红": "0.40元/份",
    "管理费率": "1.20%（每年）",
    "托管费率": "0.20%（每年）",
    "销售服务费率": "---（每年）",
    "最高认购费率": "1.50%（前端）",
    "业绩比较基准": "中证内地消费主题指数收益率×85%+中债总指数收益率×15%",
    "跟踪标的": "该基金无跟踪标的",
}

BASE_NAV_DF = pd.DataFrame(
    [
        {"净值日期": "2023-01-03", "单位净值": 1.0000, "日增长率": 0.0},
        {"净值日期": "2024-01-03", "单位净值": 1.1000, "日增长率": 10.0},
        {"净值日期": "2025-01-03", "单位净值": 1.0450, "日增长率": -5.0},
        {"净值日期": "2026-01-05", "单位净值": 1.0659, "日增长率": 2.0},
        {"净值日期": "2026-06-01", "单位净值": 1.0979, "日增长率": 3.0},
        {"净值日期": "2026-12-28", "单位净值": 1.0869, "日增长率": -1.0},
    ]
)


def _overview(**overrides):
    row = dict(BASE_OVERVIEW)
    row.update(overrides)
    return row


def _rank_df(subject_code="110022", n=20):
    rows = []
    for i in range(n):
        code = subject_code if i == 0 else f"{200000 + i:06d}"
        val = float(i)
        rows.append(
            {
                "基金代码": code,
                "基金简称": f"合成基金{i}",
                "日期": "2026-12-28",
                "单位净值": 1.0 + i / 100.0,
                "累计净值": 2.0,
                "日增长率": 0.1,
                "近1周": 1.0,
                "近1月": 2.0,
                "近3月": 3.0,
                "近6月": 4.0,
                "近1年": val,
                "近2年": val,
                "近3年": val,
                "今年来": val,
                "成立来": val,
                "自定义": None,
                "手续费": 0.1,
            }
        )
    return pd.DataFrame(rows)


def _personnel_df():
    return pd.DataFrame(
        [
            {
                "基金代码": "110022",
                "公告标题": "易方达消费行业股票型证券投资基金基金经理变更公告",
                "基金名称": "易方达消费行业股票",
                "公告日期": "2026-11-20",
                "报告ID": "PN002",
            },
            {
                "基金代码": "110022",
                "公告标题": "易方达基金管理有限公司关于高级管理人员变更的公告",
                "基金名称": "易方达消费行业股票",
                "公告日期": "2026-10-01",
                "报告ID": "PN001",
            },
        ]
    )


class FakeAk:
    """合成 akshare：只暴露 dossier 用到的四个接口，记录调用次数与参数。"""

    def __init__(self, overview_row=None, nav_df=None, rank_df=None, personnel_df=None, fail=None):
        self.overview_row = dict(BASE_OVERVIEW if overview_row is None else overview_row)
        self.nav_df = BASE_NAV_DF.copy() if nav_df is None else nav_df
        self.rank_df = _rank_df() if rank_df is None else rank_df
        self.personnel_df = _personnel_df() if personnel_df is None else personnel_df
        self.fail = set(fail or ())
        self.overview_calls = []
        self.nav_calls = []
        self.rank_calls = []
        self.personnel_calls = []

    def _check(self, key):
        if key in self.fail:
            raise RuntimeError(f"{key} blocked")

    def fund_overview_em(self, symbol):
        self.overview_calls.append(symbol)
        self._check("overview")
        row = dict(self.overview_row)
        row["基金代码"] = symbol
        return pd.DataFrame([row])

    def fund_open_fund_info_em(self, symbol, indicator=None, period=None):
        self.nav_calls.append({"symbol": symbol, "indicator": indicator, "period": period})
        self._check("nav")
        return self.nav_df

    def fund_open_fund_rank_em(self, symbol):
        self.rank_calls.append(symbol)
        self._check("rank")
        return self.rank_df

    def fund_announcement_personnel_em(self, symbol):
        self.personnel_calls.append(symbol)
        self._check("personnel")
        return self.personnel_df


# ===================== 纯函数：基本资料 =====================


def test_overview_parsing_fees_dates_size_and_missing():
    idn = parse_overview_row(dict(BASE_OVERVIEW))
    assert idn["fullName"] == "易方达消费行业股票型证券投资基金"
    assert idn["name"] == "易方达消费行业股票"
    assert idn["type"] == "股票型"
    assert idn["inceptionDate"] == "2010-08-20"
    assert idn["sizeText"] == "101.09亿元"
    assert idn["sizeAsOf"] == "2026-09-30"
    assert idn["manager"] == "萧楠"
    assert idn["company"] == "易方达基金管理有限公司"
    assert idn["custodian"] == "中国工商银行股份有限公司"
    assert idn["benchmark"].startswith("中证内地消费主题指数收益率")
    assert idn["trackingTarget"] == "该基金无跟踪标的"
    assert idn["annualFees"] == {
        "managementPct": 1.2,
        "custodianPct": 0.2,
        "salesServicePct": None,
    }
    assert idn["supported"] is True
    assert idn["unsupportedReason"] is None
    assert set(idn) == {
        "fullName", "name", "type", "inceptionDate", "sizeText", "sizeAsOf",
        "manager", "company", "custodian", "benchmark", "trackingTarget",
        "annualFees", "supported", "unsupportedReason",
    }

    missing = parse_overview_row({"基金全称": None, "基金类型": float("nan"), "管理费率": "---（每年）"})
    assert missing["fullName"] is None
    assert missing["type"] is None
    assert missing["inceptionDate"] is None
    assert missing["sizeText"] is None
    assert missing["sizeAsOf"] is None
    assert missing["annualFees"] == {"managementPct": None, "custodianPct": None, "salesServicePct": None}
    assert missing["supported"] is None
    assert "缺少基金类型" in missing["unsupportedReason"]


@parametrize(
    "raw,expected",
    [
        ("1.20%（每年）", 1.2),
        ("0.15%（每年）", 0.15),
        ("0.80%", 0.8),
        ("---（每年）", None),
        ("—", None),
        (None, None),
        (float("nan"), None),
        ("暂无", None),
    ],
)
def test_fee_parsing(raw, expected):
    assert parse_fee_pct(raw) == expected


def test_size_parsing():
    assert parse_size("101.09亿元（截止至：2026年09月30日）") == ("101.09亿元", "2026-09-30")
    assert parse_size("1,068.79亿元（截止至：2026-09-30）") == ("1,068.79亿元", "2026-09-30")
    assert parse_size("101.09亿元") == ("101.09亿元", None)
    assert parse_size("---") == (None, None)
    assert parse_size(None) == (None, None)


@parametrize(
    "fund_type,name,full_name,expected,reason_part",
    [
        ("股票型", "易方达消费行业股票", "易方达消费行业股票型证券投资基金", True, None),
        ("混合型-偏股", "某混合A", "某混合型证券投资基金", True, None),
        ("债券型", "某债券A", "某债券型证券投资基金", True, None),
        ("指数型", "易方达沪深300ETF联接A", "易方达沪深300交易型开放式指数发起式证券投资基金联接基金", True, None),
        ("货币市场型", "某货币A", "某货币市场证券投资基金", False, "货币"),
        ("QDII-普通股票", "某全球股票", "某全球股票型证券投资基金", False, "QDII"),
        ("FOF", "某养老FOF", "某养老目标基金", False, "FOF"),
        ("REITs", "某产业园REIT", "某产业园封闭式基础设施证券投资基金", False, "REIT"),
        ("混合型", "某LOF", "某混合型证券投资基金(LOF)", False, "LOF"),
        ("指数型", "沪深300ETF", "华泰柏瑞沪深300交易型开放式指数证券投资基金", False, "场内 ETF"),
        ("股票型", "某ETF联接(LOF)A", "某交易型开放式指数证券投资基金联接基金(LOF)", False, "LOF"),
        ("商品型", "黄金主题基金", "黄金主题证券投资基金", False, "不在首期支持范围"),
        (None, "某基金", "某基金", None, "缺少基金类型"),
    ],
)
def test_support_classification(fund_type, name, full_name, expected, reason_part):
    supported, reason = classify_fund_support(fund_type, name, full_name)
    assert supported is expected
    if expected is True:
        assert reason is None
    else:
        assert reason and reason_part in reason


def test_peer_group_type_mapping_priority():
    assert peer_group_for_type("指数型-股票") == "指数型"
    assert peer_group_for_type("股票型") == "股票型"
    assert peer_group_for_type("混合型-偏债") == "混合型"
    assert peer_group_for_type("债券型-长债") == "债券型"
    assert peer_group_for_type("货币市场型") is None
    assert peer_group_for_type(None) is None


# ===================== 纯函数：净值解析与收益/风险 =====================


def test_parse_nav_frame_sorts_and_explicit_failures():
    df = pd.DataFrame(
        {
            "净值日期": ["2024-01-03", "2024-01-02", None],
            "单位净值": [1.1, 1.2, 1.0],
            "日增长率": [1.0, -2.0, None],
        }
    )
    rows = parse_nav_frame(df)
    assert [r["date"] for r in rows] == ["2024-01-02", "2024-01-03", None]
    assert rows[0]["growthPct"] == -2.0
    assert rows[1]["growthPct"] == 1.0
    assert rows[2]["growthPct"] is None
    with _raises(ValueError):
        parse_nav_frame(pd.DataFrame())
    with _raises(ValueError):
        parse_nav_frame(pd.DataFrame({"净值日期": ["2024-01-02"], "单位净值": [1.0]}))


def test_chain_growth_uses_daily_return_not_cumulative_nav():
    rows = [
        {"date": "2023-01-02", "growthPct": 5.0},  # 首日仅作基点，不参与累乘
        {"date": "2023-01-03", "growthPct": 10.0},
        {"date": "2023-01-04", "growthPct": -10.0},
        {"date": "2023-01-05", "growthPct": 0.0},
    ]
    perf = compute_performance(rows)
    assert perf["basis"] == "dividend_reinvested_nav_growth"
    assert perf["observations"] == 4
    assert [w["key"] for w in perf["windows"]] == ["sinceInception"]  # 短历史不伪造 1y/3y
    win = perf["windows"][0]
    assert win["totalReturnPct"] == _approx(-1.0)  # 1.1 * 0.9 - 1
    assert win["annualizedReturnPct"] is None  # 不足 365 天
    assert win["spanDays"] == 3
    assert win["maxDrawdownPct"] == _approx(10.0)  # 正数 = 跌幅
    assert win["drawdownPeakDate"] == "2023-01-03"
    assert win["drawdownTroughDate"] == "2023-01-04"
    assert win["recoveryDate"] is None
    assert win["recoveryDays"] is None
    expected_vol = 0.10 * math.sqrt(252) * 100.0  # 收益 [10%, -10%, 0%] 的样本标准差为 10%
    assert win["annualizedVolatilityPct"] == _approx(expected_vol)
    assert perf["dataGaps"] == []


def test_missing_or_nan_growth_breaks_chain_and_is_not_zero_filled():
    rows = [
        {"date": "2022-01-03", "growthPct": 0.0},
        {"date": "2022-01-04", "growthPct": 10.0},
        {"date": "2022-01-05", "growthPct": None},
        {"date": "2022-01-06", "growthPct": float("nan")},
        {"date": "2022-01-07", "growthPct": 20.0},
        {"date": "2022-01-10", "growthPct": 10.0},
        {"date": "not-a-date", "growthPct": 5.0},
    ]
    perf = compute_performance(rows)
    assert perf["observations"] == 4  # 两个断点行 + 无效日期行均被剔除，缺失不填 0
    assert [g["date"] for g in perf["dataGaps"]] == ["2022-01-05", "2022-01-06", None]
    assert all(g["reason"] for g in perf["dataGaps"])
    since = perf["windows"][0]
    assert since["key"] == "sinceInception"
    assert since["totalReturnPct"] is None
    assert since["annualizedReturnPct"] is None
    assert since["annualizedVolatilityPct"] is None
    assert since["maxDrawdownPct"] is None
    assert since["drawdownPeakDate"] is None
    assert describe_window_gaps(perf) == ["成立来窗口跨越日增长率缺口，收益/回撤不可计算"]

    # 缺口后的独立片段仍可计算：2022-01-07 作为新基点（+20% 不套用），次日 +10%
    after_gap = compute_performance(rows[4:6])
    assert after_gap["dataGaps"] == []
    assert len(after_gap["windows"]) == 1
    assert after_gap["windows"][0]["totalReturnPct"] == _approx(10.0)


def _three_year_rows():
    dates = ["2021-01-04", "2021-07-01", "2022-01-04", "2022-07-01", "2023-01-03", "2023-07-03", "2024-01-04"]
    growths = [None, 5.0, -2.0, 3.0, 4.0, -1.0, 2.0]
    return [{"date": d, "growthPct": g} for d, g in zip(dates, growths)]


def test_windows_cover_targets_and_annualized_volatility_drawdown_recovery():
    perf = compute_performance(_three_year_rows())
    assert [w["key"] for w in perf["windows"]] == ["1y", "3y", "sinceInception"]
    by_key = {w["key"]: w for w in perf["windows"]}
    ratio = 1.05 * 0.98 * 1.03 * 1.04 * 0.99 * 1.02

    # 首日增长率缺失：仍作为基点 1.0，但如实记录 gap
    assert perf["dataGaps"] == [
        {"date": "2021-01-04", "reason": perf["dataGaps"][0]["reason"]}
    ]
    assert "首日" in perf["dataGaps"][0]["reason"]
    assert describe_window_gaps(perf) == []

    one = by_key["1y"]
    assert one["startDate"] == "2023-07-03"  # 目标 2023-01-04 当天或之后首个观测
    assert one["endDate"] == "2024-01-04"
    assert one["spanDays"] == 185
    assert one["observations"] == 2
    assert one["totalReturnPct"] == _approx(2.0)
    assert one["annualizedReturnPct"] is None  # 不足 365 天
    assert one["annualizedVolatilityPct"] is None  # 仅 1 个收益样本，不足 2 个
    assert one["maxDrawdownPct"] == 0.0
    assert one["drawdownPeakDate"] is None
    assert one["recoveryDate"] is None

    three = by_key["3y"]
    assert three["startDate"] == "2021-01-04"
    assert three["endDate"] == "2024-01-04"
    assert three["spanDays"] == 1095
    assert three["observations"] == 7
    assert three["totalReturnPct"] == _approx((ratio - 1.0) * 100.0)
    assert three["annualizedReturnPct"] == _approx((ratio ** (365.0 / 1095.0) - 1.0) * 100.0)
    rets = [0.05, -0.02, 0.03, 0.04, -0.01, 0.02]
    mean = sum(rets) / len(rets)
    var = sum((r - mean) ** 2 for r in rets) / (len(rets) - 1)
    expected_vol = math.sqrt(var) * math.sqrt(252) * 100.0
    assert three["annualizedVolatilityPct"] == _approx(expected_vol)
    # 2021-07-01 峰 1.05 → 2022-01-04 谷 1.029 为最大回撤 2%；2022-07-01 回到前高修复
    assert three["maxDrawdownPct"] == _approx(2.0)
    assert three["drawdownPeakDate"] == "2021-07-01"
    assert three["drawdownTroughDate"] == "2022-01-04"
    assert three["recoveryDate"] == "2022-07-01"
    assert three["recoveryDays"] == 178

    since = by_key["sinceInception"]
    assert since["startDate"] == "2021-01-04"
    assert since["totalReturnPct"] == _approx(three["totalReturnPct"])
    assert since["annualizedReturnPct"] == _approx(three["annualizedReturnPct"])

    # 去掉前两年：历史不足 3 年 → 不输出 3y 窗口（不能伪造），1y 与成立来仍在
    short = compute_performance(_three_year_rows()[2:])
    assert [w["key"] for w in short["windows"]] == ["1y", "sinceInception"]
    assert short["windows"][0]["totalReturnPct"] == _approx(2.0)
    # 切片后首日（2022-01-04）仅作新基点，其后 +3%、+4%、-1%、+2% 链式累乘
    assert short["windows"][1]["totalReturnPct"] == _approx((1.03 * 1.04 * 0.99 * 1.02 - 1.0) * 100.0)


def test_drawdown_unrecovered_keeps_recovery_null():
    rows = [
        {"date": "2024-01-02", "growthPct": 0.0},
        {"date": "2024-01-03", "growthPct": 20.0},
        {"date": "2024-01-04", "growthPct": -10.0},
        {"date": "2024-01-05", "growthPct": 5.0},
    ]
    win = compute_performance(rows)["windows"][0]
    assert win["maxDrawdownPct"] == _approx(10.0)
    assert win["drawdownPeakDate"] == "2024-01-03"
    assert win["drawdownTroughDate"] == "2024-01-04"
    assert win["recoveryDate"] is None
    assert win["recoveryDays"] is None


def test_drawdown_tie_keeps_first_trough_and_recovers_at_peak():
    rows = [
        {"date": "2024-01-02", "growthPct": 0.0},
        {"date": "2024-01-03", "growthPct": -10.0},
        {"date": "2024-01-04", "growthPct": 11.11111111111111},
        {"date": "2024-01-05", "growthPct": -10.0},
        {"date": "2024-01-08", "growthPct": 11.11111111111111},
    ]
    win = compute_performance(rows)["windows"][0]
    assert win["maxDrawdownPct"] == _approx(10.0)
    assert win["drawdownPeakDate"] == "2024-01-02"
    assert win["drawdownTroughDate"] == "2024-01-03"
    assert win["recoveryDate"] == "2024-01-04"
    assert win["recoveryDays"] == 1


# ===================== 纯函数：同类收益百分位 =====================


def test_peer_percentile_uses_half_ties_and_per_metric_samples():
    # 受试基金（i=0）近1年=10：严格低于 4 只、等于 6 只（含受试自身）、其余 10 只更高
    one_values = [10.0] + [5.0] * 4 + [10.0] * 5 + [20.0] * 10
    rows = []
    for i in range(20):
        rows.append(
            {
                "code": f"{i + 1:06d}",
                "date": "2026-12-28",
                "oneYear": one_values[i],
                "threeYear": None if i == 0 else 7.0,
                "sinceInception": 50.0 if i == 0 else (40.0 if i < 19 else None),
            }
        )
    peer, gaps = compute_peer(rows, "000001", "股票型")
    assert peer is not None
    assert peer["group"] == "股票型"
    assert peer["asOf"] == "2026-12-28"
    assert peer["sampleSize"] == 20
    assert peer["sampleSizes"] == {"oneYear": 20, "threeYear": 19, "sinceInception": 19}
    # 近1年：4 只严格低于 + 6 只等于（含自己）→ (4 + 0.5*6) / 20 * 100 = 35
    assert peer["percentiles"]["oneYearPct"] == _approx(35.0)
    assert peer["percentiles"]["threeYearPct"] is None  # 自己缺值，不计入样本也不可比
    assert peer["percentiles"]["sinceInceptionPct"] is None  # 有效样本 19 < 20
    assert len(gaps) == 2
    assert any("缺少 000001 的近3年收益" in g for g in gaps)
    assert any("样本不足" in g and "19 只 < 20" in g for g in gaps)
    assert all("风险" not in g for g in gaps)

    dup = rows + [
        {"code": "000002", "date": "2026-12-28", "oneYear": -1000.0, "threeYear": 100.0, "sinceInception": -1000.0}
    ]
    peer2, gaps2 = compute_peer(dup, "000001", "股票型")
    assert peer2 == peer  # 重复代码只认首次出现，不改变样本数/百分位
    assert gaps2 == gaps


def test_peer_all_equal_is_fifty_and_sample_20_boundary():
    rows = [
        {"code": f"{i:06d}", "date": "2026-12-28", "oneYear": 10.0, "threeYear": 10.0, "sinceInception": 10.0}
        for i in range(20)
    ]
    peer, gaps = compute_peer(rows, "000000", "指数型")
    assert peer is not None and gaps == []
    assert peer["sampleSizes"] == {"oneYear": 20, "threeYear": 20, "sinceInception": 20}
    assert peer["percentiles"] == {
        "oneYearPct": 50.0,
        "threeYearPct": 50.0,
        "sinceInceptionPct": 50.0,
    }


def test_peer_insufficient_sample_disappears_or_returns_none():
    rows = [
        {"code": f"{i:06d}", "date": "2026-12-28", "oneYear": float(i), "threeYear": float(i), "sinceInception": float(i)}
        for i in range(19)
    ]
    peer, gaps = compute_peer(rows, "000000", "股票型")
    assert peer is None
    assert len(gaps) == 3
    assert all("样本不足" in g and "19 只 < 20" in g for g in gaps)

    missing_subject, gaps_missing = compute_peer(rows, "999999", "股票型")
    assert missing_subject is None
    assert len(gaps_missing) == 1 and "未找到" in gaps_missing[0]

    no_group, gaps_group = compute_peer(rows, "000000", None)
    assert no_group is None and "未映射" in gaps_group[0]
    unknown_group, _ = compute_peer(rows, "000000", "货币型")
    assert unknown_group is None


# ===================== 纯函数：公告 =====================


def test_announcements_personnel_list_url_sort_and_limit():
    rows = [
        {"公告标题": f"公告{i}", "公告日期": f"2024-01-{i:02d}", "报告ID": f"ID{i}"}
        for i in range(1, 26)
    ]
    rows[9]["公告标题"] = "   "  # 2024-01-10 空白标题被跳过
    df = pd.DataFrame(rows)
    items = parse_personnel_announcements(df, "110022")
    assert len(items) == 20
    assert [it["date"] for it in items] == sorted([it["date"] for it in items], reverse=True)
    assert items[0]["date"] == "2024-01-25"
    assert items[0]["title"] == "公告25"
    assert items[0]["reportId"] == "ID25"
    assert all(it["title"] != "公告10" for it in items)
    for it in items:
        assert set(it) == {"title", "date", "reportId", "category", "listUrl", "sourceName"}
        assert it["category"] == "personnel"
        assert it["sourceName"] == "eastmoney"
        assert it["listUrl"] == "https://fundf10.eastmoney.com/jjgg_110022_4.html"
        assert ".pdf" not in it["listUrl"]
    assert [it["title"] for it in parse_personnel_announcements(df, "110022", limit=3)] == [
        "公告25", "公告24", "公告23"
    ]
    assert parse_personnel_announcements(pd.DataFrame(columns=["公告标题", "公告日期", "报告ID"]), "110022") == []
    with _raises(ValueError):
        parse_personnel_announcements(pd.DataFrame({"公告标题": ["x"]}), "110022")


# ===================== 纯函数：响应组装 =====================


def _minimal_perf():
    return compute_performance(
        [
            {"date": "2025-12-31", "growthPct": 0.0},
            {"date": "2026-12-28", "growthPct": 5.0},
        ]
    )


def test_build_dossier_status_notes_gaps_dedup():
    identity = parse_overview_row(dict(BASE_OVERVIEW))
    perf = _minimal_perf()
    disc = {"holdings": None, "industry": None, "reports": [], "announcements": []}

    ok = build_dossier(
        code="110022", identity=identity, performance=perf, disclosure=disc,
        gaps=["同类样本不足"], failures=[], sources=["ak.fund_overview_em"],
    )
    assert ok["status"] == "ok" and ok["degraded"] is False and ok["note"] is None
    assert ok["asOf"] == "2026-12-28"
    assert ok["gaps"] == ["同类样本不足"]

    partial = build_dossier(
        code="110022", identity=identity, performance=perf, disclosure=None,
        gaps=["a"], failures=["rank failed", "rank failed"], sources=["s", "s"],
    )
    assert partial["status"] == "partial" and partial["degraded"] is True
    assert partial["note"] == "rank failed"
    assert partial["gaps"] == ["a", "rank failed"]
    assert partial["sources"] == ["s"]

    only_identity = build_dossier(
        code="110022", identity=identity, performance=None, disclosure=disc,
        gaps=[], failures=[], sources=[],
    )
    assert only_identity["status"] == "partial" and only_identity["degraded"] is True
    assert only_identity["note"] == "部分数据不可用：业绩"
    assert only_identity["asOf"] == "2026-09-30"  # 业绩缺失时回落到基本资料截止日

    unavailable = unavailable_dossier("110022", "chain down")
    assert unavailable["status"] == "unavailable" and unavailable["degraded"] is True
    assert unavailable["note"] == "chain down" and unavailable["gaps"] == ["chain down"]
    assert unavailable["identity"] is None and unavailable["performance"] is None and unavailable["disclosure"] is None
    assert unavailable["sources"] == [] and unavailable["asOf"] is None

    empty = build_dossier(
        code="110022", identity=None, performance=None, disclosure=None,
        gaps=[], failures=[], sources=[],
    )
    assert empty["status"] == "unavailable" and empty["note"] == "所有基金数据接口均不可用"


# ===================== Provider：缓存 / 显式降级 / 复用 =====================


def _patched_limiter_env(monkeypatch):
    """把两类限速器的闸门打桩为放行并计数（不绕过 _em_ak_request/_ak_request 约定本身）。"""
    mod = importlib.import_module("app.providers.akshare_provider")
    for attr in ("acquire", "on_success", "on_failure", "observe"):
        monkeypatch.setattr(mod.EM_LIMITER, attr, lambda *a, **k: True)
        monkeypatch.setattr(mod.AK_OBS_LIMITER, attr, lambda *a, **k: True)
    return mod


def _good_holdings(code):
    return {
        "code": code,
        "quarter": "2026Q3",
        "holdings": [{"code": "600519", "name": "贵州茅台", "weight": 9.5}],
        "source": "akshare-fund-holdings",
    }


def _good_report(code):
    return {
        "code": code,
        "reports": [{"title": "2026年第3季度报告", "date": "2026-10-25", "id": "R1"}],
        "industry": {"asOf": "2026-09-30", "items": [{"name": "制造业", "weight": 80.0}]},
        "source": "akshare-fund-report",
    }


def test_provider_dossier_full_facts_caching_reuse_and_rank_shared(monkeypatch, patched_limiter_env):
    mod = patched_limiter_env
    fake = FakeAk()
    monkeypatch.setitem(sys.modules, "akshare", fake)
    p = mod.AkshareProvider()
    calls = {"holdings": [], "report": []}

    def spy_holdings(code):
        calls["holdings"].append(code)
        return _good_holdings(code)

    def spy_report(code):
        calls["report"].append(code)
        return _good_report(code)

    monkeypatch.setattr(p, "get_fund_holdings", spy_holdings)
    monkeypatch.setattr(p, "get_fund_report", spy_report)

    d = p.get_fund_dossier("110022")
    assert d["code"] == "110022" and d["source"] == "akshare"
    assert d["status"] == "ok" and d["degraded"] is False and d["note"] is None
    assert d["asOf"] == "2026-12-28"
    assert d["identity"]["supported"] is True and d["identity"]["annualFees"]["managementPct"] == 1.2
    perf = d["performance"]
    assert perf["basis"] == "dividend_reinvested_nav_growth"
    assert [w["key"] for w in perf["windows"]] == ["1y", "3y", "sinceInception"]
    since = next(w for w in perf["windows"] if w["key"] == "sinceInception")
    expected_total = (1.1 * 0.95 * 1.02 * 1.03 * 0.99 - 1.0) * 100.0
    assert since["totalReturnPct"] == _approx(expected_total)
    assert since["recoveryDate"] is None and since["recoveryDays"] is None
    assert perf["dataGaps"] == []
    peer = perf["peer"]
    assert peer["group"] == "股票型" and peer["sampleSize"] == 20
    # 唯一最低值也有 0.5 个"等于自身"的一半权重：0.5 / 20 * 100 = 2.5
    assert peer["percentiles"] == {"oneYearPct": 2.5, "threeYearPct": 2.5, "sinceInceptionPct": 2.5}
    disc = d["disclosure"]
    assert set(disc) == {"holdings", "industry", "reports", "announcements"}
    assert disc["holdings"] == {"quarter": "2026Q3", "holdings": [{"code": "600519", "name": "贵州茅台", "weight": 9.5}]}
    assert disc["industry"] == {"asOf": "2026-09-30", "items": [{"name": "制造业", "weight": 80.0}]}
    assert disc["reports"] == [{"title": "2026年第3季度报告", "date": "2026-10-25", "id": "R1"}]
    assert len(disc["announcements"]) == 2
    assert disc["announcements"][0]["date"] == "2026-11-20"
    assert disc["announcements"][0]["listUrl"] == "https://fundf10.eastmoney.com/jjgg_110022_4.html"
    assert d["gaps"] == []
    assert d["sources"] == [
        "ak.fund_overview_em",
        "ak.fund_open_fund_info_em",
        "ak.fund_open_fund_rank_em",
        "ak.fund_portfolio_hold_em",
        "ak.fund_announcement_report_em",
        "ak.fund_portfolio_industry_allocation_em",
        "ak.fund_announcement_personnel_em",
    ]
    assert all(isinstance(s, str) for s in d["sources"])
    assert all(isinstance(g, str) for g in d["gaps"])
    assert json.loads(json.dumps(d, allow_nan=False)) == d
    assert calls == {"holdings": ["110022"], "report": ["110022"]}  # 复用现有两个方法
    assert fake.overview_calls == ["110022"]
    assert fake.nav_calls == [{"symbol": "110022", "indicator": "单位净值走势", "period": "成立来"}]
    assert fake.rank_calls == ["股票型"]
    assert fake.personnel_calls == ["110022"]

    # 二次调用：基本资料/净值/同类表命中缓存，不再请求上游；人事公告列表不缓存，按需直取
    d_again = p.get_fund_dossier("110022")
    assert d_again["performance"]["peer"] == peer
    assert fake.overview_calls == ["110022"]
    assert len(fake.nav_calls) == 1 and fake.rank_calls == ["股票型"]
    assert fake.personnel_calls == ["110022", "110022"]

    # 同组另一只基金：同类收益表整表按组共享，不再重拉
    d_other = p.get_fund_dossier("110023")
    assert fake.rank_calls == ["股票型"]
    assert fake.overview_calls == ["110022", "110023"] and len(fake.nav_calls) == 2
    assert d_other["status"] == "ok" and d_other["performance"]["peer"] is None
    assert any("未找到基金 110023" in g for g in d_other["gaps"])

    # 组表缓存超过 1 小时后才重拉
    cached_ts, cached_rows = p._fund_rank_cache["股票型"]
    p._fund_rank_cache["股票型"] = (time.time() - p.FUND_DOSSIER_RANK_TTL - 1.0, cached_rows)
    p.get_fund_dossier("110024")
    assert fake.rank_calls == ["股票型", "股票型"]


def test_dossier_cache_capacities_bounded_and_env_configurable(monkeypatch):
    for name in ("AK_FUND_OVERVIEW_CACHE_MAX", "AK_FUND_RANK_CACHE_MAX", "AK_FUND_NAV_HISTORY_CACHE_MAX"):
        monkeypatch.delenv(name, raising=False)
    from app.providers.akshare_provider import AkshareProvider
    p = AkshareProvider()
    assert p._fund_overview_cache.capacity == 256
    assert p._fund_rank_cache.capacity == 8
    assert p._fund_nav_history_cache.capacity == 128
    monkeypatch.setenv("AK_FUND_OVERVIEW_CACHE_MAX", "2")
    monkeypatch.setenv("AK_FUND_RANK_CACHE_MAX", "3")
    monkeypatch.setenv("AK_FUND_NAV_HISTORY_CACHE_MAX", "4")
    q = AkshareProvider()
    assert (q._fund_overview_cache.capacity, q._fund_rank_cache.capacity, q._fund_nav_history_cache.capacity) == (2, 3, 4)
    for key in ("a", "b", "c"):
        q._fund_overview_cache[key] = (time.time(), {})
    assert len(q._fund_overview_cache) == 2 and "a" not in q._fund_overview_cache


@parametrize(
    "bad_df",
    [pd.DataFrame(), pd.DataFrame({"基金代码": ["110022"], "日期": ["2026-12-28"]})],
    ids=["empty", "missing_columns"],
)
def test_rank_empty_or_missing_columns_fails_explicitly_and_is_not_cached(monkeypatch, patched_limiter_env, bad_df):
    mod = patched_limiter_env
    fake = FakeAk(rank_df=bad_df)
    monkeypatch.setitem(sys.modules, "akshare", fake)
    p = mod.AkshareProvider()
    monkeypatch.setattr(p, "get_fund_holdings", lambda code: _good_holdings(code))
    monkeypatch.setattr(p, "get_fund_report", lambda code: _good_report(code))

    d = p.get_fund_dossier("110022")
    assert d["status"] == "partial" and d["degraded"] is True
    assert "同类收益表获取失败" in d["note"]
    assert d["performance"] is not None and d["performance"]["peer"] is None
    assert d["identity"] is not None and d["disclosure"] is not None
    assert any("同类收益表获取失败" in g for g in d["gaps"])
    assert "ak.fund_open_fund_rank_em" not in d["sources"]
    assert "股票型" not in p._fund_rank_cache  # 空/缺列失败绝不能写缓存
    assert fake.rank_calls == ["股票型"]

    fake.rank_df = _rank_df()
    d2 = p.get_fund_dossier("110022")
    assert d2["status"] == "ok" and d2["degraded"] is False and d2["note"] is None
    assert d2["performance"]["peer"] is not None
    assert fake.rank_calls == ["股票型", "股票型"]  # 失败后下一次会重试


def test_nav_failure_is_explicit_not_cached_and_recovers(monkeypatch, patched_limiter_env):
    mod = patched_limiter_env
    fake = FakeAk(nav_df=pd.DataFrame())
    monkeypatch.setitem(sys.modules, "akshare", fake)
    p = mod.AkshareProvider()
    monkeypatch.setattr(p, "get_fund_holdings", lambda code: _good_holdings(code))
    monkeypatch.setattr(p, "get_fund_report", lambda code: _good_report(code))

    d = p.get_fund_dossier("110022")
    assert d["status"] == "partial" and d["degraded"] is True
    assert "净值走势获取失败" in d["note"]
    assert d["performance"] is None and d["identity"] is not None and d["disclosure"] is not None
    assert d["asOf"] == "2026-09-30"
    assert "ak.fund_open_fund_info_em" not in d["sources"]
    assert len(fake.nav_calls) == 1

    fake.nav_df = BASE_NAV_DF.copy()
    d2 = p.get_fund_dossier("110022")
    assert d2["status"] == "ok" and d2["note"] is None
    assert d2["performance"] is not None and d2["performance"]["peer"] is not None
    assert len(fake.nav_calls) == 2 and fake.rank_calls == ["股票型"]  # 组表已缓存，可复用


def test_unsupported_fund_still_returns_real_nav_facts_without_peer(monkeypatch, patched_limiter_env):
    mod = patched_limiter_env
    fake = FakeAk(
        overview_row=_overview(
            **{"基金全称": "某货币市场证券投资基金", "基金简称": "某货币A", "基金类型": "货币市场型"}
        )
    )
    monkeypatch.setitem(sys.modules, "akshare", fake)
    p = mod.AkshareProvider()
    monkeypatch.setattr(p, "get_fund_holdings", lambda code: _good_holdings(code))
    monkeypatch.setattr(p, "get_fund_report", lambda code: _good_report(code))

    d = p.get_fund_dossier("000198")
    assert d["identity"]["supported"] is False
    assert "货币" in d["identity"]["unsupportedReason"]
    assert d["performance"] is not None  # 真实 NAV 事实仍返回
    assert [w["key"] for w in d["performance"]["windows"]] == ["1y", "3y", "sinceInception"]
    assert d["performance"]["peer"] is None
    assert d["status"] == "ok" and d["degraded"] is False and d["note"] is None
    assert any("基金类型不支持首期评估" in g for g in d["gaps"])
    assert fake.rank_calls == []  # 不支持类型不请求同类表
    assert "ak.fund_open_fund_rank_em" not in d["sources"]
    assert fake.nav_calls and fake.nav_calls[0]["symbol"] == "000198"


def test_provider_all_legs_fail_returns_unavailable(monkeypatch, patched_limiter_env):
    mod = patched_limiter_env
    fake = FakeAk(fail={"overview", "nav", "personnel"})
    monkeypatch.setitem(sys.modules, "akshare", fake)
    p = mod.AkshareProvider()

    def boom_holdings(code):
        raise ProviderError("holdings down")

    def boom_report(code):
        raise ProviderError("report down")

    monkeypatch.setattr(p, "get_fund_holdings", boom_holdings)
    monkeypatch.setattr(p, "get_fund_report", boom_report)
    d = p.get_fund_dossier("110022")
    assert d["status"] == "unavailable" and d["degraded"] is True
    assert isinstance(d["note"], str) and d["note"]
    for text in ("基本资料获取失败", "净值走势获取失败", "重仓持股获取失败", "定期报告与行业配置获取失败", "人事公告获取失败"):
        assert text in d["note"]
    assert d["identity"] is None and d["performance"] is None and d["disclosure"] is None
    assert d["asOf"] is None and d["sources"] == []
    # 5 条失败 + 因基本资料不可用而无法映射同类组的说明 = 6 条（全部显式，不伪造）
    assert len(d["gaps"]) == 6 and all(isinstance(g, str) for g in d["gaps"])
    assert any("无法确定同类收益组" in g for g in d["gaps"])
    assert fake.rank_calls == []
    assert json.loads(json.dumps(d, allow_nan=False)) == d


def test_disclosure_partial_failures_use_null_not_empty_falsehood(monkeypatch, patched_limiter_env):
    mod = patched_limiter_env
    fake = FakeAk()
    monkeypatch.setitem(sys.modules, "akshare", fake)
    p = mod.AkshareProvider()

    def boom_holdings(code):
        raise ProviderError("holdings down")

    monkeypatch.setattr(p, "get_fund_holdings", boom_holdings)
    monkeypatch.setattr(p, "get_fund_report", lambda code: _good_report(code))
    d1 = p.get_fund_dossier("110022")
    assert d1["status"] == "partial" and d1["degraded"] is True
    assert d1["note"] == "重仓持股获取失败（get_fund_holdings）：holdings down"
    assert d1["disclosure"] is not None  # 其他披露腿仍成功 → disclosure 仍在
    assert d1["disclosure"]["holdings"] is None  # 失败不是空持仓
    assert d1["disclosure"]["industry"] is not None
    assert len(d1["disclosure"]["reports"]) == 1
    assert len(d1["disclosure"]["announcements"]) == 2
    assert any("重仓持股获取失败" in g for g in d1["gaps"])

    def report_with_note(code):
        return {
            "code": code,
            "reports": [{"title": "2026年第3季度报告", "date": "2026-10-25", "id": "R1"}],
            "industry": None,
            "industryNote": "industry blocked",
            "source": "akshare-fund-report",
        }

    monkeypatch.setattr(p, "get_fund_holdings", lambda code: _good_holdings(code))
    monkeypatch.setattr(p, "get_fund_report", report_with_note)
    d2 = p.get_fund_dossier("110022")
    assert d2["status"] == "partial" and d2["degraded"] is True
    assert d2["note"] == "行业配置获取失败（get_fund_report）：industry blocked"
    assert d2["disclosure"]["holdings"] is not None
    assert d2["disclosure"]["industry"] is None  # 行业这一腿失败不能冒充未披露
    assert len(d2["disclosure"]["reports"]) == 1
    assert len(d2["disclosure"]["announcements"]) == 2
    assert "ak.fund_portfolio_industry_allocation_em" not in d2["sources"]


# ===================== 接口 / 序列化 =====================


def _sample_dossier():
    identity = parse_overview_row(dict(BASE_OVERVIEW))
    perf = compute_performance(
        [
            {"date": "2025-01-02", "growthPct": None},
            {"date": "2025-12-31", "growthPct": 10.0},
            {"date": "2026-12-28", "growthPct": 5.0},
        ]
    )
    peer_rows = [
        {
            "code": "110022" if i == 0 else f"{300000 + i:06d}",
            "date": "2026-12-28",
            "oneYear": float(i),
            "threeYear": float(i),
            "sinceInception": float(i),
        }
        for i in range(20)
    ]
    peer, peer_gaps = compute_peer(peer_rows, "110022", "股票型")
    assert peer is not None and peer_gaps == []
    perf["peer"] = peer
    disclosure = {
        "holdings": {"quarter": "2026Q3", "holdings": [{"code": "600519", "name": "贵州茅台", "weight": 9.5}]},
        "industry": {"asOf": "2026-09-30", "items": [{"name": "制造业", "weight": 80.0}]},
        "reports": [{"title": "2026年第3季度报告", "date": "2026-10-25", "id": "R1"}],
        "announcements": [
            {
                "title": "基金经理变更公告",
                "date": "2026-11-20",
                "reportId": "PN002",
                "category": "personnel",
                "listUrl": "https://fundf10.eastmoney.com/jjgg_110022_4.html",
                "sourceName": "eastmoney",
            }
        ],
    }
    return build_dossier(
        code="110022", identity=identity, performance=perf, disclosure=disclosure,
        gaps=["同类样本不足"], failures=[], sources=["ak.fund_overview_em"],
    )


class DummyProvider:
    def __init__(self, result=None, error=None):
        self.result = result
        self.error = error
        self.calls = []

    def get_fund_dossier(self, code):
        self.calls.append(code)
        if self.error is not None:
            raise self.error
        return self.result


def test_endpoint_returns_camelcase_dossier_and_json_serializable(monkeypatch):
    monkeypatch.setenv("SCHEDULERS_ENABLED", "0")
    dummy = DummyProvider(result=_sample_dossier())
    monkeypatch.setattr(main, "_primary", lambda type_: dummy)
    with TestClient(main.app) as client:
        resp = client.get("/fund/dossier", params={"code": "110022"})
    assert resp.status_code == 200
    data = resp.json()
    assert dummy.calls == ["110022"]
    assert set(data) == {
        "code", "asOf", "status", "degraded", "note", "source",
        "identity", "performance", "disclosure", "gaps", "sources",
    }
    assert data["code"] == "110022" and data["status"] == "ok" and data["degraded"] is False
    assert data["source"] == "akshare" and data["asOf"] == "2026-12-28"
    assert set(data["identity"]) == {
        "fullName", "name", "type", "inceptionDate", "sizeText", "sizeAsOf",
        "manager", "company", "custodian", "benchmark", "trackingTarget",
        "annualFees", "supported", "unsupportedReason",
    }
    assert data["identity"]["supported"] is True
    assert set(data["identity"]["annualFees"]) == {"managementPct", "custodianPct", "salesServicePct"}
    perf = data["performance"]
    assert perf["basis"] == "dividend_reinvested_nav_growth"
    assert isinstance(perf["windows"], list) and len(perf["windows"]) >= 1
    assert set(perf["peer"]) == {"group", "asOf", "sampleSize", "sampleSizes", "percentiles"}
    assert set(perf["peer"]["percentiles"]) == {"oneYearPct", "threeYearPct", "sinceInceptionPct"}
    assert set(perf["peer"]["sampleSizes"]) == {"oneYear", "threeYear", "sinceInception"}
    assert set(data["disclosure"]) == {"holdings", "industry", "reports", "announcements"}
    assert isinstance(data["gaps"], list) and all(isinstance(g, str) for g in data["gaps"])
    assert isinstance(data["sources"], list) and all(isinstance(s, str) for s in data["sources"])
    assert json.loads(json.dumps(data, allow_nan=False)) == data


@parametrize("bad_code", ["11002", "1100220", "11002a", "abcdef", "110022 "])
def test_endpoint_rejects_invalid_fund_code(monkeypatch, bad_code):
    monkeypatch.setenv("SCHEDULERS_ENABLED", "0")
    dummy = DummyProvider(result=_sample_dossier())
    monkeypatch.setattr(main, "_primary", lambda type_: dummy)
    with TestClient(main.app) as client:
        resp = client.get("/fund/dossier", params={"code": bad_code})
    assert resp.status_code == 400
    assert resp.json()["detail"] == "基金代码必须为 6 位数字"
    assert dummy.calls == []


def test_endpoint_missing_code_is_422(monkeypatch):
    monkeypatch.setenv("SCHEDULERS_ENABLED", "0")
    dummy = DummyProvider(result=_sample_dossier())
    monkeypatch.setattr(main, "_primary", lambda type_: dummy)
    with TestClient(main.app) as client:
        resp = client.get("/fund/dossier")
    assert resp.status_code == 422
    assert dummy.calls == []


def test_endpoint_provider_error_returns_200_unavailable_envelope(monkeypatch):
    monkeypatch.setenv("SCHEDULERS_ENABLED", "0")
    dummy = DummyProvider(error=ProviderError("fund chain unavailable"))
    monkeypatch.setattr(main, "_primary", lambda type_: dummy)
    with TestClient(main.app) as client:
        resp = client.get("/fund/dossier", params={"code": "110022"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["code"] == "110022" and data["status"] == "unavailable" and data["degraded"] is True
    assert data["note"] == "fund chain unavailable"
    assert data["identity"] is None and data["performance"] is None and data["disclosure"] is None
    assert data["asOf"] is None and data["sources"] == []
    assert data["gaps"] == ["fund chain unavailable"]
    assert json.loads(json.dumps(data, allow_nan=False)) == data


def test_route_registered_once_and_other_fund_routes_untouched():
    paths = [r.path for r in main.app.routes if getattr(r, "path", "") == "/fund/dossier"]
    assert len(paths) == 1
    assert "/fund/holdings" in [r.path for r in main.app.routes]
    assert "/fund/report" in [r.path for r in main.app.routes]


if __name__ == "__main__":
    for _s in (sys.stdout, sys.stderr):
        if hasattr(_s, "reconfigure"):
            _s.reconfigure(encoding="utf-8", errors="replace")
    for _name, _obj in sorted(globals().items()):
        if _name.startswith("test_") and callable(_obj):
            if getattr(_obj, "_case_group", False):
                _obj()
            else:
                _check(_name, lambda fn=_obj: _invoke(fn))
    _passed = sum(1 for _, _ok in _results if _ok)
    print(f"\n===== {_passed}/{len(_results)} 通过 =====")
    sys.exit(0 if _passed == len(_results) else 1)
