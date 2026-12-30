"""P6 离线单测：基金定期报告数据解析契约（不依赖东财可用性）。

运行方式：
    .venv/Scripts/python tests/test_p6_fund_report.py

背景：spike（2026-09-13）确认 `fund_announcement_report_em` 按日期**升序**返回
（升序取 head 会拿到 2013 年老数据，P5 曾因此在财务摘要上踩坑），
本测试用合成数据锁定"倒序取最新 + 定期报告过滤"的契约。
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# CR9-14：用例名含 🔁 等非 GBK 字符，Windows GBK 控制台会 UnicodeEncodeError。
# 自带 UTF-8 输出后，跑本脚本不再需要 PYTHONIOENCODING（errors=replace 兜极端情况）。
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")


import pandas as pd  # noqa: E402

from app.providers.akshare_provider import AkshareProvider  # noqa: E402
from app.providers.base import ProviderError  # noqa: E402

results: list[tuple[str, bool, str]] = []


def check(name: str, cond, detail: str = "") -> None:
    results.append((name, bool(cond), detail))
    print(f"{'OK ' if cond else 'NG '} {name}" + (f" — {detail}" if detail and not cond else ""))


# 模拟 akshare：公告按日期升序（与真实接口一致）
ANNOUNCEMENTS = pd.DataFrame(
    [
        {"基金代码": "110022", "公告标题": "易方达消费行业股票型证券投资基金2013年半年度报告", "基金名称": "易方达消费行业股票", "公告日期": "2013-08-28", "报告ID": "A1"},
        {"基金代码": "110022", "公告标题": "易方达消费行业股票型证券投资基金2013年第3季度报告", "基金名称": "易方达消费行业股票", "公告日期": "2013-10-25", "报告ID": "A2"},
        {"基金代码": "110022", "公告标题": "易方达基金管理有限公司旗下基金资产净值公告", "基金名称": "易方达消费行业股票", "公告日期": "2026-01-02", "报告ID": "A3"},
        {"基金代码": "110022", "公告标题": "易方达消费行业股票型证券投资基金2026年第2季度报告", "基金名称": "易方达消费行业股票", "公告日期": "2026-07-18", "报告ID": "A4"},
        {"基金代码": "110022", "公告标题": "易方达消费行业股票型证券投资基金2026年半年度报告", "基金名称": "易方达消费行业股票", "公告日期": "2026-08-28", "报告ID": "A5"},
    ]
)

INDUSTRY = pd.DataFrame(
    [
        {"序号": 1, "行业类别": "制造业", "占净值比例": 87.08, "市值": 1.3e6, "截止时间": "2025-12-31"},
        {"序号": 2, "行业类别": "农林牧渔业", "占净值比例": 3.18, "市值": 4.7e4, "截止时间": "2025-12-31"},
        {"序号": 3, "行业类别": "信息传输软件业", "占净值比例": 12.6, "市值": 8.9e3, "截止时间": "2025-12-31"},
        {"序号": 4, "行业类别": "合计", "占净值比例": None, "市值": None, "截止时间": "2025-12-31"},
    ]
)


class FakeAk:
    def __init__(self, ann, ind, fail_ann=False, fail_ind=False, empty_ind=False):
        self._ann, self._ind = ann, ind
        self._fail_ann, self._fail_ind = fail_ann, fail_ind
        self._empty_ind = empty_ind
        self.calls: list[str] = []

    def fund_announcement_report_em(self, symbol: str):
        self.calls.append(f"ann:{symbol}")
        if self._fail_ann:
            raise RuntimeError("em blocked")
        return self._ann

    def fund_portfolio_industry_allocation_em(self, symbol: str, date: str):
        self.calls.append(f"ind:{symbol}:{date}")
        if self._fail_ind:
            raise RuntimeError("em blocked")
        if self._empty_ind:
            # 真实 akshare 在 QuarterInfos=[] 时的必然形状：1 列 DataFrame 套 17 个列名。
            raise ValueError(
                "Length mismatch: Expected axis has 1 elements, new values have 17 elements"
            )
        return self._ind


def install(monkeypatch_ak: FakeAk) -> None:
    sys.modules["akshare"] = monkeypatch_ak  # type: ignore[assignment]


def fresh_provider() -> AkshareProvider:
    p = AkshareProvider()
    # 绕开源族限速器（本测试关注解析契约，不关注限流）
    import app.providers.akshare_provider as mod

    mod.EM_LIMITER.acquire = lambda timeout=20.0: True  # type: ignore[assignment]
    mod.EM_LIMITER.on_success = lambda: None  # type: ignore[assignment]
    mod.EM_LIMITER.on_failure = lambda: None  # type: ignore[assignment]
    return p


# ---------- 正常路径 ----------

install(FakeAk(ANNOUNCEMENTS, INDUSTRY))
prov = fresh_provider()
data = prov.get_fund_report("110022")

check("返回 code 与 source", data["code"] == "110022" and "fund-report" in data["source"], str(data.get("source")))
check("报告清单非空", len(data["reports"]) > 0, f"n={len(data['reports'])}")

titles = [r["title"] for r in data["reports"]]
dates = [r["date"] for r in data["reports"]]
check("日期倒序（最新在前）", dates == sorted(dates, reverse=True), str(dates))
check(
    "只保留定期报告（过滤净值公告）",
    all(any(k in t for k in ("季度报告", "半年度报告", "年度报告")) for t in titles),
    str(titles),
)
check("最新一条为 2026 年半年度报告", "2026年半年度报告" in titles[0], titles[0] if titles else "")
check("报告清单上限 8 条", len(data["reports"]) <= 8, f"n={len(data['reports'])}")

ind = data["industry"]
check("行业配置非空", bool(ind), str(ind))
check("行业配置截至日正确", ind and ind["asOf"] == "2025-12-31", str(ind.get("asOf") if ind else None))
check("行业按占比降序", ind and [i["weight"] for i in ind["items"]] == sorted([i["weight"] for i in ind["items"]], reverse=True), str(ind.get("items") if ind else None))
check("合计行（占比缺失）被剔除", ind and all(i["name"] != "合计" for i in ind["items"]))
check("行业配置上限 10 项", ind and len(ind["items"]) <= 10, f"n={len(ind['items']) if ind else 0}")

# 缓存：二次调用不再打外部源
before = len(sys.modules["akshare"].calls)
prov.get_fund_report("110022")
check("6 小时缓存生效（二次调用零外部请求）", len(sys.modules["akshare"].calls) == before, f"calls={sys.modules['akshare'].calls[before:]}")

# ---------- 降级路径 ----------

install(FakeAk(ANNOUNCEMENTS, INDUSTRY, fail_ann=True))
prov2 = fresh_provider()
data2 = prov2.get_fund_report("110022")
check("报告清单失败不阻塞行业配置", len(data2["reports"]) == 0 and bool(data2["industry"]), str(list(data2.keys())))

install(FakeAk(ANNOUNCEMENTS, INDUSTRY, fail_ind=True))
prov3 = fresh_provider()
data3 = prov3.get_fund_report("110022")
check("行业配置失败不阻塞报告清单", len(data3["reports"]) > 0 and data3["industry"] is None)
check(
    "CR10-56：行业配置失败时带 industryNote（不再说成未披露）",
    data3.get("industryNote") == "em blocked",
    str(data3.get("industryNote")),
)
before3 = len(sys.modules["akshare"].calls)
prov3.get_fund_report("110022")
check(
    "CR10-56：部分失败不写 6 小时缓存（二次仍重试行业腿）",
    len(sys.modules["akshare"].calls) > before3,
    f"calls={sys.modules['akshare'].calls[before3:]}",
)

# CR10-56：行业两年都明确答空（上游事实）与"这一轮取不到"必须是两态
install(FakeAk(ANNOUNCEMENTS, pd.DataFrame()))
prov5 = fresh_provider()
data5 = prov5.get_fund_report("110022")
check(
    "CR10-56：行业两年答空 ⇒ 无 industryNote（真未披露）",
    len(data5["reports"]) > 0 and data5["industry"] is None and "industryNote" not in data5,
    str(list(data5.keys())),
)
before5 = len(sys.modules["akshare"].calls)
prov5.get_fund_report("110022")
check(
    "CR10-56：行业明确答空仍写缓存（二次零请求）",
    len(sys.modules["akshare"].calls) == before5,
    f"calls={sys.modules['akshare'].calls[before5:]}",
)

# CR10-56：真实 akshare 的 `QuarterInfos=[]` 会先抛 pandas Length mismatch；
# 这仍是"上游明确答空"，必须落灰色未披露，而不是 amber「获取失败」。
install(FakeAk(ANNOUNCEMENTS, INDUSTRY, empty_ind=True))
prov6 = fresh_provider()
data6 = prov6.get_fund_report("110022")
check(
    "CR10-56：akshare 空表 Length mismatch ⇒ 无 industryNote（真未披露）",
    len(data6["reports"]) > 0 and data6["industry"] is None and "industryNote" not in data6,
    str(list(data6.keys())),
)
before6 = len(sys.modules["akshare"].calls)
prov6.get_fund_report("110022")
check(
    "CR10-56：Length mismatch 空表仍写缓存（二次零请求）",
    len(sys.modules["akshare"].calls) == before6,
    f"calls={sys.modules['akshare'].calls[before6:]}",
)

# 真实 000015 暴露：空表虽被消费侧判为披露为空，却先经 `_em_request` 记了两次
# 上游失败，恰好触发东财全源熔断。计数必须和"空披露 vs 真失败"保持同一口径。
import app.providers.akshare_provider as provider_mod


class Tracker:
    def __init__(self):
        self.successes = 0
        self.failures = 0

    def acquire(self, timeout=20.0):
        return True

    def on_success(self):
        self.successes += 1

    def on_failure(self):
        self.failures += 1


def get_report_with_tracker(fake_ak):
    install(fake_ak)
    prov = fresh_provider()
    tracker = Tracker()
    original = provider_mod.EM_LIMITER
    provider_mod.EM_LIMITER = tracker
    try:
        data = prov.get_fund_report("110022")
    finally:
        provider_mod.EM_LIMITER = original
    return data, tracker


data7, tracker7 = get_report_with_tracker(FakeAk(ANNOUNCEMENTS, INDUSTRY, empty_ind=True))
check(
    "行业两年空表不记失败：报告成功 + 两次明确空表均为上游成功",
    data7["industry"] is None
    and "industryNote" not in data7
    and tracker7.successes == 3
    and tracker7.failures == 0,
    f"successes={tracker7.successes} failures={tracker7.failures} keys={list(data7.keys())}",
)

data8, tracker8 = get_report_with_tracker(FakeAk(ANNOUNCEMENTS, INDUSTRY, fail_ind=True))
check(
    "行业真实失败仍两次记失败并保留 industryNote",
    data8["industry"] is None
    and data8.get("industryNote") == "em blocked"
    and tracker8.successes == 1
    and tracker8.failures == 2,
    f"successes={tracker8.successes} failures={tracker8.failures} note={data8.get('industryNote')}",
)

install(FakeAk(ANNOUNCEMENTS, INDUSTRY, fail_ann=True, fail_ind=True))
prov4 = fresh_provider()
try:
    prov4.get_fund_report("110022")
    check("全部失败 → ProviderError（页面显式缺口）", False, "未抛错")
except ProviderError as e:
    check("全部失败 → ProviderError（页面显式缺口）", "fund report failed" in str(e), str(e)[:80])

# 真实上游按年度返回多个报告期；行业配置只能取最新一期，不能把 Q3/Q2/Q1 混在一起。
INDUSTRY_MULTI_QUARTER = pd.DataFrame(
    [
        {"序号": 1, "行业类别": "制造业", "占净值比例": 80.0, "市值": 1.0, "截止时间": "2026-09-30"},
        {"序号": 2, "行业类别": "农林牧渔业", "占净值比例": 10.0, "市值": 2.0, "截止时间": "2026-09-30"},
        {"序号": 3, "行业类别": "制造业", "占净值比例": 75.0, "市值": 3.0, "截止时间": "2026-06-30"},
        {"序号": 4, "行业类别": "农林牧渔业", "占净值比例": 15.0, "市值": 4.0, "截止时间": "2026-06-30"},
        {"序号": 5, "行业类别": "金融业", "占净值比例": 5.0, "市值": 5.0, "截止时间": "2026-06-30"},
    ]
)
install(FakeAk(ANNOUNCEMENTS, INDUSTRY_MULTI_QUARTER))
prov_multi = fresh_provider()
data_multi = prov_multi.get_fund_report("110022")
ind_multi = data_multi.get("industry") or {}
check(
    "行业配置只保留最新报告期（不混入往季行业）",
    ind_multi.get("asOf") == "2026-09-30"
    and ind_multi.get("items") == [
        {"name": "制造业", "weight": 80.0},
        {"name": "农林牧渔业", "weight": 10.0},
    ],
    str(ind_multi),
)

failed = [r for r in results if not r[1]]
print(f"\n== 基金定期报告解析单测：{len(results) - len(failed)}/{len(results)} 通过 ==")
if failed:
    for name, _, detail in failed:
        print(f"  - {name} {detail}")
    sys.exit(1)
