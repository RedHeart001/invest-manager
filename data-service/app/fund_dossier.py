"""基金档案（fund dossier）纯计算层：外部行 → 可核验事实。

不访问网络、不写盘、不依赖 Provider；Provider 负责按既有 limiter/watchdog 取数并缓存，
本模块只做解析与计算，便于用合成输入做守护测试。

口径约定：
- 收益 = 单位净值「日增长率」按日链式相乘得到的分红再投资指数，不是累计净值，也不是场内价格。
- 所有缺失数值返回 None；百分比数值字段 12.34 表示 12.34%。
- maxDrawdownPct 为**正数**表示最大回撤跌幅（25.0 = 回撤 25%）。
- 日增长率缺失/NaN 不填 0：该行剔除并记入 dataGaps，链式序列断开；跨越断点的
  窗口收益/年化/波动/回撤整组为 None（不伪造），而非只算剩余片段。
"""

from __future__ import annotations

import math
import re
from datetime import date, datetime
from typing import Any

PERF_BASIS = "dividend_reinvested_nav_growth"
MIN_PEER_SAMPLE = 20
PEER_GROUPS = ("股票型", "混合型", "指数型", "债券型")
SUPPORTED_TYPE_KEYWORDS = ("股票", "混合", "指数", "债券")
TRADING_DAYS_PER_YEAR = 252
WINDOW_LABELS = {"1y": "近1年", "3y": "近3年", "sinceInception": "成立来"}

_MISSING_TOKENS = {
    "", "nan", "none", "nat", "null", "<na>", "---", "--", "-", "—", "——", "–", "－", "暂无",
}
_DATE_RE = re.compile(r"(\d{4})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?")
_COMPACT_DATE_RE = re.compile(r"(?<!\d)(\d{4})(\d{2})(\d{2})(?!\d)")
_FEE_RE = re.compile(r"(-?\d+(?:\.\d+)?)\s*[%％]")
_SIZE_ASOF_RE = re.compile(
    r"截止至[：:]?\s*(\d{4})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?"
)


def clean_text(value: Any) -> str | None:
    """外部文本清洗：None/NaN/常见占位符统一为 None；其余保留原文（去首尾空白）。"""
    if value is None:
        return None
    try:
        if math.isnan(value):
            return None
    except (TypeError, ValueError):
        pass
    s = str(value).strip()
    if not s or s.lower() in _MISSING_TOKENS:
        return None
    return s


def finite_float(value: Any) -> float | None:
    """外部数值 → 有限 float；缺失/NaN/±inf/不可解析 → None。不把缺失当 0。"""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, str):
        s = value.strip().replace(",", "").replace("，", "")
        if not s or s.lower() in _MISSING_TOKENS:
            return None
        s = s.rstrip("%％").strip()
        if s.startswith("+"):
            s = s[1:]
        try:
            x = float(s)
        except ValueError:
            return None
    else:
        try:
            x = float(value)
        except (TypeError, ValueError):
            return None
    if not math.isfinite(x):
        return None
    return 0.0 if x == 0 else x


def _to_date(value: Any) -> date | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    s = clean_text(value)
    if not s:
        return None
    m = _DATE_RE.search(s) or _COMPACT_DATE_RE.search(s)
    if not m:
        return None
    try:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None


def to_iso_date(value: Any) -> str | None:
    d = _to_date(value)
    return d.isoformat() if d else None


def normalize_fund_code(value: Any) -> str | None:
    """基金代码归一为 6 位数字字符串；无法识别或位数不合规返回 None。"""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        try:
            x = float(value)
        except (TypeError, ValueError):
            return None
        if not math.isfinite(x) or not x.is_integer() or not (0 <= x <= 999999):
            return None
        return f"{int(x):06d}"
    s = clean_text(value)
    if not s:
        return None
    m = re.match(r"(\d{6})(?!\d)", s)
    if m:
        return m.group(1)
    if s.isascii() and s.isdigit() and len(s) <= 6:
        return s.zfill(6)
    return None


def parse_fee_pct(value: Any) -> float | None:
    """费率文本如 '1.20%（每年）' → 1.20；'---（每年）' → None；无百分号视为缺失。"""
    s = clean_text(value)
    if not s:
        return None
    m = _FEE_RE.search(s)
    if not m:
        return None
    return finite_float(m.group(1))


def parse_size(value: Any) -> tuple[str | None, str | None]:
    """净资产规模文本 → (规模原文去掉截止日, 截止日 ISO)。缺日期/缺规模各自为 None。"""
    s = clean_text(value)
    if not s:
        return None, None
    as_of = None
    m = _SIZE_ASOF_RE.search(s)
    if m:
        as_of = to_iso_date(f"{m.group(1)}-{m.group(2)}-{m.group(3)}")
    text = re.sub(r"[（(]\s*截止至[^）)]*[）)]", "", s)
    if "截止至" in text:
        text = text.split("截止至", 1)[0]
    text = re.sub(r"[（(]\s*[）)]", "", text).strip(" ;；,，、")
    if not text or text.lower() in _MISSING_TOKENS:
        text = None
    return text, as_of


def peer_group_for_type(type_: Any) -> str | None:
    """基金类型 → 同类收益表组名；顺序固定：指数→股票→混合→债券，其他不给比较。"""
    t = clean_text(type_) or ""
    if "指数" in t:
        return "指数型"
    if "股票" in t:
        return "股票型"
    if "混合" in t:
        return "混合型"
    if "债券" in t:
        return "债券型"
    return None


def classify_fund_support(type_: Any, name: Any = None, full_name: Any = None) -> tuple[bool | None, str | None]:
    """首期是否属于可评估/可建议的场外基金类型；返回 (supported, unsupportedReason)。

    不支持类型优先按类型+全称+简称联合排除：货币/QDII/FOF/REITs/LOF，以及不含
    「联接」的 ETF（场内）。ETF 联接按基本资料类型归为指数/股票等，仍可支持。
    类型缺失时为 None（无法判定），不猜。
    """
    t = clean_text(type_)
    if not t:
        return None, "缺少基金类型，无法判定是否属于首期支持范围"
    n = clean_text(name) or ""
    f = clean_text(full_name) or ""
    combined = " ".join([t, n, f])
    upper = combined.upper()
    if "货币" in combined:
        return False, "货币基金不在首期支持范围"
    if "QDII" in upper:
        return False, "QDII 基金不在首期支持范围"
    if "FOF" in upper:
        return False, "FOF 基金不在首期支持范围"
    if "REIT" in upper:
        return False, "REITs 基金不在首期支持范围"
    if "LOF" in upper:
        return False, "LOF 基金不在首期支持范围（场内可交易，不以单位净值评估场内价格）"
    has_feeder = "联接" in combined
    if ("ETF" in upper or "交易型开放式" in combined) and not has_feeder:
        return False, "场内 ETF 不在首期支持范围（不以单位净值评估场内价格）"
    if any(k in t for k in SUPPORTED_TYPE_KEYWORDS):
        return True, None
    return False, f"基金类型「{t}」不在首期支持范围（仅支持场外股票/混合/指数/债券型）"


def parse_overview_row(row: Any) -> dict:
    """基本资料表首行 → identity。字段缺失一律 None，不做推断。"""
    full_name = clean_text(row.get("基金全称"))
    name = clean_text(row.get("基金简称"))
    type_ = clean_text(row.get("基金类型"))
    size_text, size_as_of = parse_size(row.get("净资产规模"))
    supported, reason = classify_fund_support(type_, name, full_name)
    return {
        "fullName": full_name,
        "name": name,
        "type": type_,
        "inceptionDate": to_iso_date(row.get("成立日期/规模")),
        "sizeText": size_text,
        "sizeAsOf": size_as_of,
        "manager": clean_text(row.get("基金经理人")),
        "company": clean_text(row.get("基金管理人")),
        "custodian": clean_text(row.get("基金托管人")),
        "benchmark": clean_text(row.get("业绩比较基准")),
        "trackingTarget": clean_text(row.get("跟踪标的")),
        "annualFees": {
            "managementPct": parse_fee_pct(row.get("管理费率")),
            "custodianPct": parse_fee_pct(row.get("托管费率")),
            "salesServicePct": parse_fee_pct(row.get("销售服务费率")),
        },
        "supported": supported,
        "unsupportedReason": reason,
    }


def parse_nav_frame(df: Any) -> list[dict]:
    """单位净值走势表 → [{date: ISO|null, growthPct: float|null}]，按日期升序（缺日期最后）。

    缺表/缺列抛 ValueError（由 Provider 转成显式失败，不缓存失败）。
    """
    if df is None or len(df) == 0:
        raise ValueError("净值走势为空")
    date_col = next((c for c in df.columns if "净值日期" in str(c)), None)
    growth_col = next((c for c in df.columns if "日增长率" in str(c)), None)
    if date_col is None or growth_col is None:
        raise ValueError(
            f"净值走势缺列（需要 净值日期/日增长率），实际列={[str(c) for c in df.columns][:8]}"
        )
    rows = [
        {
            "date": to_iso_date(r.get(date_col)),
            "growthPct": finite_float(r.get(growth_col)),
        }
        for _, r in df.iterrows()
    ]
    rows.sort(key=lambda x: (x["date"] is None, x["date"] or ""))
    return rows


def parse_rank_frame(df: Any) -> list[dict]:
    """同类收益表 → 归一化行。空表/缺列/无有效行/全无收益数值 = 显式失败（ValueError）。"""
    if df is None or len(df) == 0:
        raise ValueError("同类收益表为空")
    cols = {str(c): c for c in df.columns}
    required = ("基金代码", "日期", "近1年", "近3年", "成立来")
    missing = [c for c in required if c not in cols]
    if missing:
        raise ValueError(f"同类收益表缺列 {missing}，实际列={list(cols)[:12]}")
    rows: list[dict] = []
    for _, r in df.iterrows():
        code = normalize_fund_code(r.get(cols["基金代码"]))
        if code is None:
            continue
        rows.append(
            {
                "code": code,
                "date": to_iso_date(r.get(cols["日期"])),
                "oneYear": finite_float(r.get(cols["近1年"])),
                "threeYear": finite_float(r.get(cols["近3年"])),
                "sinceInception": finite_float(r.get(cols["成立来"])),
            }
        )
    if not rows:
        raise ValueError("同类收益表无有效基金代码行")
    if not any(r[k] is not None for r in rows for k in ("oneYear", "threeYear", "sinceInception")):
        raise ValueError("同类收益表无有效收益数值")
    return rows


_PEER_FIELDS = (
    ("oneYearPct", "oneYear", "近1年"),
    ("threeYearPct", "threeYear", "近3年"),
    ("sinceInceptionPct", "sinceInception", "成立来"),
)


def compute_peer(rows: list[dict], subject_code: str, group: str | None) -> tuple[dict | None, list[str]]:
    """组内收益百分位：严格低于 + 0.5×等于)/有效样本数×100；每项有效样本 <20 则该题为 null。

    各指标独立计数（缺失/非数值不计入样本）；仅输出已计算项，三项都不可比时 peer=None。
    这是同类收益排名，不是风险排名。
    """
    gaps: list[str] = []
    if group not in PEER_GROUPS:
        gaps.append("基金类型未映射到同类收益组（股票型/混合型/指数型/债券型），不计算同类收益百分位")
        return None, gaps
    by_code: dict[str, dict] = {}
    for r in rows or []:
        code = normalize_fund_code(r.get("code"))
        if code is None or code in by_code:
            continue
        by_code[code] = r
    if not by_code:
        gaps.append(f"同类收益表（{group}）无有效基金行，不计算同类收益百分位")
        return None, gaps
    subject = by_code.get(subject_code)
    if subject is None:
        gaps.append(f"同类收益表（{group}）未找到基金 {subject_code}，不计算同类收益百分位")
        return None, gaps
    sample_sizes: dict[str, int] = {}
    percentiles: dict[str, float | None] = {}
    any_computed = False
    for pkey, mkey, label in _PEER_FIELDS:
        subject_value = finite_float(subject.get(mkey))
        values = [finite_float(r.get(mkey)) for r in by_code.values()]
        valid = [v for v in values if v is not None]
        n = len(valid)
        sample_sizes[mkey] = n
        if subject_value is None:
            percentiles[pkey] = None
            gaps.append(f"同类收益表（{group}）缺少 {subject_code} 的{label}收益，{pkey}=null")
            continue
        if n < MIN_PEER_SAMPLE:
            percentiles[pkey] = None
            gaps.append(f"同类样本不足：{group} {label}有效样本 {n} 只 < {MIN_PEER_SAMPLE}，{pkey}=null")
            continue
        lower = sum(1 for v in valid if v < subject_value)
        equal = sum(1 for v in valid if v == subject_value)
        percentiles[pkey] = (lower + 0.5 * equal) / n * 100.0
        any_computed = True
    if not any_computed:
        return None, gaps
    as_of = to_iso_date(subject.get("date"))
    if as_of is None:
        dates = [to_iso_date(r.get("date")) for r in by_code.values()]
        valid_dates = [d for d in dates if d]
        as_of = max(valid_dates) if valid_dates else None
    return {
        "group": group,
        "asOf": as_of,
        "sampleSize": len(by_code),
        "sampleSizes": {
            "oneYear": sample_sizes["oneYear"],
            "threeYear": sample_sizes["threeYear"],
            "sinceInception": sample_sizes["sinceInception"],
        },
        "percentiles": {
            "oneYearPct": percentiles["oneYearPct"],
            "threeYearPct": percentiles["threeYearPct"],
            "sinceInceptionPct": percentiles["sinceInceptionPct"],
        },
    }, gaps


def subtract_years(d: date, years: int) -> date:
    try:
        return d.replace(year=d.year - years)
    except ValueError:  # 2 月 29 日 → 目标年 2 月 28 日
        return d.replace(year=d.year - years, day=28)


def _build_window(key: str, points: list[dict], target_iso: str | None) -> dict:
    start_pos = 0
    if target_iso is not None:
        start_pos = len(points) - 1
        for idx, p in enumerate(points):
            if p["date"] >= target_iso:
                start_pos = idx
                break
    wp = points[start_pos:]
    first, last = wp[0], wp[-1]
    span_days = (_to_date(last["date"]) - _to_date(first["date"])).days
    win: dict[str, Any] = {
        "key": key,
        "label": WINDOW_LABELS[key],
        "startDate": first["date"],
        "endDate": last["date"],
        "spanDays": span_days,
        "totalReturnPct": None,
        "annualizedReturnPct": None,
        "annualizedVolatilityPct": None,
        "maxDrawdownPct": None,
        "drawdownPeakDate": None,
        "drawdownTroughDate": None,
        "recoveryDate": None,
        "recoveryDays": None,
        "observations": len(wp),
    }
    # 跨断点（含缺失日增长率）的窗口整组不可算，不拿片段冒充完整区间。
    if any(p["segment"] != first["segment"] for p in wp):
        return win
    start_index, end_index = first["index"], last["index"]
    ratio = end_index / start_index
    total = (ratio - 1.0) * 100.0
    win["totalReturnPct"] = 0.0 if total == 0 else total
    if span_days >= 365:
        ann = (ratio ** (365.0 / span_days) - 1.0) * 100.0
        win["annualizedReturnPct"] = 0.0 if ann == 0 else ann
    returns = [wp[i]["index"] / wp[i - 1]["index"] - 1.0 for i in range(1, len(wp))]
    if len(returns) >= 2:
        mean = math.fsum(returns) / len(returns)
        variance = math.fsum((r - mean) ** 2 for r in returns) / (len(returns) - 1)
        win["annualizedVolatilityPct"] = (
            math.sqrt(max(variance, 0.0)) * math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0
        )
    running_peak = first["index"]
    running_peak_date = first["date"]
    worst_dd = 0.0
    worst_peak_value = running_peak
    worst_peak_date: str | None = None
    worst_trough_date: str | None = None
    worst_trough_idx: int | None = None
    for idx, p in enumerate(wp):
        if p["index"] > running_peak:
            running_peak = p["index"]
            running_peak_date = p["date"]
        dd = p["index"] / running_peak - 1.0
        if dd < worst_dd:  # 严格小于：同等深度保留首次谷底
            worst_dd = dd
            worst_peak_value = running_peak
            worst_peak_date = running_peak_date
            worst_trough_date = p["date"]
            worst_trough_idx = idx
    if worst_trough_idx is None:
        win["maxDrawdownPct"] = 0.0
        return win
    win["maxDrawdownPct"] = -worst_dd * 100.0
    win["drawdownPeakDate"] = worst_peak_date
    win["drawdownTroughDate"] = worst_trough_date
    for idx in range(worst_trough_idx + 1, len(wp)):
        if wp[idx]["index"] >= worst_peak_value:
            rec_date = wp[idx]["date"]
            win["recoveryDate"] = rec_date
            win["recoveryDays"] = (_to_date(rec_date) - _to_date(worst_trough_date)).days
            break
    return win


def compute_performance(rows: list[dict]) -> dict | None:
    """单位净值日增长率 → 分红再投资指数与窗口指标。无任何有效日期观测返回 None。"""
    gaps: list[dict] = []
    dated: list[dict] = []
    for r in rows or []:
        ds = to_iso_date(r.get("date"))
        if ds is None:
            gaps.append({"date": None, "reason": "净值日期缺失或无法解析，该行已跳过"})
            continue
        dated.append({"date": ds, "growthPct": finite_float(r.get("growthPct"))})
    dated.sort(key=lambda x: x["date"])
    if not dated:
        return None
    points: list[dict] = []
    seg_id = 0
    active = False
    last_index = 1.0
    for i, r in enumerate(dated):
        g = r["growthPct"]
        if i == 0:
            active = True
            last_index = 1.0
            points.append({"date": r["date"], "index": 1.0, "segment": seg_id})
            if g is None:
                gaps.append({
                    "date": r["date"],
                    "reason": "首日（基点）日增长率缺失或非数值；基点仍为 1.0，不参与链式累乘",
                })
            continue
        if g is None:
            gaps.append({
                "date": r["date"],
                "reason": "日增长率缺失或非数值，已剔除且不按 0 处理；链式序列在此断开，下一有效增长率观测日重新以 1.0 为基点",
            })
            active = False
            continue
        if not active:
            seg_id += 1
            active = True
            last_index = 1.0
            points.append({"date": r["date"], "index": 1.0, "segment": seg_id})
            continue
        next_index = last_index * (1.0 + g / 100.0)
        if not math.isfinite(next_index) or next_index <= 0:
            gaps.append({
                "date": r["date"],
                "reason": f"日增长率异常（{g}），复权指数非正；已剔除且链式序列在此断开",
            })
            active = False
            continue
        last_index = next_index
        points.append({"date": r["date"], "index": next_index, "segment": seg_id})
    first_date = _to_date(points[0]["date"])
    end_date = _to_date(points[-1]["date"])
    windows: list[dict] = []
    for key, years in (("1y", 1), ("3y", 3)):
        target = subtract_years(end_date, years)
        if first_date <= target:  # 历史不足不输出该窗口，绝不伪造 3 年
            windows.append(_build_window(key, points, target.isoformat()))
    windows.append(_build_window("sinceInception", points, None))
    gaps.sort(key=lambda g: (g["date"] is None, g["date"] or ""))
    return {
        "basis": PERF_BASIS,
        "startDate": points[0]["date"],
        "endDate": points[-1]["date"],
        "observations": len(points),
        "windows": windows,
        "dataGaps": gaps,
        "peer": None,
    }


def describe_window_gaps(performance: dict | None) -> list[str]:
    """给被日增长率缺口打断的已输出窗口生成顶层 gaps 说明。"""
    if not performance:
        return []
    notes: list[str] = []
    for w in performance.get("windows", []):
        if w.get("totalReturnPct") is None:
            notes.append(f"{w['label']}窗口跨越日增长率缺口，收益/回撤不可计算")
    return notes


def personnel_list_url(code: str) -> str:
    """东财基金人事调整公告列表页（只给可核验列表页，不伪造原文 PDF 链接）。"""
    return f"https://fundf10.eastmoney.com/jjgg_{code}_4.html"


def parse_personnel_announcements(df: Any, code: str, limit: int = 20) -> list[dict]:
    """人事公告表 → 统一列表项（最新在前，最多 limit 条）。空表是合法空列表；缺列抛 ValueError。"""
    if df is None or len(df) == 0:
        return []
    cols = {str(c): c for c in df.columns}
    required = ("公告标题", "公告日期", "报告ID")
    missing = [c for c in required if c not in cols]
    if missing:
        raise ValueError(f"人事公告表缺列 {missing}，实际列={list(cols)[:12]}")
    items: list[dict] = []
    for _, r in df.iterrows():
        title = clean_text(r.get(cols["公告标题"]))
        if not title:
            continue
        items.append(
            {
                "title": title,
                "date": to_iso_date(r.get(cols["公告日期"])) or "",
                "reportId": clean_text(r.get(cols["报告ID"])) or "",
                "category": "personnel",
                "listUrl": personnel_list_url(code),
                "sourceName": "eastmoney",
            }
        )
    items.sort(key=lambda x: x["date"], reverse=True)
    return items[:limit]


def build_dossier(
    *,
    code: str,
    identity: dict | None,
    performance: dict | None,
    disclosure: dict | None,
    gaps: list[str],
    failures: list[str],
    sources: list[str],
) -> dict:
    """合并各腿事实为最终响应：任何一条腿失败 → partial/degraded + note；全失败 → unavailable。"""
    has_any = identity is not None or performance is not None or disclosure is not None
    upstream_failed = bool(failures)
    if not has_any:
        status = "unavailable"
    elif identity is not None and performance is not None and not upstream_failed:
        status = "ok"
    else:
        status = "partial"
    degraded = status != "ok"
    if not degraded:
        note = None
    elif failures:
        note = "；".join(dict.fromkeys(failures))
    elif not has_any:
        note = "所有基金数据接口均不可用"
    else:
        missing = []
        if identity is None:
            missing.append("基本资料")
        if performance is None:
            missing.append("业绩")
        if disclosure is None:
            missing.append("披露")
        note = f"部分数据不可用：{'、'.join(missing) or '未知'}"
    as_of = None
    if performance is not None:
        as_of = performance.get("endDate")
    if not as_of and identity is not None:
        as_of = identity.get("sizeAsOf")
    all_gaps = list(dict.fromkeys([*gaps, *failures]))
    return {
        "code": code,
        "asOf": as_of,
        "status": status,
        "degraded": degraded,
        "note": note,
        "source": "akshare",
        "identity": identity,
        "performance": performance,
        "disclosure": disclosure,
        "gaps": all_gaps,
        "sources": list(dict.fromkeys(sources)),
    }


def unavailable_dossier(code: str, note: str) -> dict:
    """整条端点失败（如 provider 不可用）时的显式不可用信封。"""
    gaps = [note] if note else []
    return build_dossier(
        code=code,
        identity=None,
        performance=None,
        disclosure=None,
        gaps=gaps,
        failures=gaps,
        sources=[],
    )
