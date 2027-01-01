"""东财数据源适配器：A股 quote/kline/list + 基金/可转债列表。

接口约定见 PLAN.md。quote/kline 直连东财接口并做多 host 镜像降级 +
软失败重试（akshare 的在线接口无重试且软失败，不用于在线服务；仅在
产品列表同步时借用其封装）。东财对短时高频请求有反爬限流，同步类
接口应低频调用。
"""

import json
import logging
import re
import threading
import time
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import datetime

import requests
from pypinyin import Style, lazy_pinyin

from .base import (
    BaseProvider,
    ProviderCollecting,
    ProviderError,
    ProviderNotSupported,
    register,
    register_list,
)
from ..config import load_env
from ..fund_dossier import (
    build_dossier,
    compute_peer,
    compute_performance,
    describe_window_gaps,
    normalize_fund_code,
    parse_nav_frame,
    parse_overview_row,
    parse_personnel_announcements,
    parse_rank_frame,
    peer_group_for_type,
)
from ..utils.http import direct_proxies, direct_session
from ..utils.limiter import get_limiter
from ..utils.timeutil import TZ, beijing_now, beijing_today

logger = logging.getLogger("akshare")

# 基金档案聚合总预算：必须早于 BFF/Web 等待上限返回（Web dsGet 100s），留足余量。
FUND_DOSSIER_BUDGET_S = 80.0
# 单腿“最近一次成功值”的宽限快照最长可回退年龄（24 小时）。
FUND_DOSSIER_GRACE_MAX_AGE_S = 24 * 3600


class _DossierRun:
    """单次 get_fund_dossier 的写入闸门：总预算到期或响应返回后禁止后台任务回写缓存。"""

    def __init__(self, deadline: float, lock: threading.RLock):
        self.deadline = deadline
        self._lock = lock
        self._closed = False
        self._finished: dict[str, float] = {}

    def close(self) -> None:
        with self._lock:
            self._closed = True

    def mark_finished(self, leg: str) -> None:
        with self._lock:
            self._finished[leg] = time.monotonic()

    def finished_at(self, leg: str) -> float | None:
        with self._lock:
            return self._finished.get(leg)

    def write(self, cache, key, value) -> bool:
        with self._lock:
            if self._closed or time.monotonic() >= self.deadline:
                return False
            cache[key] = (time.time(), value)
            return True

# 东财行情 CDN 节点：按序降级尝试
EM_HOSTS = [
    "https://push2.eastmoney.com",
    "https://82.push2.eastmoney.com",
    "https://push2delay.eastmoney.com",
]

# 东财历史 K 线 CDN 节点（akshare 硬编码单一 push2his，镜像来自其源码其他函数）
EM_HIST_HOSTS = [
    "https://push2his.eastmoney.com",
    "https://33.push2his.eastmoney.com",
    "https://63.push2his.eastmoney.com",
]

# 全部 A 股（沪深京）市场过滤，与东财行情首页一致
EM_ALL_A_SHARES = "m:0 t:6,m:0 t:80,m:1 t:2,m:1 t:23,m:0 t:81 s:2048"

# 单股实时行情字段映射（东财 f 字段 → 统一 schema）
EM_QUOTE_FIELDS = {
    "code": "f57",
    "name": "f58",
    "price": "f43",
    "change": "f169",
    "changePct": "f170",
    "open": "f46",
    "high": "f44",
    "low": "f45",
    "prevClose": "f60",
    "volume": "f47",
    "amount": "f48",
    "ts": "f86",  # unix 秒
    # P2 扩展（详情页身份区/指标卡；场外基金与转债部分字段为 "-"）
    "marketCap": "f116",  # 总市值（元）
    "floatCap": "f117",  # 流通市值（元）
    "peDyn": "f162",  # 市盈率（动）
    "peTtm": "f164",  # 市盈率（TTM）
    "pb": "f167",  # 市净率
    "turnover": "f168",  # 换手率（%）
}

REQUEST_TIMEOUT = 15

# R15/M8：东财为 IP 级滚动窗口限流，全部域名共享一个额度——按"源族"限速。
# CR9-18：桶参数不在这里调，唯一来源是 `utils/limiter.py` 的 `PROFILES["eastmoney"]`
# （此处曾是"首调用获胜"的第二个参数通道，改动会静默失效）。
EM_LIMITER = get_limiter("eastmoney")
# #27：桶外那条路（`_ak_request`）的观测族。**与 EM_LIMITER 必须是不同实例**——共用就等于
# 把"不占东财桶"这件事悄悄改掉（第一步刻意零行为变化）。
AK_OBS_LIMITER = get_limiter("akshare-obs")

# CR9-97（#66 甲）：这一族上闸之后，取额度的等待上限**不用 `acquire()` 的默认 20s**。
# 理由＝不能让详情页挂着等满 `acquire()` 的默认 20s，而 web 侧 BFF 的耐心有上限（旧那句「预算 15s＝CR9-88 §B」
# 已被 10-12 #63 换成 `QUOTE_TIMEOUT_MS`＝30s ⇒「20s vs 15s 倒挂」那半句不再成立，这一枚 5s 现由后面两条撑着）。按 PROFILES 的
# `min_interval=1.0` 算，正常最坏等待 ≈1s，5s 已经留了 5 倍余量；真撞到 5s 就说明这一族
# 正在被谁打成 runaway，那时候**拒**比让详情页挂着更符合 R10。
AK_ACQUIRE_TIMEOUT_S = 5.0


def _em_request(fn):
    """东财按需请求统一入口：限速排队 + 成功/失败回报（连续失败触发熔断）。"""
    if not EM_LIMITER.acquire():
        # CR9-26①（2026-09-26）：原文案尾巴是 "; fallback to backup source"，但**本函数不
        # 知道调用方是谁**——列表类（hk/crypto）按设计没有备源，这句话在那些路径上必然说谎
        # （09-26 14:38 那轮同步的 hk error 就是实证）。降级与否由 chain_call 在备源**真的
        # 成功**时如实标注（chain.py:31-35），这里只陈述自己确定的事实。
        raise ProviderError("eastmoney cooling down (rate-limited)")
    try:
        result = fn()
        EM_LIMITER.on_success()
        return result
    except Exception:
        EM_LIMITER.on_failure()
        raise


def _em_ak_request(fn, seconds: float = 30.0, name: str = "akshare"):
    """东财系 akshare 调用：源族限速 + **看门狗超时**。

    akshare 内部 requests 无 timeout，上游挂死会永久占住线程池 worker
    （代码审查修复）。此处统一叠加超时：超时/异常都按失败回报限速器。
    """
    from ..utils.timeout import run_with_timeout

    def _guarded():
        value, err = run_with_timeout(fn, seconds, name)
        if err is not None:
            raise ProviderError(str(err)) from err
        return value

    return _em_request(_guarded)


def _em_announcement_request(fn, seconds: float, name: str):
    """公告表空结果按成功计数：akshare 对无记录的公告表建 8 列会先抛 pandas 异常。

    028004／028251 实测 `Expected axis has 0 elements`；这是上游正常返回空列表，
    在 `_em_request` 计数前转为 None，其他异常仍按真实失败计数。
    """
    def _allow_empty_axis():
        try:
            return fn()
        except Exception as e:  # noqa: BLE001
            msg = str(e)
            if "Length mismatch" in msg and "Expected axis has 0 elements" in msg:
                return None
            raise

    return _em_ak_request(_allow_empty_axis, seconds, name)


def _ak_request(fn, seconds: float = 30.0, name: str = "akshare"):
    """非东财域名族的 akshare 调用：看门狗超时 ＋ **本族自己的闸**（CR9-97／#66 甲）。

    沿革（两段都要读，否则会把这一枚当成"新加的限流"）：
    - #27 第一步（10-03）刻意**只 `observe()` 不拦截**——当时"该不该上闸、闸开多大"没有任何
      可读计数面，先攒数；`PROFILES["akshare-obs"]` 的参数因此写了也不生效。
    - 第二步的前置在 10-13 兑现（落盘 7 日窗：`seenTotal` 42／其中打东财域名 22 次），
      数值据此定（`min_interval=1.0`／`burst=4`／`rate_per_min=30`，**不设熔断**）⇒ 这一版
      把调用点换成 `observe()` ＋ `acquire()`。

    两个刻意保留的形状：
    1. **仍然不占东财桶**（红线不变：两枚实例不同族）。上闸不是为了省东财额度，而是因为这条路
       里有 22 次/周实际打的是东财域名，而此前那部分压力完全不记账——撞桶被拒的是别人。
    2. **`observe()` 不撤**。`acquire()` 只加 granted/denied，不加 `seen[name]`；东财族就是因为
       只 acquire 不 observe，`seen` 恒空 ⇒ 47 发那种读数只能归因到"量级"、说不出"谁打的"。
       逐函数维度是下一次调参的唯一依据，不许在上闸这一步丢掉。
    """
    from ..utils.timeout import run_with_timeout

    AK_OBS_LIMITER.observe(name)
    if not AK_OBS_LIMITER.acquire(timeout=AK_ACQUIRE_TIMEOUT_S):
        raise ProviderError(f"{name} rate-limited (akshare family gate)")
    try:
        value, err = run_with_timeout(fn, seconds, name)
    except Exception:
        AK_OBS_LIMITER.on_failure()
        raise
    if err is not None:
        AK_OBS_LIMITER.on_failure()
        raise ProviderError(f"{name} failed: {err}") from err
    AK_OBS_LIMITER.on_success()
    return value


# B4：_num 下沉到 app/utils/num.py（与 tencent_provider 共用）
from ..utils.num import to_float as _num  # noqa: E402
# CR6-P2-1：进程内缓存需容量上限（与 web lib/lru.ts 语义对齐），防长期运行内存无界增长。
from ..utils.lru import Lru, env_capacity  # noqa: E402


def _secid(code: str) -> str:
    """东财 secid：沪市前缀 1，深市/北交所前缀 0。

    覆盖：6xxxxx 沪股、5xxxxx 沪市基金、4/8xxxxx 与 920xxx 北交所、
    0/3xxxxx 深股、15/16/18 深市基金、12xxxx 深市可转债、
    11xxxx 沪市可转债/可交换债（P2 修复：此前误用深市前缀导致无报价）。
    """
    if code.startswith(("920", "921")):  # 北交所新代码段
        return f"0.{code}"
    if code.startswith(("6", "5", "9")):  # 沪市：股票/基金/债/B股
        return f"1.{code}"
    if code.startswith("11"):  # 沪市可转债/可交换债（110~113、118 等）
        return f"1.{code}"
    return f"0.{code}"  # 深市：0/3 股票、12 转债、15/16/18 基金


def _is_exchange_traded_fund(code: str) -> bool:
    """场内基金（ETF/LOF）判断：有实时行情；其余为场外基金（仅每日净值）。"""
    return code.startswith(("15", "16", "18", "50", "51", "52", "53", "56", "58"))


def _exchange(code: str) -> str:
    if code.startswith("6"):
        return "SH"
    if code.startswith(("0", "3")):
        return "SZ"
    if code.startswith(("4", "8", "9")):
        return "BJ"
    return ""


def _sina_symbol_exchange(symbol: str) -> str:
    """新浪 symbol（如 sh113050 / sz123285）→ 交易所代码（CR-17）。"""
    s = symbol.lower()
    if s.startswith("sh"):
        return "SH"
    if s.startswith("sz"):
        return "SZ"
    if s.startswith("bj"):
        return "BJ"
    return ""


# ---------- 美股主数据列表（CR9-59／#32 甲→乙：2026-10-04 拍板"甲＋先不开美股 tab"，2026-11-12 拍板乙全量） ----------
#
# 上游＝新浪 `US_CategoryService.getList`（`ak.stock_us_spot` 内部用的同一个接口，10-04 实测
# 抓到的是同一条 URL）。刻意**不借 akshare 那个函数**：它按 `num=20` 把全量名单翻完
# ＝一次调用打满盘子（11-12 实测 18,377 只、串行 11–20 分钟，比 A 股那条 56 页的备源贵 16 倍）。
# 翻页在这里自己做 ⇒ 请求数＝页数，可被 `US_LIST_PAGES` 限住。
# 乙（11-12）＝默认给到硬上限 950、靠"末不满页即早停"按上游实盘买：代码默认即乙，
# `.env` 丢了也不会静默缩回甲（治 CR10-19 那形）。首跑实测上游已从 10-04 的 18,241 长到
# 18,377 ⇒ 钉死 913 会差 6 页冒充全量，故默认不钉页数、只钉上限。
US_LIST_URL = (
    "http://stock.finance.sina.com.cn/usstock/api/jsonp.php/"
    "IO.XSRV2.CallbackList[uslist]/US_CategoryService.getList"
)
US_LIST_PAGE_SIZE = 20  # 服务端把 `num` 硬截到 20（实测 num=100/500 都只回 20 行）⇒ 页数＝请求数
US_LIST_DEFAULT_PAGES = 950  # 乙全量（11-12 拍板）＝给到硬上限、由早停按上游实盘定实买页数（11-12 实测 18,377 只⇒919 页）；甲的 15 页（≈300 只）是 10-04→11-12 的历史形态
US_LIST_PAGE_CEILING = 950  # 硬上限：防"合法但手滑多打两个 0"的 env 值变成几千次上游请求；950×20=19,000 只＝对 11-12 盘子 18,377 留约半年增长余量
US_LIST_PAGE_INTERVAL_S = 0.5  # 翻页之间的节流（新浪侧无声明，按对上游礼貌的常规间隔）
US_LIST_REQUEST_TIMEOUT_S = 20.0  # 单页超时（实测 0.19–6.31s，最慢那一档留 3 倍余量）
US_LIST_SHORT_PAGE_RETRIES = 2  # CR10-40：每页每轮最多 3 次总尝试；未解决页再集中修复
US_LIST_REPAIR_ROUNDS = 2  # CR10-40：首轮之外最多 2 轮集中修复；所有轮次共享整条看门狗
US_LIST_WHOLE_TIMEOUT_S = 1500.0  # 整条看门狗（乙）：名义 950 页上限 × ≈1s ≈ 950s（11-12 实测 913 页 808s≈0.885s/页），1500s ≈ 1.58 倍余量；必须＞名义——超时＝整腿失败（timeout.py 返回 (None, TimeoutError)，没有部分交付）；名义 1s/页也装得下整个硬上限 950 页，见 test_cr9_59_us_list


def _us_list_pages() -> int:
    """取几页＝发几次请求（env `US_LIST_PAGES`）。两头的错都要防：非法值回落默认，
    合法但过大的值再夹一道硬上限（这条路上每一次翻页都是真金白银的上游请求）。"""
    load_env()
    return min(
        env_capacity("US_LIST_PAGES", US_LIST_DEFAULT_PAGES),
        US_LIST_PAGE_CEILING,
    )


def _us_page_count(declared: int) -> int:
    """完整采集的页义务；配置页数只允许降低请求额度，不能再发布截断名单。"""
    if declared <= 0:
        raise ProviderError(f"us list invalid declared total: {declared}")
    return (declared + US_LIST_PAGE_SIZE - 1) // US_LIST_PAGE_SIZE


def _us_expected_rows(page: int, declared: int) -> int:
    pages = _us_page_count(declared)
    if page < 1 or page > pages:
        raise ValueError(f"page outside declared snapshot: {page}")
    return min(US_LIST_PAGE_SIZE, declared - (page - 1) * US_LIST_PAGE_SIZE)


def _us_coverage_subset(received: int, exhausted: bool, declared: str, failures: list[str]) -> bool:
    """历史覆盖读数保留给旧调用方；CR10-40 主路径只允许完整快照交付。"""
    covered_all = exhausted or (
        declared.isdigit() and received >= int(declared)
    )
    return (not covered_all) or bool(failures)


def request_us_page(page: int, session, deadline: float | None = None) -> tuple[str, list[dict]]:
    """单次请求新浪美股名单的一页。

    CR10-49：把原来藏在 `_list_us_stocks` 里的 HTTP 细节拆出来，持久化任务和同步
    兼容入口共用同一份页形状与超时。`deadline` 是**单轮突发**期限，不是整任务期限；
    到期只拒绝这一发，已完成页仍由检查点保留。
    """
    if deadline is not None and time.monotonic() > deadline:
        raise ProviderError("us list burst deadline reached; page not requested")
    if page > 1:
        time.sleep(US_LIST_PAGE_INTERVAL_S)
    if deadline is not None and time.monotonic() > deadline:
        raise ProviderError("us list burst deadline reached before page request")
    res = session.get(
        US_LIST_URL,
        params={
            "page": str(page), "num": str(US_LIST_PAGE_SIZE),
            "sort": "", "asc": "0", "market": "", "id": "",
        },
        timeout=US_LIST_REQUEST_TIMEOUT_S,
    )
    res.raise_for_status()
    payload = _jsonp_payload(res.text)
    page_declared = str(payload.get("count") or "")
    data = payload.get("data") or []
    if not page_declared.isdigit() or not isinstance(data, list):
        raise ValueError("missing numeric count or list data")
    return page_declared, data


class UsSnapshotChanged(ProviderError):
    """声明漂移不是单页故障；不得把不同时点拼进同一候选。"""


def validate_us_snapshot(
    pages_data: dict[int, list[dict]],
    declared: int,
    required_pages: int,
    probe_declared: str,
    probe_rows: list[dict] | None,
    probe_page: int,
) -> list[dict]:
    """CR10-49：完整候选的纯验证（页义务、行数、原始代码唯一性、穷尽页）。

    调用方负责先把每页文件按 manifest 校验并装入 `pages_data`；本函数不再发请求。
    """
    if len(pages_data) != required_pages:
        missing = [page for page in range(1, required_pages + 1) if page not in pages_data]
        raise ProviderError(
            f"us list incomplete snapshot: {len(pages_data)}/{required_pages} pages resolved"
            + (f"（missing p{missing[:5]}）" if missing else "")
        )
    raw_rows: list[dict] = []
    for page in range(1, required_pages + 1):
        rows = pages_data.get(page)
        if not isinstance(rows, list):
            raise ProviderError(f"us list page {page} missing from candidate")
        expected = _us_expected_rows(page, declared)
        if len(rows) != expected:
            raise ProviderError(
                f"us list page {page} violates page obligation: expected {expected} rows, got {len(rows)}"
            )
        raw_rows.extend(rows)
    symbols = [str(row.get("symbol") or "").strip() for row in raw_rows if isinstance(row, dict)]
    if len(raw_rows) != declared or len(symbols) != declared or any(not code for code in symbols):
        raise ProviderError("us list raw row/symbol count differs from declaration")
    if len(set(symbols)) != declared:
        raise ProviderError(
            f"us list duplicate symbols across snapshot: unique {len(set(symbols))} < declared {declared}"
        )
    if str(probe_declared) != str(declared):
        raise UsSnapshotChanged(
            f"us list declaration changed at exhaustion probe: {declared} -> {probe_declared}"
        )
    if probe_rows:
        raise ProviderError(
            f"us list exhaustion probe p{probe_page} returned {len(probe_rows)} rows"
        )
    return raw_rows


def map_us_snapshot(
    raw_rows: list[dict], declared: int, required_pages: int, probe_page: int
) -> tuple[list[dict], dict]:
    """CR10-49：完整原始行 ⇒ 产品 schema；行业筛选只在完整采集后发生。"""
    rows: list[dict] = []
    seen: set[str] = set()
    dropped = 0
    for row in raw_rows:
        product = _us_product(row)
        if product is None:
            raise ProviderError("us list complete rows contain an unmappable product")
        if product["code"] in seen:
            raise ProviderError(f"us list duplicate product code after mapping: {product['code']}")
        seen.add(product["code"])
        if not product["tags"]:
            dropped += 1
            continue
        rows.append(product)
    if not rows:
        raise ProviderError("us list complete snapshot mapped to empty product list")

    markets: dict[str, int] = {}
    for row in rows:
        key = row["exchange"] or "?"
        markets[key] = markets.get(key, 0) + 1
    spread = "/".join(f"{key}×{value}" for key, value in sorted(markets.items()))
    policy_subset = dropped > 0
    note = (
        f"美股上游完整快照已验证（声明 {declared} 只、{required_pages} 页、"
        f"原始代码去重 {declared} 只、穷尽页 p{probe_page} 为空）；"
        f"按「没有行业标签即剔除」（#32 的 (2)）剔掉 {dropped} 行"
        + f" ⇒ 本次留 {len(rows)} 只、交易所分布 {spread}。"
        "⚠️ 行业筛法不等于「只留普通股」：带行业 ETF 可留下，无行业普通股会被剔除。"
    )
    return rows, {
        "source": "sina-us-category-list",
        "degraded": policy_subset,
        "acquisitionComplete": True,
        "productPolicySubset": policy_subset,
        "intentionalSubset": policy_subset,
        "declaredCount": declared,
        "acquiredCount": declared,
        "note": note,
    }


def _jsonp_payload(text: str) -> dict:
    """新浪 jsonp ⇒ 内层 JSON。载荷实测形态（10-04 逐字）＝
    `/*<script>location.href='//sina.com';</script>*/` 换行后跟
    `IO.XSRV2.CallbackList[uslist]({"count":"18241","data":[{...}]});`
    纯函数，便于离线断言；解析不动就抛，不静默给空表（空表会被上游当"没有名单"）。"""
    m = re.search(r"\((.*)\)\s*;?\s*\Z", text.strip(), re.S)
    body = m.group(1) if m else text.strip()
    obj = json.loads(body)
    if not isinstance(obj, dict):
        raise ValueError(f"unexpected jsonp payload type: {type(obj).__name__}")
    return obj


def _us_product(row: dict) -> dict | None:
    """一行新浪美股记录 ⇒ 主数据 schema；**结构不可用**时返回 None。

    这里只管结构（缺 `symbol` ⇒ 建不出 (type,code) 主键；名称字段存在但为空/false 时
    以代码作可展示的稳定回退名），**不看品种、也不看行业**：行业那道闸在
    `_list_us_stocks` 的循环里（主人的口径是
    "名单层面筛"，见 #32 的 (2)＝10-04 03:1x 定案），映射函数保持纯净，才能分别报出
    "结构丢弃"与"按口径剔除"是两个数。中文名优先（与 A股/港股同一套展示与拼音检索），
    `category`（行业，实测有 null 与空串）进 tags 与板块检索，`market` 原样进 `exchange`
    （`lib/profile.ts:91` 与 `tencent_provider.CURRENCY_BY_TYPE` 早已按 `us`/`NASDAQ` 写死）。
    """
    code = str(row.get("symbol") or "").strip()
    # false 是新浪真实的空值形态；true 不是空值，缺字段/其他非字符串结构也拒绝。
    names = (row.get("name"), row.get("cname"))
    if not code or any(not isinstance(value, str) and value is not False for value in names):
        return None
    cn = str(row.get("cname") or "").strip()
    en = str(row.get("name") or "").strip()
    name = cn or en or code
    full, initials = _pinyin_pair(name)
    category = str(row.get("category") or "").strip()
    return {
        "type": "us",
        "code": code,
        "name": name,
        "pinyin": full,
        "pinyinInitials": initials,
        "exchange": str(row.get("market") or "").strip(),
        "tags": [category] if category else [],
    }


# 交易状态前缀（#25 乙口径②，10-03 主人拍板）：XD/DR/XR＝当日除权除息，
# N＝上市首日，C＝上市后前几日无涨跌幅限制。**它们是"今天发生了什么交易"的快照，
# 不是名字的一部分**——明天就消失，而 `Product.name` 是整表覆盖写入的，于是同一个
# 代码的库内权威名会随"这一批由哪家上游供数"来回抖（东财 f14 在除息日同样带 XD，
# 新浪 hs_a 带得更频繁），搜索命中、拼音索引与 CR8-8 的"库内权威名"判据都跟着抖。
# 刻意**不剥** `ST`/`*ST`：CR8-8 的既有口径是"只滤退市，ST/*ST 与北交所保留"
# （主人 09-30 的字，`web/lib/hotspots.ts:159`）。
_STATUS_PREFIXES = ("XD", "DR", "XR", "N", "C")


def _is_cjk(ch: str) -> bool:
    return "\u4e00" <= ch <= "\u9fff"


def strip_status_prefix(name: str) -> str:
    """剥掉交易状态前缀，返回可用于入库的名字；已是干净名时原样返回（幂等）。

    要求前缀后紧跟一个汉字才剥——避免把真名里以拉丁字母开头的部分啃掉
    （`TCL科技`／`CICC` 这类），也避免 `"XD"` 这种整条就是前缀的畸形行被清成空名。
    """
    s = name.strip()
    for prefix in _STATUS_PREFIXES:
        if s.startswith(prefix) and len(s) > len(prefix) and _is_cjk(s[len(prefix)]):
            return s[len(prefix) :].strip()
    return s


def _pinyin_pair(name: str) -> tuple[str, str]:
    """返回（全拼, 首字母缩写），用于搜索匹配。"""
    return (
        "".join(lazy_pinyin(name)),
        "".join(lazy_pinyin(name, style=Style.FIRST_LETTER)),
    )


def _em_get(path: str, params: dict) -> dict:
    """对东财行情接口做多 host 两轮降级请求，返回 JSON。

    实测东财 CDN 节点对连接存在间歇性丢弃（单次成功率非 100%），
    因此 host 降级 + 轮次重试双保险。

    注意（CR4 / 2026-09-15 review 重构）：多 host 循环必须包在**单个**
    `_em_request` 闭包内，以"逻辑请求"为单位只 acquire/回报一次——
    此前每次 host 尝试独立计次，`failure_threshold=2` 下前两个 host 抖动
    即触发全源族熔断 180s+（第 3 个 host 几乎永远轮不到）。同时
    **状态码校验与 JSON 解析必须在闭包内完成**，5xx/非 JSON 不得清零
    熔断计数（C6）。
    """

    def _multi_host_fetch() -> dict:
        last_err = None
        for _round in range(2):
            for host in EM_HOSTS:
                try:
                    r = requests.get(
                        f"{host}{path}",
                        params=params,
                        timeout=REQUEST_TIMEOUT,
                        headers={"User-Agent": "Mozilla/5.0"},
                        # W1：东财是国内源，必须直连。环境里有海外代理时，不传这一句
                        # 就会变成 ProxyError（11-27 探针实测：直连 200／套代理即失败）。
                        proxies=direct_proxies(),
                    )
                    r.raise_for_status()  # 校验放在限速器成功回报之前（C6）
                    return r.json()
                except Exception as e:  # noqa: BLE001 网络/接口抖动，换 host 重试
                    last_err = e
        raise ProviderError(f"eastmoney request failed on all hosts: {last_err}")

    return _em_request(_multi_host_fetch)


class AkshareProvider(BaseProvider):
    source = "akshare"

    def __init__(self):
        self._fund_nav = None
        self._fund_nav_ts = 0.0
        # CR-19：净值表单失败负缓存时间戳（0 = 无失败）
        self._fund_nav_fail_ts = 0.0
        # CR6-P2-1：原为无界 dict（热点 pipeline 会命中大量不同 code → 持续累积）。
        # 上限可经 env 覆盖：AK_NEWS_CACHE_MAX / AK_FUND_REPORT_CACHE_MAX。
        self._news_cache: Lru[str, tuple[float, list[dict]]] = Lru(
            env_capacity("AK_NEWS_CACHE_MAX", 512)
        )
        self._fund_report_cache: Lru[str, tuple[float, dict]] = Lru(
            env_capacity("AK_FUND_REPORT_CACHE_MAX", 256)
        )
        # CR10-56：只缓存"两年都明确答空"的结论（ETF 联接／货币等不持有股票的基金），
        # 不缓存取数失败——失败必须每次如实重试，不能把一次故障钉成 30 分钟空态。
        self._fund_holdings_empty_cache: Lru[str, tuple[float, dict]] = Lru(
            env_capacity("AK_FUND_HOLDINGS_CACHE_MAX", 256)
        )
        # 基金档案（GET /fund/dossier）：基本资料/同类收益表/成立来净值历史三腿各自限容缓存。
        # 失败不写缓存；同类收益表按组共享（整表一次请求，1 小时）。
        self._fund_overview_cache: Lru[str, tuple[float, dict]] = Lru(
            env_capacity("AK_FUND_OVERVIEW_CACHE_MAX", 256)
        )
        self._fund_rank_cache: Lru[str, tuple[float, list[dict]]] = Lru(
            env_capacity("AK_FUND_RANK_CACHE_MAX", 8)
        )
        self._fund_nav_history_cache: Lru[str, tuple[float, list[dict]]] = Lru(
            env_capacity("AK_FUND_NAV_HISTORY_CACHE_MAX", 128)
        )
        # 宽限快照复用既有缓存的真实成功时间戳；holdings 成功结果与人事公告新增限容缓存。
        # 只服务失败/超时后的有限回退，失败不写、命中旧值不续命。
        self._fund_holdings_success_cache: Lru[str, tuple[float, dict]] = Lru(
            env_capacity("AK_FUND_HOLDINGS_SUCCESS_CACHE_MAX", 256)
        )
        self._fund_announcements_cache: Lru[str, tuple[float, list[dict]]] = Lru(
            env_capacity("AK_FUND_ANNOUNCEMENTS_CACHE_MAX", 256)
        )
        self._fund_cache_lock = threading.RLock()
        self._fund_dossier_local = threading.local()
        self._yield_curve = None
        self._yield_curve_ts = 0.0
        # #75（10-16）：转债→正股整张映射，单键缓存（一张表，不按代码分键 ⇒ 容量不是问题）
        self._bond_map: dict[str, dict] | None = None
        self._bond_map_ts = 0.0

    # ---------- 实时行情 ----------

    def get_quote(self, type_: str, code: str) -> dict:
        # 基金/债券复用批量通道（场内走实时行情，场外走每日净值）
        if type_ in ("fund", "bond"):
            quote = self.get_quotes(type_, [code]).get(code)
            if not quote:
                raise ProviderError(f"code not found: {code}")
            return quote

        data = _em_get(
            "/api/qt/stock/get",
            {
                "fltt": 2,
                "invt": 2,
                "fields": ",".join(EM_QUOTE_FIELDS.values()),
                "secid": _secid(code),
            },
        ).get("data")
        if not data:
            raise ProviderError(f"code not found: {code}")
        ts = _num(data.get("f86"))
        return {
            "type": type_,
            "code": str(data.get("f57", code)),
            "name": str(data.get("f58", "")),
            "price": _num(data.get("f43")),
            "change": _num(data.get("f169")),
            "changePct": _num(data.get("f170")),
            "open": _num(data.get("f46")),
            "high": _num(data.get("f44")),
            "low": _num(data.get("f45")),
            "prevClose": _num(data.get("f60")),
            "volume": _num(data.get("f47")),
            "amount": _num(data.get("f48")),
            # P2 扩展字段（仅场内品种有效，其余为 None）
            "marketCap": _num(data.get("f116")),
            "floatCap": _num(data.get("f117")),
            "peDyn": _num(data.get("f162")),
            "peTtm": _num(data.get("f164")),
            "pb": _num(data.get("f167")),
            "turnover": _num(data.get("f168")),
            "timestamp": (
                datetime.fromtimestamp(int(ts)).isoformat(timespec="seconds")
                if ts
                else None
            ),
            "source": self.source,
        }

    def touches_eastmoney(self, type_: str, codes: list[str]) -> bool:
        """丙／CR9-67：这一批里有没有要走东财 `ulist.np` 的（`get_quotes` 的同一把尺）。

        与下面 `get_quotes` 的分派住在**同一个类**＝刻意不让 web 再自己维护一张
        "按类型名猜哪些打东财"的表（那是第二套真值，前缀规则一改就各说各话）。
        场外净值那条走 `_fund_nav_table`（30 分钟全市场缓存、按 CR9-54 挂在**只观测不限流**
        的 `akshare-obs` 上）⇒ 一批全是场外时答案是 `False`，web 不该为它睡 5 秒。
        """
        if not codes:
            return False
        if type_ == "fund":
            return any(_is_exchange_traded_fund(c) for c in codes)
        return True  # 本 provider 的 get_quotes：除 fund 之外一律 `_em_ulist`

    def get_quotes(self, type_: str, codes: list[str]) -> dict[str, dict]:
        if not codes:
            return {}
        if type_ == "fund":
            # 场内（ETF/LOF）有实时行情；场外仅有每日净值
            exchange = [c for c in codes if _is_exchange_traded_fund(c)]
            otc = [c for c in codes if not _is_exchange_traded_fund(c)]
            out: dict[str, dict] = {}
            if exchange:
                out.update(self._em_ulist("fund", exchange))
            if otc:
                out.update(self._fund_nav_quotes(otc))
            return out
        return self._em_ulist(type_, codes)

    def _em_ulist(self, type_: str, codes: list[str]) -> dict[str, dict]:
        """东财 ulist.np：一次请求批量实时行情（股票/场内基金/可转债通用）。"""
        payload = _em_get(
            "/api/qt/ulist.np/get",
            {
                "fltt": 2,
                "invt": 2,
                "fields": "f12,f14,f2,f3,f4,f15,f16,f17,f18",
                "secids": ",".join(_secid(c) for c in codes),
            },
        )
        diff = ((payload.get("data") or {}).get("diff")) or []
        out: dict[str, dict] = {}
        for item in diff:
            code = str(item.get("f12", ""))
            if not code:
                continue
            out[code] = {
                "type": type_,
                "code": code,
                "name": str(item.get("f14", "")),
                "price": _num(item.get("f2")),
                "changePct": _num(item.get("f3")),
                "change": _num(item.get("f4")),
                "high": _num(item.get("f15")),
                "low": _num(item.get("f16")),
                "open": _num(item.get("f17")),
                "prevClose": _num(item.get("f18")),
                "source": self.source,
            }
        return out

    # ---------- 场外基金净值（单请求全市场 + 内存缓存） ----------

    FUND_NAV_TTL = 1800  # 30 分钟；净值每日更新一次，无需高频拉取
    # CR-19（本轮 code review）：失败负缓存——场外基金净值表单是全市场单请求，
    # 失败（限流/接口变动）时此前无冷却，导致限流期每个场外基金请求都整表重拉
    # （60s 看门狗），反复捶打天天基金。对齐 crypto_provider 的失败冷却模式。
    FUND_NAV_FAIL_COOLDOWN = 300  # 5 分钟

    def _fund_nav_table(self):
        now = time.time()
        if self._fund_nav is not None and now - self._fund_nav_ts < self.FUND_NAV_TTL:
            return self._fund_nav
        # 失败冷却期内直接降级（不重复整表重拉）
        if now - self._fund_nav_fail_ts < self.FUND_NAV_FAIL_COOLDOWN:
            raise ProviderError(
                f"fund nav table cooling down after recent failure; retry in ~"
                f"{int(self.FUND_NAV_FAIL_COOLDOWN - (now - self._fund_nav_fail_ts))}s"
            )
        import akshare as ak

        try:
            df = _ak_request(ak.fund_open_fund_daily_em, 60.0, "ak.fund_open_fund_daily_em")
            # C2（CR7-8，2026-09-25）：空表视同失败——此前"不抛异常就写缓存"，
            # 上游返回空 df 会把"成功但空"缓存 30min，让**所有**场外基金静默失去净值
            # （与 C11 kline 空响应口径一致：空 = 上游契约破坏，必须显式降级）。
            if df is None or len(df) == 0:
                self._fund_nav_fail_ts = time.time()
                raise ProviderError("fund nav table empty (upstream contract broken)")
            self._fund_nav = df
            self._fund_nav_ts = now
            self._fund_nav_fail_ts = 0.0
        except ProviderError:
            # C2：空表路径已在上面记了 fail_ts，这里原样上抛（不重复记账）
            raise
        except Exception as e:  # noqa: BLE001 接口变动/网络
            # CR-19：失败路径必须与成功路径对称记账（否则守卫恒假 = 死代码）
            self._fund_nav_fail_ts = time.time()
            raise ProviderError(f"fund nav table failed: {e}") from e
        return self._fund_nav

    def _fund_nav_quotes(self, codes: list[str]) -> dict[str, dict]:
        df = self._fund_nav_table()
        # C2：空表已在 _fund_nav_table 内抛 ProviderError，此处 df 必非空——
        # 但列缺失（上游改列名）同样是契约破坏，必须显式降级而非 return {}
        # （此前静默返回 {} 会让全部场外基金无 note 地失去净值）。
        nav_col = next(
            (c for c in df.columns if str(c).endswith("-单位净值")), None
        )
        if nav_col is None or "日增长率" not in df.columns:
            raise ProviderError(
                f"fund nav table columns missing (upstream renamed?): "
                f"has 单位净值-suffix={nav_col is not None}, has 日增长率={'日增长率' in df.columns}"
            )

        want = set(codes)
        out: dict[str, dict] = {}
        for _, r in df.iterrows():
            code = str(r.get("基金代码", "")).strip()
            if code not in want:
                continue
            out[code] = {
                "type": "fund",
                "code": code,
                "name": str(r.get("基金简称", "")),
                "price": _num(r.get(nav_col)),  # 单位净值
                "changePct": _num(r.get("日增长率")),
                "source": f"{self.source}-fund-nav",
            }
        return out

    # ---------- 历史 K 线 ----------

    def get_kline(
        self,
        type_: str,
        code: str,
        start: str | None = None,
        end: str | None = None,
        interval: str = "1d",
    ) -> dict:
        """按类型路由的日 K / 分时。

        - 场外基金：无交易所 K 线，返回单位净值历史（valueOnly，P2）
        - interval=1m：东财 1 分钟分时（仅当日，实时数据不落库，供 1D 档位）
        - 其余（股票/场内基金/可转债）：东财日 K 直连（多 host 降级）

        日 K 不走 akshare：其 stock_zh_a_hist 硬编码单一 host、无重试、且在
        data 为空时返回空 DataFrame（软失败）——限流时表现为 200 + 0 根。
        """
        if type_ == "fund" and not _is_exchange_traded_fund(code):
            if interval != "1d":
                raise ProviderNotSupported("场外基金无分钟级数据")
            return self._fund_nav_kline(code, start, end)

        if interval == "1m":
            # CR9-16（§B 北京时间口径）：此处原为本地 date.today()，主机时区非 +08 时
            # 会在跨日窗口取到错误日期（分钟线只有"当日"这一种取法，取错即整段空）。
            today = beijing_today().replace("-", "")
            klt, beg, end_p = "1", today, today
        else:
            klt, beg, end_p = "101", start or "20200101", end or "20991231"

        params = {
            "fields1": "f1,f2,f3,f4,f5,f6",
            "fields2": "f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61",
            "ut": "7eea3edcaed734bea9cbfc24409ed989",
            "klt": klt,
            "fqt": "1",  # 前复权
            "secid": _secid(code),
            "beg": beg,
            "end": end_p,
        }
        klines = None

        # CR4：多 host 循环包在单个 `_em_request` 闭包内（单逻辑请求只计次一次），
        # 空数组视为"成功但无数据"（交给调用方/上位缓存判断），非 5xx。
        def _fetch_kline_all() -> list:
            last_err = None
            for _round in range(2):
                for host in EM_HIST_HOSTS:
                    try:
                        r = requests.get(
                            f"{host}/api/qt/stock/kline/get",
                            params=params,
                            timeout=REQUEST_TIMEOUT,
                            headers={"User-Agent": "Mozilla/5.0"},
                            # W1：东财历史 K 线同样是国内源，强制直连
                            proxies=direct_proxies(),
                        )
                        # 状态校验与解析必须在限速器闭包内（否则失败被记为成功，C6）
                        r.raise_for_status()
                        data = (r.json() or {}).get("data") or {}
                        kl = data.get("klines") or []
                        if kl:
                            return kl
                        last_err = f"{host} returned empty klines"
                    except Exception as e:  # noqa: BLE001 网络/接口抖动，换 host 重试
                        last_err = e
                time.sleep(1)
            raise ProviderError(f"eastmoney kline failed on all hosts: {last_err}")

        klines = _em_request(_fetch_kline_all)
        if not klines:
            raise ProviderError(f"eastmoney kline empty on all hosts: {code}")

        # kline 字符串格式：日期,开盘,收盘,最高,最低,成交量,成交额,振幅,涨跌幅,涨跌额,换手率
        candles = []
        for item in klines:
            f = item.split(",")
            # CR4（2026-09-15 review）：上游截断/异常行时 len<7 会 IndexError 逃逸
            # （非 ProviderError，chain_call 不捕获）→ 端点 500。提前跳过。
            if len(f) < 7:
                continue
            # CR6-P1-3：KlineDaily.open/high/low/close 为 NOT NULL，单行 null
            # 会让 web 侧整批 upsert 失败、该标的 K 线持续不可用。与 sina 对齐，
            # 任一 OHLC 缺失即跳过该行。
            o, c, h, low_ = _num(f[1]), _num(f[2]), _num(f[3]), _num(f[4])
            if None in (o, c, h, low_):
                continue
            candles.append(
                {
                    "date": f[0],
                    "open": o,
                    "close": c,
                    "high": h,
                    "low": low_,
                    "volume": _num(f[5]),
                    "amount": _num(f[6]),
                }
            )
        if not candles:
            raise ProviderError(f"eastmoney kline unparsable: {code}")
        return {
            "type": type_,
            "code": code,
            "interval": interval,
            "source": self.source,
            "candles": candles,
        }

    # ---------- 场外基金净值历史（P2 详情页主图） ----------

    def _fund_nav_kline(
        self, code: str, start: str | None = None, end: str | None = None
    ) -> dict:
        import akshare as ak

        try:
            df = _ak_request(lambda: ak.fund_open_fund_info_em(symbol=code, indicator="单位净值走势"), 40.0, "ak.fund_open_fund_info_em")
        except Exception as e:  # noqa: BLE001
            raise ProviderError(f"fund nav history failed: {e}") from e
        if df is None or len(df) == 0:
            raise ProviderError(f"fund nav history empty: {code}")

        date_col = next((c for c in df.columns if "净值日期" in str(c)), df.columns[0])
        nav_col = next((c for c in df.columns if "单位净值" in str(c)), None)
        if nav_col is None:
            raise ProviderError(
                f"fund nav history unexpected columns: {list(df.columns)}"
            )

        s = f"{start[:4]}-{start[4:6]}-{start[6:8]}" if start else None
        e = f"{end[:4]}-{end[4:6]}-{end[6:8]}" if end else None
        candles = []
        for _, r in df.iterrows():
            d = str(r.get(date_col, ""))[:10]
            nav = _num(r.get(nav_col))
            if not d or nav is None:
                continue
            if s and d < s:
                continue
            if e and d > e:
                continue
            candles.append(
                {
                    "date": d,
                    "open": nav,
                    "high": nav,
                    "low": nav,
                    "close": nav,
                    "volume": None,
                }
            )
        if not candles:
            raise ProviderError(f"fund nav history empty after filter: {code}")
        return {
            "type": "fund",
            "code": code,
            "interval": "1d",
            "valueOnly": True,
            "source": f"{self.source}-fund-nav-hist",
            "candles": candles,
        }

    # ---------- 个股新闻（P2 事件标注，R11 轻量归因数据源） ----------

    NEWS_TTL = 600  # 10 分钟
    NEWS_LIMIT = 30

    def get_news(self, code: str) -> list[dict]:
        import akshare as ak

        cached = self._news_cache.get(code)
        if cached and time.time() - cached[0] < self.NEWS_TTL:
            return cached[1]
        try:
            df = _em_ak_request(lambda: ak.stock_news_em(symbol=code), 30.0, "ak.stock_news_em")
        except Exception as e:  # noqa: BLE001
            raise ProviderError(f"stock news failed: {e}") from e
        items: list[dict] = []
        for _, r in df.head(self.NEWS_LIMIT).iterrows():
            pub = str(r.get("发布时间", "") or "")
            title = str(r.get("新闻标题", "") or "").strip()
            if not title:
                continue
            items.append(
                {
                    "date": pub[:10],
                    "time": pub,
                    "title": title,
                    "source": str(r.get("文章来源", "") or "").strip(),
                    "url": str(r.get("新闻链接", "") or "").strip(),
                }
            )
        self._news_cache[code] = (time.time(), items)
        return items

    # ---------- 基金重仓持股（P2 明细区：场外基金槽位） ----------

    # CR10-56：两年都明确答空时的短 TTL（只缓存空结论，不缓存失败）
    FUND_HOLDINGS_EMPTY_TTL = 1800

    def _fund_cache_get(self, cache, key):
        with self._fund_cache_lock:
            return cache.get(key)

    def _fund_cache_put(self, cache, key, value) -> bool:
        run = getattr(self._fund_dossier_local, "run", None)
        if run is not None:
            return run.write(cache, key, value)
        with self._fund_cache_lock:
            cache[key] = (time.time(), value)
        return True

    def _fund_cache_grace(self, cache, key):
        """读取 24h 内最近一次成功快照 (value, cache_ts)；超龄无条目返回 None。"""
        now = time.time()
        with self._fund_cache_lock:
            cached = cache.get(key)
        if not cached:
            return None
        cache_ts, value = cached
        if max(0.0, now - cache_ts) > self.FUND_DOSSIER_GRACE_MAX_AGE_S:
            return None
        return value, cache_ts

    def get_fund_holdings(self, code: str) -> dict:
        import akshare as ak

        cached = self._fund_cache_get(self._fund_holdings_empty_cache, code)
        if cached and time.time() - cached[0] < self.FUND_HOLDINGS_EMPTY_TTL:
            return cached[1]

        # CR9-16（§B 北京时间口径）：年份按北京时间取——本地时区在 12-31/01-01 窗口会枚举错年份
        bj_year = beijing_now().year
        errs: list[str] = []
        empty_years = 0
        for year in (str(bj_year), str(bj_year - 1)):
            try:
                df = _ak_request(lambda: ak.fund_portfolio_hold_em(symbol=code, date=year), 40.0, "ak.fund_portfolio_hold_em")
            except Exception as e:  # noqa: BLE001
                errs.append(f"{year}: {e}")
                continue
            if df is None or len(df) == 0:
                empty_years += 1
                continue
            # CR9-17（C2 显式降级）：列名由上游决定。此前 `df["季度"]` 落在 try 之外，
            # 上游改列名会以裸 KeyError 冒到 HTTP 层变成 500，而不是"该源不可用"的降级。
            if "季度" not in df.columns:
                errs.append(f"{year}: 缺列「季度」（上游表结构变更），实际列={list(df.columns)[:8]}")
                continue
            quarters = list(dict.fromkeys(df["季度"].astype(str)))
            latest = quarters[-1]
            sub = df[df["季度"].astype(str) == latest]
            holdings = []
            for _, r in sub.head(10).iterrows():
                holdings.append(
                    {
                        "code": str(r.get("股票代码", "") or ""),
                        "name": str(r.get("股票名称", "") or ""),
                        "weight": _num(r.get("占净值比例")),
                    }
                )
            if holdings:
                result = {
                    "code": code,
                    "quarter": latest,
                    "holdings": holdings,
                    "source": f"{self.source}-fund-holdings",
                }
                self._fund_cache_put(self._fund_holdings_success_cache, code, result)
                return result
            errs.append(f"{year}: 有披露但未解析出股票持仓")
        # CR10-56：只有"两年都明确答空、零异常"才允许断言这只基金没有股票持仓。
        # 任意一年失败时仍诚实降级——此前这里会拼出 `(None)`，把取数失败说成空态。
        if empty_years == 2 and not errs:
            result = {
                "code": code,
                "quarter": None,
                "holdings": [],
                "source": f"{self.source}-fund-holdings",
            }
            self._fund_cache_put(self._fund_holdings_empty_cache, code, result)
            self._fund_cache_put(self._fund_holdings_success_cache, code, result)
            return result
        raise ProviderError(f"fund holdings failed: {code} ({'; '.join(errs) or 'no data'})")

    # ---------- 基金定期报告（P6 技能 fund-report-analysis 数据源） ----------

    FUND_REPORT_TTL = 21600  # 6 小时（定期报告低频变更）
    PERIODIC_KEYWORDS = ("年度报告", "半年度报告", "季度报告", "中期报告")

    def get_fund_report(self, code: str) -> dict:
        """基金定期报告解读数据：报告清单 + 行业配置。

        spike 结论（2026-09-13）：`fund_announcement_report_em` 返回 100 条
        公告（含季度/半年度/年度报告，按日期升序需倒序取最新）；
        `fund_portfolio_industry_allocation_em` 返回行业类别占比。
        两者均走东财域名 → 经源族限速器。
        """
        import akshare as ak

        # CR9-16（§B 北京时间口径）：年份走北京时间，与本文件其余日期口径一致
        bj_year = beijing_now().year

        cached = self._fund_cache_get(self._fund_report_cache, code)
        if cached and time.time() - cached[0] < self.FUND_REPORT_TTL:
            return cached[1]

        reports: list[dict] = []
        reports_err: Exception | None = None
        try:
            df = _em_announcement_request(
                lambda: ak.fund_announcement_report_em(symbol=code),
                40.0,
                "ak.fund_announcement_report_em",
            )
            if df is not None and len(df) > 0:
                rows = df.copy()
                rows["_d"] = rows["公告日期"].astype(str)
                rows = rows.sort_values("_d", ascending=False)
                periodic = rows[
                    rows["公告标题"].astype(str).str.contains(
                        "|".join(self.PERIODIC_KEYWORDS), na=False
                    )
                ]
                picked = periodic if len(periodic) > 0 else rows
                for _, r in picked.head(8).iterrows():
                    title = str(r.get("公告标题", "") or "").strip()
                    if not title:
                        continue
                    reports.append(
                        {
                            "title": title,
                            "date": str(r.get("公告日期", "") or "")[:10],
                            "id": str(r.get("报告ID", "") or ""),
                        }
                    )
        except Exception as e:  # noqa: BLE001 —— 报告清单不可用不阻塞行业配置
            reports = []
            reports_err = e

        industry: dict | None = None
        industry_err: Exception | None = None

        def _industry_allocation(year: str):
            try:
                return ak.fund_portfolio_industry_allocation_em(symbol=code, date=year)
            except Exception as e:  # noqa: BLE001
                # CR10-56：akshare 在 `QuarterInfos` 为空时先建 1 列再套 17 个列名，
                # 必然抛 pandas `Length mismatch`。018392 的 2026／2025 两年都是
                # HTTP 200 + `QuarterInfos: []`，这是上游明确答空（行业未披露），
                # 不是取数失败。在 `_em_request` 计数之前把这一种形状映射为空，
                # 避免重复空表误计失败并触发全局熔断；其他异常原样上抛计失败。
                msg = str(e)
                if "Length mismatch" in msg and "Expected axis has" in msg:
                    return None
                raise

        for year in (str(bj_year), str(bj_year - 1)):
            try:
                df2 = _em_ak_request(
                    lambda y=year: _industry_allocation(y),
                    40.0,
                    "ak.fund_portfolio_industry_allocation_em",
                )
            except Exception as e:  # noqa: BLE001
                industry_err = e
                continue
            if df2 is None or len(df2) == 0:
                continue
            # 上游按年度返回该年全部报告期（2026 Q3/Q2/Q1 同表）；不能用混合期别
            # 的行业直接排序（会把制造业重复列出且占比合计超过 100%）。
            # 只保留最新截止时间那一期，asOf 也以同一期为准。
            as_of = ""
            if "截止时间" in df2.columns:
                dates = [
                    str(v).strip()[:10]
                    for v in df2["截止时间"].dropna().tolist()
                    if str(v).strip()
                ]
                if dates:
                    as_of = max(dates)
            items = []
            for _, r in df2.iterrows():
                row_as_of = str(r.get("截止时间", "") or "").strip()[:10]
                if as_of and row_as_of != as_of:
                    continue
                name = str(r.get("行业类别", "") or "").strip()
                weight = _num(r.get("占净值比例"))
                if not name or weight is None:
                    continue
                items.append({"name": name, "weight": weight})
            items.sort(key=lambda x: x["weight"], reverse=True)
            if items:
                industry = {
                    "asOf": as_of,
                    "items": items[:10],
                }
                break

        # 明确答空的基金（新品尚无定期报告和行业配置）不是取数失败；只有至少一次
        # 真实异常且什么也没取得时，才把整条报告腿判为失败。
        if (
            not reports
            and industry is None
            and (reports_err is not None or industry_err is not None)
        ):
            detail = "；".join(
                part
                for part in (
                    f"报告清单获取失败：{reports_err}" if reports_err is not None else "",
                    f"行业配置获取失败：{industry_err}" if industry_err is not None else "",
                )
                if part
            )
            raise ProviderError(
                f"fund report failed: {code} ({detail or 'no data'})"
            )

        # CR10-56：报告清单成功、行业配置这一腿失败时，不能把"这一轮取不到"说成"未披露"。
        # 整条响应不算失败（清单是真的），原因只挂在 `industryNote` 上交给消费侧判三态。
        industry_note = None
        if industry is None and industry_err is not None:
            industry_note = str(industry_err)
            logger.warning("fund report industry unavailable: %s (%s)", code, industry_err)

        # P2-2：报告清单失败与行业配置失败分开记录；行业成功时仍保留行业部分，
        # 只把清单故障挂到 `reportsNote`（新增可选键，不改既有字段语义）。
        reports_note = None
        if reports_err is not None:
            reports_note = str(reports_err)
            logger.warning("fund report list unavailable: %s (%s)", code, reports_err)

        result = {
            "code": code,
            "reports": reports,
            "industry": industry,
            "source": f"{self.source}-fund-report",
        }
        if industry_note is not None:
            result["industryNote"] = industry_note
        if reports_note is not None:
            result["reportsNote"] = reports_note
        # 部分失败不写 6 小时缓存：否则一次冷却会被放大成 6 小时的"未披露"。
        if industry_note is None and reports_note is None:
            self._fund_cache_put(self._fund_report_cache, code, result)
        return result

    # ---------- 基金档案（GET /fund/dossier：真实事实聚合） ----------

    FUND_DOSSIER_OVERVIEW_TTL = 21600  # 基本资料（东财 HTML 解析慢）6 小时
    FUND_DOSSIER_RANK_TTL = 3600  # 同类收益表整表按组共享 1 小时
    FUND_DOSSIER_NAV_TTL = 1800  # 成立来净值走势 30 分钟
    FUND_DOSSIER_ANNOUNCEMENT_LIMIT = 20
    FUND_DOSSIER_BUDGET_S = FUND_DOSSIER_BUDGET_S
    FUND_DOSSIER_GRACE_MAX_AGE_S = FUND_DOSSIER_GRACE_MAX_AGE_S

    def _cached_fund_overview(self, code: str) -> dict:
        """基金基本资料：东财 HTML 解析慢 → 按代码缓存 6 小时；表异常不缓存。"""
        import akshare as ak

        cached = self._fund_cache_get(self._fund_overview_cache, code)
        if cached and time.time() - cached[0] < self.FUND_DOSSIER_OVERVIEW_TTL:
            return cached[1]
        df = _em_ak_request(
            lambda: ak.fund_overview_em(symbol=code),
            40.0,
            "ak.fund_overview_em",
        )
        if df is None or len(df) == 0:
            raise ProviderError(f"fund overview empty: {code}")
        cols = {str(c) for c in df.columns}
        if not ("基金简称" in cols or "基金全称" in cols) or "基金类型" not in cols:
            raise ProviderError(
                f"fund overview missing required columns for {code}: {sorted(cols)[:12]}"
            )
        row = df.iloc[0]
        row_code = normalize_fund_code(row.get("基金代码"))
        if row_code is not None and row_code != code:
            raise ProviderError(f"fund overview code mismatch: requested {code}, got {row_code}")
        identity = parse_overview_row(row)
        if identity.get("name") is None and identity.get("fullName") is None:
            raise ProviderError(f"fund overview has no name: {code}")
        self._fund_cache_put(self._fund_overview_cache, code, identity)
        return identity

    def _cached_fund_rank(self, group: str) -> list[dict]:
        """同类收益表：整表一张，按组名缓存 1 小时；空表/缺列是显式失败，不写缓存。"""
        import akshare as ak

        cached = self._fund_cache_get(self._fund_rank_cache, group)
        if cached and time.time() - cached[0] < self.FUND_DOSSIER_RANK_TTL:
            return cached[1]
        df = _em_ak_request(
            lambda: ak.fund_open_fund_rank_em(symbol=group),
            60.0,
            "ak.fund_open_fund_rank_em",
        )
        try:
            rows = parse_rank_frame(df)
        except ValueError as e:
            raise ProviderError(f"fund rank invalid for {group}: {e}") from e
        self._fund_cache_put(self._fund_rank_cache, group, rows)
        return rows

    def _cached_fund_nav_history(self, code: str) -> list[dict]:
        """成立来单位净值走势（净值日期/日增长率）：走 akshare 族闸 + 看门狗；失败不缓存。"""
        import akshare as ak

        cached = self._fund_cache_get(self._fund_nav_history_cache, code)
        if cached and time.time() - cached[0] < self.FUND_DOSSIER_NAV_TTL:
            return cached[1]
        df = _ak_request(
            lambda: ak.fund_open_fund_info_em(symbol=code, indicator="单位净值走势", period="成立来"),
            40.0,
            "ak.fund_open_fund_info_em",
        )
        try:
            rows = parse_nav_frame(df)
        except ValueError as e:
            raise ProviderError(f"fund nav history invalid for {code}: {e}") from e
        if not any(r["date"] for r in rows):
            raise ProviderError(f"fund nav history has no valid date: {code}")
        self._fund_cache_put(self._fund_nav_history_cache, code, rows)
        return rows

    def _fetch_fund_announcements(self, code: str) -> list[dict]:
        """人事公告：正常路径直取（不增正常 TTL），成功结果写入宽限快照缓存。"""
        import akshare as ak

        df = _em_announcement_request(
            lambda: ak.fund_announcement_personnel_em(symbol=code),
            40.0,
            "ak.fund_announcement_personnel_em",
        )
        try:
            rows = parse_personnel_announcements(
                df, code, self.FUND_DOSSIER_ANNOUNCEMENT_LIMIT
            )
        except ValueError as e:
            raise ProviderError(f"fund personnel announcements invalid: {e}") from e
        self._fund_cache_put(self._fund_announcements_cache, code, rows)
        return rows

    def _run_fund_dossier_leg(self, run: _DossierRun, fn):
        self._fund_dossier_local.run = run
        try:
            return fn()
        finally:
            self._fund_dossier_local.run = None

    def get_fund_dossier(self, code: str) -> dict:
        """基金档案事实聚合（供 Web 评估/对话）：基本资料 + 复权业绩 + 同类收益百分位 + 披露。

        独立腿并发启动；同类收益表依赖基本资料的 supported/group，判定后立即启动。
        总预算 FUND_DOSSIER_BUDGET_S 到期即返回已完成事实，未完成腿写显式缺口；
        失败/超时可用 ≤24h 的最近成功快照降级（partial + 缓存标记），后台晚到结果不回写。
        """
        budget_s = max(0.0, float(self.FUND_DOSSIER_BUDGET_S))
        deadline = time.monotonic() + budget_s
        budget_label = f"{budget_s:g}"
        run = _DossierRun(deadline, self._fund_cache_lock)
        gaps: list[str] = []
        failures: list[str] = []
        sources: list[str] = []

        def fail(message: str) -> None:
            gaps.append(message)
            failures.append(message)

        outcomes: dict[str, dict] = {}
        run_state = {"rank_submitted": False, "rank_group": None}

        def failure_text(leg: str, exc, *, timeout: bool) -> str:
            if leg == "overview":
                return (
                    f"基本资料获取超时（超过 {budget_label} 秒总预算）"
                    if timeout
                    else f"基本资料获取失败（ak.fund_overview_em）：{exc}"
                )
            if leg == "nav":
                return (
                    f"净值走势获取超时（ak.fund_open_fund_info_em，超过 {budget_label} 秒总预算）"
                    if timeout
                    else f"净值走势获取失败（ak.fund_open_fund_info_em）：{exc}"
                )
            if leg == "rank":
                group = run_state["rank_group"]
                return (
                    f"同类收益表获取超时（ak.fund_open_fund_rank_em，{group}，超过 {budget_label} 秒总预算）"
                    if timeout
                    else f"同类收益表获取失败（ak.fund_open_fund_rank_em，{group}）：{exc}"
                )
            if leg == "holdings":
                return (
                    f"重仓持股获取超时（get_fund_holdings，超过 {budget_label} 秒总预算）"
                    if timeout
                    else f"重仓持股获取失败（get_fund_holdings）：{exc}"
                )
            if leg == "report":
                return (
                    f"定期报告与行业配置获取超时（get_fund_report，超过 {budget_label} 秒总预算）"
                    if timeout
                    else f"定期报告与行业配置获取失败（get_fund_report）：{exc}"
                )
            return (
                f"人事公告获取超时（ak.fund_announcement_personnel_em，超过 {budget_label} 秒总预算）"
                if timeout
                else f"人事公告获取失败（ak.fund_announcement_personnel_em）：{exc}"
            )

        def cache_map(leg: str):
            return {
                "overview": (self._fund_overview_cache, code),
                "nav": (self._fund_nav_history_cache, code),
                "rank": (self._fund_rank_cache, run_state["rank_group"]),
                "holdings": (self._fund_holdings_success_cache, code),
                "report": (self._fund_report_cache, code),
                "announcements": (self._fund_announcements_cache, code),
            }[leg]

        def fallback_outcome(leg: str, reason: str) -> dict:
            cache, key = cache_map(leg)
            snapshot = self._fund_cache_grace(cache, key) if key is not None else None
            if snapshot is None:
                return {"state": "failed", "reason": reason}
            value, cache_ts = snapshot
            return {
                "state": "fallback",
                "value": value,
                "reason": reason,
                "cache_ts": cache_ts,
            }

        def cache_note(outcome: dict) -> str:
            cache_ts = outcome["cache_ts"]
            age_s = int(max(0.0, time.time() - cache_ts))
            cache_time = datetime.fromtimestamp(cache_ts, TZ).strftime("%Y-%m-%d %H:%M:%S")
            return (
                f"{outcome['reason']}；该腿使用最近一次成功缓存"
                f"（缓存年龄 {age_s} 秒，缓存时间 {cache_time} 北京时间）"
            )

        executor = ThreadPoolExecutor(max_workers=6, thread_name_prefix="fund-dossier")
        pending: dict = {}

        def submit(leg: str, fn) -> None:
            def run_leg():
                try:
                    return self._run_fund_dossier_leg(run, fn)
                finally:
                    run.mark_finished(leg)

            fut = executor.submit(run_leg)
            pending[fut] = leg

        def collect(fut) -> None:
            leg = pending.pop(fut)
            finished_at = run.finished_at(leg)
            if finished_at is None or finished_at >= deadline:
                outcomes[leg] = fallback_outcome(
                    leg, failure_text(leg, None, timeout=True)
                )
                return
            exc = None
            value = None
            try:
                value = fut.result()
            except Exception as ex:
                exc = ex
            if leg == "holdings" and exc is None and not isinstance(value, dict):
                exc = ProviderError(f"fund holdings invalid: {value!r}")
            if leg == "report" and exc is None and not isinstance(value, dict):
                exc = ProviderError(f"fund report invalid: {value!r}")
            if leg == "overview":
                if exc is None:
                    outcomes["overview"] = {"state": "ok", "value": value}
                else:
                    outcomes["overview"] = fallback_outcome(
                        "overview", failure_text("overview", exc, timeout=False)
                    )
                identity_value = outcomes["overview"].get("value")
                if (
                    identity_value is not None
                    and not run_state["rank_submitted"]
                    and time.monotonic() < deadline
                ):
                    supported = identity_value.get("supported")
                    group = peer_group_for_type(identity_value.get("type"))
                    if supported is True and group is not None:
                        run_state["rank_group"] = group
                        run_state["rank_submitted"] = True
                        submit("rank", lambda g=group: self._cached_fund_rank(g))
                return
            if leg == "report":
                if exc is None:
                    notes: list[str] = []
                    reports_note = value.get("reportsNote")
                    if reports_note:
                        notes.append(
                            f"定期报告清单获取失败（get_fund_report）：{reports_note}"
                        )
                    industry_note = value.get("industryNote")
                    if industry_note:
                        notes.append(
                            f"行业配置获取失败（get_fund_report）：{industry_note}"
                        )
                    if notes:
                        fallback = fallback_outcome("report", "；".join(notes))
                        outcomes["report"] = (
                            fallback
                            if fallback["state"] == "fallback"
                            else {"state": "ok", "value": value}
                        )
                    else:
                        outcomes["report"] = {"state": "ok", "value": value}
                else:
                    outcomes["report"] = fallback_outcome(
                        "report", failure_text("report", exc, timeout=False)
                    )
                return
            if exc is None:
                outcomes[leg] = {"state": "ok", "value": value}
            else:
                outcomes[leg] = fallback_outcome(
                    leg, failure_text(leg, exc, timeout=False)
                )

        try:
            submit("overview", lambda: self._cached_fund_overview(code))
            submit("nav", lambda: self._cached_fund_nav_history(code))
            submit("holdings", lambda: self.get_fund_holdings(code))
            submit("report", lambda: self.get_fund_report(code))
            submit("announcements", lambda: self._fetch_fund_announcements(code))

            while pending:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                done, _ = wait(list(pending), timeout=remaining, return_when=FIRST_COMPLETED)
                if not done:
                    break
                for fut in done:
                    if fut in pending:
                        collect(fut)

            # wait 超时与腿完成可能竞争；预算前已完成的事实仍须收集，预算后的不算。
            for fut in list(pending):
                leg = pending[fut]
                finished_at = run.finished_at(leg)
                if finished_at is not None and finished_at < deadline:
                    collect(fut)
            run.close()
            for fut in list(pending):
                leg = pending.pop(fut)
                outcomes[leg] = fallback_outcome(
                    leg, failure_text(leg, None, timeout=True)
                )
        finally:
            run.close()
            executor.shutdown(wait=False, cancel_futures=True)

        identity = None
        ov = outcomes["overview"]
        if ov["state"] in ("ok", "fallback"):
            identity = ov["value"]
            if ov["state"] == "fallback":
                fail(cache_note(ov))
                sources.append("cache:ak.fund_overview_em")
            else:
                sources.append("ak.fund_overview_em")
        else:
            fail(ov["reason"])

        performance = None
        nav = outcomes["nav"]
        if nav["state"] in ("ok", "fallback"):
            if nav["state"] == "fallback":
                fail(cache_note(nav))
                sources.append("cache:ak.fund_open_fund_info_em")
            else:
                sources.append("ak.fund_open_fund_info_em")
            performance = compute_performance(nav["value"])
            if performance is None:
                fail("净值走势无任何有效日期观测，业绩不可计算")
            else:
                gaps.extend(describe_window_gaps(performance))
        else:
            fail(nav["reason"])

        supported = None
        group = None
        if identity is not None:
            supported = identity.get("supported")
            group = peer_group_for_type(identity.get("type"))

        target_group = group if supported is True else None
        peer = None
        if target_group is None:
            if identity is not None:
                if supported is False:
                    gaps.append(
                        f"基金类型不支持首期评估（{identity.get('unsupportedReason') or 'unsupported'}），不计算同类收益百分位"
                    )
                elif supported is None:
                    gaps.append(
                        f"无法判定基金类型（{identity.get('unsupportedReason') or '类型缺失'}），不计算同类收益百分位"
                    )
                else:
                    gaps.append("基金类型未映射到同类收益组，不计算同类收益百分位")
            else:
                gaps.append("基本资料不可用，无法确定同类收益组，不计算同类收益百分位")
        else:
            rank = outcomes.get("rank")
            if rank is None:
                run_state["rank_group"] = target_group
                rank = fallback_outcome(
                    "rank",
                    f"同类收益表获取超时（ak.fund_open_fund_rank_em，{target_group}，超过 {budget_label} 秒总预算，未能启动）",
                )
            if rank["state"] in ("ok", "fallback"):
                try:
                    peer, peer_gaps = compute_peer(rank["value"], code, target_group)
                    gaps.extend(peer_gaps)
                    if rank["state"] == "fallback":
                        fail(cache_note(rank))
                        sources.append("cache:ak.fund_open_fund_rank_em")
                    else:
                        sources.append("ak.fund_open_fund_rank_em")
                except Exception as err:
                    fail(f"同类收益表获取失败（ak.fund_open_fund_rank_em，{target_group}）：{err}")
            else:
                fail(rank["reason"])
        if performance is not None:
            performance["peer"] = peer

        holdings_part = None
        holdings_ok = False
        h_out = outcomes["holdings"]
        if h_out["state"] in ("ok", "fallback"):
            h = h_out["value"]
            holdings_part = {"quarter": h.get("quarter"), "holdings": h.get("holdings", [])}
            holdings_ok = True
            if h_out["state"] == "fallback":
                fail(cache_note(h_out))
                sources.append("cache:ak.fund_portfolio_hold_em")
            else:
                sources.append("ak.fund_portfolio_hold_em")
        else:
            fail(h_out["reason"])

        reports_part: list[dict] = []
        industry_part = None
        reports_ok = False
        rep_out = outcomes["report"]
        if rep_out["state"] in ("ok", "fallback"):
            rep = rep_out["value"]
            if rep_out["state"] == "fallback":
                fail(cache_note(rep_out))
                reports_ok = True
                reports_part = rep.get("reports", [])
                industry_part = rep.get("industry")
                if reports_part:
                    sources.append("cache:ak.fund_announcement_report_em")
                if industry_part is not None:
                    sources.append("cache:ak.fund_portfolio_industry_allocation_em")
            else:
                reports_note = rep.get("reportsNote")
                if reports_note:
                    fail(f"定期报告清单获取失败（get_fund_report）：{reports_note}")
                else:
                    reports_ok = True
                    reports_part = rep.get("reports", [])
                note = rep.get("industryNote")
                if note:
                    fail(f"行业配置获取失败（get_fund_report）：{note}")
                else:
                    industry_part = rep.get("industry")
                if reports_ok and reports_part:
                    sources.append("ak.fund_announcement_report_em")
                if industry_part is not None:
                    sources.append("ak.fund_portfolio_industry_allocation_em")
        else:
            fail(rep_out["reason"])

        announcements_part: list[dict] = []
        announcements_ok = False
        ann_out = outcomes["announcements"]
        if ann_out["state"] in ("ok", "fallback"):
            announcements_part = ann_out["value"]
            announcements_ok = True
            if ann_out["state"] == "fallback":
                fail(cache_note(ann_out))
                sources.append("cache:ak.fund_announcement_personnel_em")
            else:
                sources.append("ak.fund_announcement_personnel_em")
        else:
            fail(ann_out["reason"])

        disclosure = None
        if (
            holdings_ok
            or reports_ok
            or industry_part is not None
            or announcements_ok
        ):
            disclosure = {
                "holdings": holdings_part,
                "industry": industry_part,
                "reports": reports_part,
                "announcements": announcements_part,
            }

        return build_dossier(
            code=code,
            identity=identity,
            performance=performance,
            disclosure=disclosure,
            gaps=gaps,
            failures=failures,
            sources=sources,
        )

    # ---------- 国债收益率曲线（P2 明细区：债券槽位） ----------

    YIELD_TTL = 1800  # 30 分钟
    # 2026-11-25 上游列名改为“中国国债收益率N年”并只保留 2/5/10/30 年；
    # 旧列名（裸 “N年”）仍兼容，避免一次上游换形把整条曲线判成空。
    YIELD_TENORS = ["3月", "6月", "1年", "2年", "3年", "5年", "7年", "10年", "30年"]
    YIELD_COLUMN_PREFIX = "中国国债收益率"

    def get_yield_curve(self, days: int = 90) -> dict:
        import akshare as ak

        now = time.time()
        if (
            self._yield_curve is not None
            and now - self._yield_curve_ts < self.YIELD_TTL
        ):
            df = self._yield_curve
        else:
            try:
                df = _ak_request(ak.bond_zh_us_rate, 40.0, "ak.bond_zh_us_rate")
            except Exception as e:  # noqa: BLE001
                raise ProviderError(f"yield curve failed: {e}") from e
            self._yield_curve = df
            self._yield_curve_ts = now

        if df is None or len(df) == 0:
            raise ProviderError("yield curve empty")
        curve = []
        for _, r in df.tail(days).iterrows():
            d = str(r.get("日期", ""))[:10]
            values = {}
            for t in self.YIELD_TENORS:
                v = None
                for key in (t, f"{self.YIELD_COLUMN_PREFIX}{t}"):
                    if key in r:
                        v = _num(r.get(key))
                        if v is not None:
                            break
                if v is not None:
                    values[t] = v
            if d and values:
                curve.append({"date": d, "values": values})
        if not curve:
            raise ProviderError("yield curve no valid rows")
        return {"source": f"{self.source}-bond-zh-us", "curve": curve}

    # ---------- 转债 → 正股映射（#75 的只读腿，2026-10-16） ----------

    BOND_MAP_TTL = 86400  # 24 小时：这一张表只在转债上市/摘牌时变

    def _bond_cov_map(self) -> dict[str, dict]:
        """`ak.bond_zh_cov`（转债在册表）→ `{转债代码: {bondName, stockCode, stockName}}`。

        #75 的前置读数（10-13 刀 C，`test-script/window_bond_map.py`）＝1,060 行／`正股代码`
        非空 1,060／去重正股 959 ⇒ `usable: true`。同一张表 `_list_convertible_bonds` 早在
        生产里拉（`:1132`），但 `:1134` 只留了债券代码/简称，把这两列丢了——**这一枚不是
        新增源族**，是把已经买来的那两列读出来。

        ⚠️ 成本口径别按"一次调用"读：`_em_ak_request` 只占东财桶 **1 枚令牌**，而 akshare
        自己按 `pageSize=500` 逐页循环 ⇒ 真出网 ≈4 个 HTTP（那枚探针"打满件内硬闸"数的
        就是这 4 发）。TTL 是这条成本唯一的闸，摘掉它＝每个转债代码一跳 4 发。
        """
        import akshare as ak

        now = time.time()
        if self._bond_map is not None and now - self._bond_map_ts < self.BOND_MAP_TTL:
            return self._bond_map

        try:
            df = _em_ak_request(ak.bond_zh_cov, 90.0, "ak.bond_zh_cov")
        except Exception as e:  # noqa: BLE001 失败要说出来，不能返空表冒充"没有转债在册"（R16）
            raise ProviderError(f"convertible bond map failed: {e}") from e

        def _cell(value) -> str | None:
            s = str(value).strip()
            return None if s in ("", "-", "nan", "None") else s

        def _code6(value) -> str | None:
            # 代码只认 6 位数字：pandas 把带 NaN 的数字列升成 float 时会**连前导零一起丢**
            # （"001380" → 1380.0 → "1380"），那种短码宁可口径一致地答"读不出"，也不能当作
            # 一枚真代码交给下游（10-13 那枚探针实测到的是零保住的字符串，这一枚是防它换形）。
            s = _cell(value)
            if s and s.endswith(".0") and s[:-2].isdigit():
                s = s[:-2]
            return s if s and re.fullmatch(r"\d{6}", s) else None

        rows: dict[str, dict] = {}
        for _, r in df.iterrows():
            bond_code = _code6(r.get("债券代码", ""))
            if not bond_code:
                continue
            rows[bond_code] = {
                "bondName": _cell(r.get("债券简称", "")),
                "stockCode": _code6(r.get("正股代码", "")),
                "stockName": _cell(r.get("正股简称", "")),
            }
        if not rows:
            raise ProviderError("convertible bond map empty")
        self._bond_map = rows
        self._bond_map_ts = now
        return rows

    def get_bond_underlying(self, code: str) -> dict:
        """转债代码 → 正股代码/简称（#75）。

        两种"答不出"都抛 `ProviderError`（路由按 R10 转成 200＋degraded＋note）：代码不在册，
        与在册但上游那一行的「正股代码」空/不成 6 位形状——后者不能被读成"这只转债没有正股"。
        """
        rows = self._bond_cov_map()
        hit = rows.get(str(code).strip())
        if hit is None:
            raise ProviderError(f"bond code not in convertible map: {code}（映射共 {len(rows)} 只）")
        if not hit["stockCode"]:
            raise ProviderError(f"上游这一行的「正股代码」读不出（空或不成 6 位）: {code}（映射共 {len(rows)} 只）")
        return {
            "code": str(code).strip(),
            "bondName": hit["bondName"],
            "stockCode": hit["stockCode"],
            "stockName": hit["stockName"],
            "mapSize": len(rows),
            "source": f"{self.source}-bond-zh-cov",
        }

    # ---------- 产品列表（P1 同步） ----------

    def list_products(self, type_: str) -> list[dict] | tuple[list[dict], dict]:
        """产品列表。stock/bond 两条自带主备切换 ⇒ 按 CR9-31 以 `(items, meta)` 声明出网源，
        fund 单一上游 ⇒ 仍是裸 `list[dict]`（两种形态由 `list_products_with_meta` 归一）。
        """
        if type_ == "stock":
            return self._list_stocks()
        if type_ == "fund":
            return self._list_funds()
        if type_ == "bond":
            return self._list_convertible_bonds()
        if type_ == "us":
            return self._list_us_stocks()
        raise ProviderError(f"unsupported list type: {type_}")

    def _list_stocks(self) -> tuple[list[dict], dict]:
        """A 股主数据列表：东财 `clist/get` 为**唯一可发布源**；东财失败即拒绝交付（W2，11-27）。

        为什么新浪快照不再当候选（11-27 拍板，行为变更）：
        新浪 `stock_zh_a_spot` 与东财的覆盖面、名称列、口径都不等价——东财多出的 343 只
        全是已摘牌/退市类代码；新浪名称是短名（实测最长 6 字，带 XD/DR 时只剩 3 字）且
        整批不带 `-U/-W` 后缀。11-27 那轮曾以 5,580 行"成功"入库，行数与昨日一致却换了
        源、换了口径、换了覆盖——消费侧完全看不出来。宁可整类保留旧数据并如实记
        `partial_failed`，也不做这种静默替换。

        所以：东财失败 → 仍调用新浪**只取诊断计数**（到货与否、多少行），随后返回
        `products=[]` + `acquisitionComplete=false`；Web 侧 `sync.ts` 在写暂存表之前就
        拒绝这种载荷，正式 `Product` 零写入。两源皆失败时抛 `ProviderError` 并保留两个
        错误原因（不交空候选冒充"到货 0 只"）。
        """
        em_err = ""
        try:
            products = self._list_stocks_em()
        except Exception as e:  # noqa: BLE001 主备切换的判据是"有没有拿到行"，异常一律收下转述
            em_err = f"{type(e).__name__}: {e}"
            logger.warning("stock list primary (em clist) failed: %s", e)
            products = []

        if products:
            return products, {"source": "akshare"}

        import akshare as ak

        try:
            df = _ak_request(ak.stock_zh_a_spot, 120.0, "ak.stock_zh_a_spot")
        except Exception as e:  # noqa: BLE001
            raise ProviderError(
                "stock list unavailable: "
                f"eastmoney: {em_err or 'unknown'}; sina diagnostic: {type(e).__name__}: {e}"
            ) from e

        # 只数行数，不映射成候选：映射出来也用不上（下面恒为空），反而给"顺手发布"留口子。
        sina_rows = 0
        for _, row in df.iterrows():
            symbol = str(row.get("代码") or row.get("symbol") or "").strip().lower()
            name = strip_status_prefix(str(row.get("名称") or row.get("name") or ""))
            code = symbol[2:] if symbol[:2].isalpha() else symbol
            if code and name:
                sina_rows += 1

        if sina_rows == 0:
            raise ProviderError(
                "stock list empty from all sources: "
                f"eastmoney: {em_err or 'unknown'}; sina diagnostic: 0 rows"
            )

        return [], {
            "source": "sina-a-share-spot",
            "degraded": True,
            # W2 的闸：`web/lib/sync.ts` 见到这一条就零写入并保留旧数据。
            "acquisitionComplete": False,
            "note": (
                f"东财 A 股列表不可用（{em_err or '未知原因'}），新浪 hs_a 快照仅作诊断"
                f"（本次 {sina_rows} 只）：它是在交易标的的短名快照，覆盖面无已摘牌代码、"
                "名称整批不带 -U/-W 后缀，不是东财完整名单的等价候选 ⇒ 已拒绝交付，"
                "旧数据保留 "
            ).strip(),
        }

    def _list_stocks_em(self) -> list[dict]:
        """A 股全量列表（东财主源）：优先单次大分页，未拿全则回退分页抓取。"""
        base_params = {
            "po": 1,
            "np": 1,
            "ut": "bd1d9ddb04089700cf9c27f6f7426281",
            "fltt": 2,
            "invt": 2,
            "fid": "f12",
            "fs": EM_ALL_A_SHARES,
            "fields": "f12,f14",
        }
        payload = _em_get(
            "/api/qt/clist/get", {**base_params, "pn": 1, "pz": 10000}
        )
        data = payload.get("data") or {}
        diff = data.get("diff") or []
        total = int(data.get("total") or 0)

        if total and len(diff) < total:
            # 服务端忽略大分页参数 → 分页补齐（低频同步任务，加间隔避免限流）
            page_size = len(diff) or 100
            pages = (total + page_size - 1) // page_size
            collected = {str(x.get("f12")): x for x in diff}
            for pn in range(2, min(pages, 100) + 1):
                time.sleep(0.8)
                page = _em_get(
                    "/api/qt/clist/get",
                    {**base_params, "pn": pn, "pz": page_size},
                )
                for x in ((page.get("data") or {}).get("diff")) or []:
                    collected[str(x.get("f12"))] = x
            diff = list(collected.values())

        products = []
        for item in diff:
            code = str(item.get("f12") or "")
            # #25 乙第 1 步：东财 f14 在除息日也带 XD/DR 前缀 ⇒ 入库前先洗成权威名，
            # 并且**拼音要用洗完的名字生成**（否则 `XD` 会被读成拉丁字母进拼音串）。
            name = strip_status_prefix(str(item.get("f14") or ""))
            if not code or not name:
                continue
            full, initials = _pinyin_pair(name)
            products.append(
                {
                    "type": "stock",
                    "code": code,
                    "name": name,
                    "pinyin": full,
                    "pinyinInitials": initials,
                    "exchange": _exchange(code),
                    "tags": [],
                }
            )
        return products

    def _list_funds(self) -> list[dict]:
        """全量公募基金列表（akshare 封装，单次请求）。

        CR10-44（2026-11-23）：这条腿没有等价备源，且与 stock/bond/hk 的成败无关；
        改走 `_ak_request`（`akshare-obs` 族，不设熔断），避免被东财族熔断连坐。
        仍受该族 `min_interval=1.0` 限速，每天仍只 1 发；这是对“撞桶被拒的是别人”
        红线的显式破口，账本已登记。
        """
        import akshare as ak

        try:
            df = _ak_request(ak.fund_name_em, 90.0, "ak.fund_name_em")
        except Exception as e:  # noqa: BLE001
            raise ProviderError(f"akshare fund list failed: {e}") from e

        products = []
        for _, r in df.iterrows():
            code = str(r.get("基金代码", "")).strip()
            name = str(r.get("基金简称", "")).strip()
            if not code or not name:
                continue
            full, initials = _pinyin_pair(name)
            # akshare 自带拼音缩写，优先采用
            ak_initials = str(r.get("拼音缩写", "") or "").strip().upper()
            fund_type = str(r.get("基金类型", "") or "").strip()
            products.append(
                {
                    "type": "fund",
                    "code": code,
                    "name": name,
                    "pinyin": full,
                    "pinyinInitials": ak_initials or initials,
                    "exchange": "",
                    "tags": [fund_type] if fund_type else [],
                }
            )
        return products

    def _list_convertible_bonds(self) -> tuple[list[dict], dict]:
        """可转债列表（MVP 债券范围，见 PLAN.md M3）。

        备源（2026-09-13）：东财限流时改用**新浪 cov_spot 快照**（约 320 只在交易标的）。
        覆盖度低于东财全量（1052 只，含未上市/待上市），属降级可用——避免限流期间
        转债列表整体为空、同步任务失败。

        CR9-31（2026-09-27）：走备源时**必须把这件事说出来**。此前响应里只有
        `type/count/products`，09-27 实测降级态 `count=327` 与"上游把转债砍到 327 只"
        长得一模一样 ⇒ 降级对消费侧完全不可见（违 R16），BFF 的缩水保护也只能写"疑似"。
        现在两条路径各自带回真实出网源，备源另带 `degraded`/`note`（与行情链路
        `chain_call` 的标注口径一致）。
        """
        import akshare as ak

        def _build(rows) -> list[dict]:
            out: list[dict] = []
            for item in rows:
                code = item.get("code") or ""
                name = item.get("name") or ""
                if not code or not name:
                    continue
                full, initials = _pinyin_pair(name)
                # CR-17（本轮 code review）：优先用调用方显式给出的交易所（新浪备源的
                # symbol 带 sh/sz 前缀）；缺失时才回退到数字前缀推断，不再依赖隐含约定。
                exchange = item.get("exchange") or _exchange(code)
                out.append(
                    {
                        "type": "bond",
                        "code": code,
                        "name": name,
                        "pinyin": full,
                        "pinyinInitials": initials,
                        "exchange": exchange,
                        "tags": ["可转债"],
                    }
                )
            return out

        # 主源：东财全量
        em_err = ""
        try:
            df = _em_ak_request(ak.bond_zh_cov, 90.0, "ak.bond_zh_cov")
            products = _build(
                {"code": str(r.get("债券代码", "")).strip(), "name": str(r.get("债券简称", "")).strip()}
                for _, r in df.iterrows()
            )
        except Exception as e:  # noqa: BLE001
            em_err = f"{type(e).__name__}: {e}"
            logger.warning("bond list primary (em) failed: %s", e)
            products = []

        if products:
            return products, {"source": "akshare"}

        # 备源：新浪转债实时快照（在交易标的）
        try:
            df2 = _ak_request(ak.bond_zh_hs_cov_spot, 45.0, "ak.bond_zh_hs_cov_spot")
        except Exception as e:  # noqa: BLE001
            raise ProviderError(f"convertible bond list unavailable: {e}") from e
        products = _build(
            {
                "code": str(r.get("code") or "").strip()
                or str(r.get("symbol") or "").strip()[2:],
                "name": str(r.get("name", "")).strip(),
                # CR-17：从新浪 symbol 前缀（sh/sz）显式带出交易所，不再依赖数字前缀推断
                "exchange": _sina_symbol_exchange(str(r.get("symbol") or "").strip()),
            }
            for _, r in df2.iterrows()
        )
        if not products:
            raise ProviderError("convertible bond list empty from all sources")
        return products, {
            "source": "sina-bond-cov-spot",
            "degraded": True,
            "note": (
                f"东财转债全量列表不可用（{em_err or '未知原因'}），已降级至新浪 cov_spot 快照："
                f"本次 {len(products)} 只、天然仅含在交易标的（东财全量约 1052 只，含未上市/待上市）"
            ),
        }

    def _list_us_stocks(self) -> tuple[list[dict], dict]:
        """美股主数据只消费持久化任务已准备好的完整候选。

        CR10-49：日常翻页由 `app.us_list_job` 负责；本方法不再自行发 923 页请求，
        避免同一代次出现两个进度权威。未准备好时抛 `ProviderCollecting`，由
        `/products?type=us` 转成 200 + `collecting:true`。
        """
        from .. import us_list_job

        ready = us_list_job.get_ready_candidate()
        if ready is None:
            st = us_list_job.status()
            raise ProviderCollecting(
                f"us list snapshot is {st.get('state')}; persistent job has not published a complete candidate",
                status=st,
            )
        products = ready.get("products") or []
        meta = {
            key: value
            for key, value in ready.items()
            if key not in {"products", "count", "snapshotId"}
        }
        return products, {**meta, "snapshotId": ready.get("snapshotId")}


def collect_us_snapshot(
    configured_pages: int | None = None,
    whole_timeout_s: float | None = None,
) -> tuple[list[dict], dict]:
    """CR9-59/CR10-40 的单轮同步兼容入口（离线测试与显式整腿调用）。

    CR10-49 的日常路径不再使用它：持久化任务按页落检查点，1500s 只是单轮突发上限。
    这里保留原有页义务、集中修复和穷尽空页判据，供回归测试钉住同一套完整性语义。
    """
    configured_pages = _us_list_pages() if configured_pages is None else configured_pages
    whole_timeout_s = US_LIST_WHOLE_TIMEOUT_S if whole_timeout_s is None else whole_timeout_s

    def _fetch() -> tuple[list[dict], dict]:
        deadline = time.monotonic() + whole_timeout_s
        # W1：新浪是国内源，必须直连。测试会把这个模块的 `requests` 换成替身，
        # 所以保持 `hasattr` 的既有防御写法（替身不一定有 Session）。
        session = direct_session(requests) if hasattr(requests, "Session") else requests
        declared = ""
        total = 0
        required_pages = 0
        pages_data: dict[int, list[dict]] = {}
        failures: dict[int, str] = {}

        def request_obligation(page: int, page_session) -> None:
            """同页立即恢复网络/解析/短页；成功才登记，失败留给集中修复。"""
            for attempt in range(US_LIST_SHORT_PAGE_RETRIES + 1):
                try:
                    page_declared, data = request_us_page(page, page_session, deadline)
                    if declared and page_declared != declared:
                        raise UsSnapshotChanged(
                            f"us list declaration changed during snapshot: {declared} -> {page_declared}"
                        )
                    expected = _us_expected_rows(page, total)
                    if len(data) != expected:
                        raise ValueError(f"expected {expected} rows, got {len(data)}")
                    pages_data[page] = data
                    failures.pop(page, None)
                    return
                except UsSnapshotChanged:
                    raise
                except Exception as exc:  # noqa: BLE001 每页同页有界恢复
                    logger.warning(
                        "us list page %s obligation attempt %s/%s unresolved: %s",
                        page, attempt + 1, US_LIST_SHORT_PAGE_RETRIES + 1, exc,
                    )
            failures[page] = f"unresolved after {US_LIST_SHORT_PAGE_RETRIES + 1} same-page attempts"

        try:
            # 首页先拿声明以建立页义务；网络/解析失败也受同页次数约束，不能一发即弃。
            for attempt in range(US_LIST_SHORT_PAGE_RETRIES + 1):
                try:
                    declared, first_rows = request_us_page(1, session, deadline)
                    break
                except Exception as exc:  # noqa: BLE001 声明尚未建立，仅恢复单次请求故障
                    logger.warning(
                        "us list first page attempt %s/%s unresolved: %s",
                        attempt + 1, US_LIST_SHORT_PAGE_RETRIES + 1, exc,
                    )
            if not declared:
                raise ProviderError("us list first page unresolved; no snapshot candidate")
            total = int(declared)
            required_pages = _us_page_count(total)
            if required_pages > configured_pages:
                raise ProviderError(
                    f"us list page budget {configured_pages} < required {required_pages}; "
                    "truncated snapshots are not publishable"
                )
            if len(first_rows) == _us_expected_rows(1, total):
                pages_data[1] = first_rows
            else:
                failures[1] = "first response violates page obligation"
            for page in range(1, required_pages + 1):
                if page not in pages_data:
                    request_obligation(page, session)

            # 首轮失败的页不丢弃、不拼成子集；最多再做两轮集中修复。
            for repair_round in range(US_LIST_REPAIR_ROUNDS):
                if not failures:
                    break
                pending = sorted(failures)
                logger.info("us list repair round %s: %s pages", repair_round + 1, len(pending))
                repair_session = direct_session(requests) if hasattr(requests, "Session") else requests
                try:
                    for page in pending:
                        request_obligation(page, repair_session)
                finally:
                    close = getattr(repair_session, "close", None)
                    if close:
                        close()

            if failures or len(pages_data) != required_pages:
                detail = "；".join(f"p{page}: {failures[page]}" for page in sorted(failures)[:5])
                raise ProviderError(
                    f"us list incomplete snapshot: {len(pages_data)}/{required_pages} pages resolved"
                    + (f"（{detail}）" if detail else "")
                )

            # 声明范围之外必须为空，防止声明过小而漏掉仍存在的后续名单。
            probe_page = required_pages + 1
            probe_declared = ""
            probe_rows: list[dict] | None = None
            for attempt in range(US_LIST_SHORT_PAGE_RETRIES + 1):
                try:
                    probe_declared, probe_rows = request_us_page(probe_page, session, deadline)
                    break
                except Exception as exc:  # noqa: BLE001 穷尽证明本身也必须可恢复
                    logger.warning(
                        "us list exhaustion probe p%s attempt %s/%s failed: %s",
                        probe_page, attempt + 1, US_LIST_SHORT_PAGE_RETRIES + 1, exc,
                    )
            if probe_rows is None:
                raise ProviderError(f"us list exhaustion probe p{probe_page} unresolved")
            if probe_declared != declared:
                raise UsSnapshotChanged(
                    f"us list declaration changed at exhaustion probe: {declared} -> {probe_declared}"
                )
            if probe_rows:
                raise ProviderError(
                    f"us list exhaustion probe p{probe_page} returned {len(probe_rows)} rows"
                )
        finally:
            close = getattr(session, "close", None)
            if close:
                close()

        raw_rows = validate_us_snapshot(
            pages_data, total, required_pages, probe_declared, probe_rows, probe_page
        )
        return map_us_snapshot(raw_rows, total, required_pages, probe_page)

    return _ak_request(_fetch, whole_timeout_s, "sina.us-list")


_akshare = AkshareProvider()
register(["stock", "fund", "bond"], _akshare)  # 行情：场内品种实时，场外基金每日净值
register_list(["stock", "fund", "bond", "us"], _akshare)  # 产品列表：股票/基金/可转债/美股（CR9-59）
# 注意这里**只注册列表**：美股的行情/K 线仍由 `openbb_provider`（yfinance）与腾讯 us 现价
# （CR9-52）承担，上面那行 `register(["stock","fund","bond"])` 刻意不加 us。
