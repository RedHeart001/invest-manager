"""P2-2 基金报告失败降级守护测试（离线，不依赖东财可用性）。

运行方式（在 data-service 目录）：
    .venv/Scripts/python tests/test_review_fund_report.py

锁定契约：
  (a) 报告清单失败 + 行业配置成功：两条腿错误分开记录（reportsNote），
      dossier 保留行业部分并把报告清单失败写入 gap/note，整体 partial，不写 6h 成功缓存；
  (b) 新品明确返回空报告清单（pandas 空表形态）仍算成功并正常缓存，dossier 整体 ok；
  (c) 两条腿都成功时输出结构、来源与缓存语义不变。
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")

import pandas as pd  # noqa: E402

from app.providers.base import ProviderError  # noqa: E402

results: list[tuple[str, bool, str]] = []


def check(name: str, cond, detail: str = "") -> None:
    results.append((name, bool(cond), detail))
    print(f"{'OK ' if cond else 'NG '} {name}" + (f" — {detail}" if detail and not cond else ""))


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
    """合成 akshare：覆盖 dossier 所需的全部接口，可分别注入各腿失败/空表。"""

    def __init__(
        self,
        report_mode="ok",
        industry_mode="ok",
        holdings_mode="ok",
        personnel_mode="ok",
    ):
        self.report_mode = report_mode
        self.industry_mode = industry_mode
        self.holdings_mode = holdings_mode
        self.personnel_mode = personnel_mode
        self.report_calls = []
        self.industry_calls = []
        self.holdings_calls = []
        self.personnel_calls = []
        self.overview_calls = []
        self.nav_calls = []
        self.rank_calls = []

    def fund_overview_em(self, symbol):
        self.overview_calls.append(symbol)
        row = dict(BASE_OVERVIEW)
        row["基金代码"] = symbol
        return pd.DataFrame([row])

    def fund_open_fund_info_em(self, symbol, indicator=None, period=None):
        self.nav_calls.append({"symbol": symbol, "indicator": indicator, "period": period})
        return BASE_NAV_DF.copy()

    def fund_open_fund_rank_em(self, symbol):
        self.rank_calls.append(symbol)
        return _rank_df()

    def fund_announcement_personnel_em(self, symbol):
        self.personnel_calls.append(symbol)
        if self.personnel_mode == "fail":
            raise RuntimeError("announcements blocked")
        return _personnel_df()

    def fund_portfolio_hold_em(self, symbol, date):
        self.holdings_calls.append({"symbol": symbol, "date": date})
        if self.holdings_mode == "fail":
            raise RuntimeError("holdings blocked")
        return pd.DataFrame(
            [
                {
                    "股票代码": "600519",
                    "股票名称": "贵州茅台",
                    "占净值比例": 9.5,
                    "季度": "2026Q3",
                }
            ]
        )

    def fund_announcement_report_em(self, symbol):
        self.report_calls.append(symbol)
        if self.report_mode == "fail":
            raise RuntimeError("report list blocked")
        if self.report_mode == "empty":
            # 真实 akshare 在公告表为空时的必然形状（_em_announcement_request 映射为明确答空）。
            raise ValueError(
                "Length mismatch: Expected axis has 0 elements, new values have 8 elements"
            )
        return pd.DataFrame(
            [
                {
                    "公告标题": "2026年第3季度报告",
                    "公告日期": "2026-10-25",
                    "报告ID": "R1",
                }
            ]
        )

    def fund_portfolio_industry_allocation_em(self, symbol, date):
        self.industry_calls.append({"symbol": symbol, "date": date})
        if self.industry_mode == "fail":
            raise RuntimeError("industry blocked")
        if self.industry_mode == "empty":
            raise ValueError(
                "Length mismatch: Expected axis has 1 elements, new values have 17 elements"
            )
        return pd.DataFrame(
            [
                {
                    "行业类别": "制造业",
                    "占净值比例": 80.0,
                    "截止时间": "2026-09-30",
                }
            ]
        )


def make_provider(fake: FakeAk):
    sys.modules["akshare"] = fake  # type: ignore[assignment]
    import app.providers.akshare_provider as mod

    for limiter in (mod.EM_LIMITER, mod.AK_OBS_LIMITER):
        limiter.acquire = lambda *a, **k: True  # type: ignore[assignment]
        limiter.on_success = lambda *a, **k: None  # type: ignore[assignment]
        limiter.on_failure = lambda *a, **k: None  # type: ignore[assignment]
        limiter.observe = lambda *a, **k: True  # type: ignore[assignment]
    return mod.AkshareProvider()


GOOD_INDUSTRY = {"asOf": "2026-09-30", "items": [{"name": "制造业", "weight": 80.0}]}
GOOD_REPORTS = [{"title": "2026年第3季度报告", "date": "2026-10-25", "id": "R1"}]

# ===================== (a) 报告清单失败 + 行业成功 =====================

fake = FakeAk(report_mode="fail", industry_mode="ok")
prov = make_provider(fake)
data = prov.get_fund_report("110022")
check(
    "(a) provider：报告清单失败不阻塞行业，reports=[] 且行业保留",
    data["reports"] == [] and data.get("industry") == GOOD_INDUSTRY,
    str(data),
)
check(
    "(a) provider：报告清单错误单独挂在 reportsNote，不冒充 industryNote",
    data.get("reportsNote") == "report list blocked" and "industryNote" not in data,
    str(list(data.keys())),
)
check(
    "(a) provider：报告清单失败不写 6h 成功缓存",
    "110022" not in prov._fund_report_cache,
    str(list(prov._fund_report_cache.keys())),
)
report_calls = len(fake.report_calls)
industry_calls = len(fake.industry_calls)
again = prov.get_fund_report("110022")
check(
    "(a) provider：二次调用两条腿都重新请求（无成功缓存）",
    len(fake.report_calls) == report_calls + 1
    and len(fake.industry_calls) == industry_calls + 1
    and "110022" not in prov._fund_report_cache,
    f"report_calls={len(fake.report_calls)} industry_calls={len(fake.industry_calls)}",
)
check(
    "(a) provider：二次返回仍为带 reportsNote 的部分结果",
    again.get("reportsNote") == "report list blocked" and again.get("industry") == GOOD_INDUSTRY,
    str(again),
)

fake = FakeAk(report_mode="fail", industry_mode="ok")
prov = make_provider(fake)
d = prov.get_fund_dossier("110022")
disc = d.get("disclosure") or {}
gap = "定期报告清单获取失败（get_fund_report）：report list blocked"
check(
    "(a) dossier：报告清单失败+行业成功不再整体 ok（partial/degraded）",
    d["status"] == "partial" and d["degraded"] is True and d["note"] is not None,
    f"status={d['status']} degraded={d['degraded']} note={d['note']}",
)
check(
    "(a) dossier：保留行业配置成功部分",
    disc.get("industry") == GOOD_INDUSTRY,
    str(disc.get("industry")),
)
check(
    "(a) dossier：reports 保持数组（消费侧契约）且不挂报告清单来源",
    disc.get("reports") == [] and "ak.fund_announcement_report_em" not in d["sources"],
    f"reports={disc.get('reports')} sources={d['sources']}",
)
check(
    "(a) dossier：行业配置来源保留",
    "ak.fund_portfolio_industry_allocation_em" in d["sources"],
    str(d["sources"]),
)
check(
    "(a) dossier：报告清单失败写入 gap 与 note",
    gap in d["gaps"] and gap in d["note"],
    f"gaps={d['gaps']} note={d['note']}",
)
check(
    "(a) dossier：报告清单失败不写 6h 成功缓存",
    "110022" not in prov._fund_report_cache,
    str(list(prov._fund_report_cache.keys())),
)

# 即使持仓/人事公告也失败，只要行业配置成功，disclosure 仍必须保留行业部分。
fake = FakeAk(
    report_mode="fail",
    industry_mode="ok",
    holdings_mode="fail",
    personnel_mode="fail",
)
prov = make_provider(fake)
d = prov.get_fund_dossier("110022")
disc = d.get("disclosure") or {}
check(
    "(a) dossier：其他披露腿失败时仍保留成功的行业配置",
    d["status"] == "partial" and disc.get("industry") == GOOD_INDUSTRY and disc.get("reports") == [],
    f"status={d['status']} disclosure={disc}",
)

# ===================== (b) 明确空报告清单仍成功并缓存 =====================

fake = FakeAk(report_mode="empty", industry_mode="ok")
prov = make_provider(fake)
data = prov.get_fund_report("110022")
check(
    "(b) provider：明确空报告清单+行业成功 ⇒ 无 notes，正常写 6h 缓存",
    data["reports"] == []
    and data.get("industry") == GOOD_INDUSTRY
    and "reportsNote" not in data
    and "industryNote" not in data
    and "110022" in prov._fund_report_cache,
    f"keys={list(data.keys())} cached={'110022' in prov._fund_report_cache}",
)
report_calls = len(fake.report_calls)
industry_calls = len(fake.industry_calls)
again = prov.get_fund_report("110022")
check(
    "(b) provider：明确空清单二次调用命中缓存零请求",
    len(fake.report_calls) == report_calls
    and len(fake.industry_calls) == industry_calls
    and again["reports"] == []
    and again.get("industry") == GOOD_INDUSTRY,
    f"report_calls={len(fake.report_calls)} industry_calls={len(fake.industry_calls)}",
)

fake = FakeAk(report_mode="empty", industry_mode="ok")
prov = make_provider(fake)
d = prov.get_fund_dossier("110022")
disc = d.get("disclosure") or {}
check(
    "(b) dossier：明确空报告清单+行业成功仍整体 ok（无缺口）",
    d["status"] == "ok"
    and d["degraded"] is False
    and d["note"] is None
    and d["gaps"] == [],
    f"status={d['status']} note={d['note']} gaps={d['gaps']}",
)
check(
    "(b) dossier：reports=[] 且行业保留",
    disc.get("reports") == [] and disc.get("industry") == GOOD_INDUSTRY,
    str(disc),
)

# 新品：报告清单与行业配置都明确答空，同样是成功而非取数失败。
fake = FakeAk(report_mode="empty", industry_mode="empty")
prov = make_provider(fake)
data = prov.get_fund_report("110022")
check(
    "(b) provider：新品报告清单与行业均明确答空 ⇒ 无 notes 且正常缓存",
    data["reports"] == []
    and data.get("industry") is None
    and "reportsNote" not in data
    and "industryNote" not in data
    and "110022" in prov._fund_report_cache,
    f"keys={list(data.keys())} data={data}",
)
d = prov.get_fund_dossier("110022")
disc = d.get("disclosure") or {}
check(
    "(b) dossier：新品明确答空仍整体 ok，reports=[]、industry=None",
    d["status"] == "ok"
    and d["degraded"] is False
    and d["gaps"] == []
    and disc.get("reports") == []
    and disc.get("industry") is None,
    f"status={d['status']} note={d['note']} gaps={d['gaps']} disclosure={disc}",
)

# ===================== (c) 双腿成功：结构与缓存语义不变 =====================

fake = FakeAk(report_mode="ok", industry_mode="ok")
prov = make_provider(fake)
data = prov.get_fund_report("110022")
check(
    "(c) provider：双腿成功仅四个既有键，输出结构与语义不变",
    set(data) == {"code", "reports", "industry", "source"}
    and data["code"] == "110022"
    and data["reports"] == GOOD_REPORTS
    and data["industry"] == GOOD_INDUSTRY,
    str(data),
)
check(
    "(c) provider：双腿成功照常写 6h 缓存",
    "110022" in prov._fund_report_cache,
    str(list(prov._fund_report_cache.keys())),
)
report_calls = len(fake.report_calls)
industry_calls = len(fake.industry_calls)
again = prov.get_fund_report("110022")
check(
    "(c) provider：双腿成功二次调用命中缓存零请求",
    len(fake.report_calls) == report_calls
    and len(fake.industry_calls) == industry_calls
    and again == data,
    f"report_calls={len(fake.report_calls)} industry_calls={len(fake.industry_calls)}",
)

fake = FakeAk(report_mode="ok", industry_mode="ok")
prov = make_provider(fake)
d = prov.get_fund_dossier("110022")
disc = d.get("disclosure") or {}
check(
    "(c) dossier：双腿成功整体 ok、无缺口",
    d["status"] == "ok" and d["degraded"] is False and d["note"] is None and d["gaps"] == [],
    f"status={d['status']} note={d['note']} gaps={d['gaps']}",
)
check(
    "(c) dossier：披露保留报告清单与行业配置",
    disc.get("reports") == GOOD_REPORTS and disc.get("industry") == GOOD_INDUSTRY,
    str(disc),
)
check(
    "(c) dossier：sources 同时包含报告清单与行业配置来源",
    "ak.fund_announcement_report_em" in d["sources"]
    and "ak.fund_portfolio_industry_allocation_em" in d["sources"],
    str(d["sources"]),
)

# ===================== 回归：只失败行业配置时语义不变 =====================

fake = FakeAk(report_mode="ok", industry_mode="fail")
prov = make_provider(fake)
data = prov.get_fund_report("110022")
check(
    "回归：行业失败+报告成功 ⇒ 仅 industryNote，无 reportsNote，不写缓存",
    data.get("industryNote") == "industry blocked"
    and "reportsNote" not in data
    and data["reports"] == GOOD_REPORTS
    and data.get("industry") is None
    and "110022" not in prov._fund_report_cache,
    str(data),
)
d = prov.get_fund_dossier("110022")
disc = d.get("disclosure") or {}
gap = "行业配置获取失败（get_fund_report）：industry blocked"
check(
    "回归：行业失败 dossier 保留报告清单，只记行业 gap",
    d["status"] == "partial"
    and disc.get("industry") is None
    and disc.get("reports") == GOOD_REPORTS
    and gap in d["gaps"]
    and gap in d["note"]
    and "ak.fund_announcement_report_em" in d["sources"]
    and "ak.fund_portfolio_industry_allocation_em" not in d["sources"],
    f"note={d['note']} gaps={d['gaps']} sources={d['sources']}",
)

# ===================== 回归：两条腿都失败仍显式报错 =====================

fake = FakeAk(report_mode="fail", industry_mode="fail")
prov = make_provider(fake)
try:
    prov.get_fund_report("110022")
    check("回归：双腿失败仍抛 ProviderError 并区分两类错误", False, "未抛错")
except ProviderError as e:
    msg = str(e)
    check(
        "回归：双腿失败仍抛 ProviderError 并区分两类错误",
        "fund report failed" in msg
        and "报告清单获取失败：report list blocked" in msg
        and "行业配置获取失败：industry blocked" in msg
        and "110022" not in prov._fund_report_cache,
        msg,
    )

failed = [r for r in results if not r[1]]
print(f"\n== P2-2 基金报告失败降级单测：{len(results) - len(failed)}/{len(results)} 通过 ==")
if failed:
    for name, _, detail in failed:
        print(f"  - {name} {detail}")
    sys.exit(1)
