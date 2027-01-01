"""R15/M8 离线单测：源族限速器、主备链降级、备源解析。

运行方式（无需服务在跑）：
    .venv/Scripts/python tests/test_p2_m8.py
"""

import os
import sys
import tempfile
import time

# CR10-49：`/products?type=us` 现在读持久化任务的候选；测试检查点不许落进仓库 runtime/。
os.environ["US_LIST_JOB_DIR"] = os.path.join(
    tempfile.mkdtemp(prefix="p2m8-usjob-"), "job"
)

# 脚本从 tests/ 启动时，把项目根加入 import 路径
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# CR9-14：用例名含 🔁 等非 GBK 字符，Windows GBK 控制台会 UnicodeEncodeError。
# 自带 UTF-8 输出后，跑本脚本不再需要 PYTHONIOENCODING（errors=replace 兜极端情况）。
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")


from app.providers.base import (
    BaseProvider,
    ProviderError,
    get_provider_chain,
    register,
    register_chain,
)
from app.providers.akshare_provider import _sina_symbol_exchange
from app.providers.sina_provider import _etf_symbol
from app.providers.tencent_provider import TencentProvider, _symbol
from app.utils.limiter import FamilyLimiter

results: list[tuple[str, bool, str]] = []


def check(name: str, cond, detail: str = "") -> None:
    results.append((name, bool(cond), detail))
    print(f"{'OK ' if cond else 'NG '} {name}" + (f" — {detail}" if detail and not cond else ""))


# ---------- 限速器 ----------


def test_limiter() -> None:
    lim = FamilyLimiter("t1", min_interval=0.3, burst=1, rate_per_min=100)
    check("限速器：首次直接放行", lim.acquire(timeout=1.0) is True)
    t0 = time.monotonic()
    check("限速器：突发用尽后强制最小间隔", lim.acquire(timeout=2.0) is True)
    check("限速器：间隔生效且 ≥0.25s", time.monotonic() - t0 >= 0.25,
          f"waited={time.monotonic() - t0:.3f}")

    lim2 = FamilyLimiter("t2", failure_threshold=2, cooldown_base=60.0)
    lim2.on_failure()
    check("限速器：单次失败不熔断", lim2.in_cooldown() is False)
    lim2.on_failure()
    check("限速器：连续失败 2 次进入冷却", lim2.in_cooldown() is True)
    check("限速器：冷却期 acquire 返回 False（转备源）",
          lim2.acquire(timeout=0.1) is False)
    lim2.on_success()
    check("限速器：成功后冷却解除", lim2.in_cooldown() is False)

    lim3 = FamilyLimiter("t3", min_interval=0.0, burst=100, rate_per_min=3)
    for _ in range(3):
        lim3.acquire(timeout=1.0)
    check("限速器：每分钟上限超限不硬等", lim3.acquire(timeout=0.3) is False)


def test_limiter_profile_single_source() -> None:
    """CR9-18：桶参数只有一个来源，调参不会被"首调用获胜"静默吞掉。

    旧缺陷现场：`hotspot/pipeline.py` 先 `get_limiter("eastmoney")`（无参）创建，
    `akshare_provider` 随后传的六个参数因"已存在即复用"而全部丢弃——两处取值今天
    恰好相同所以无症状，一旦按 C-5 调桶就会"改了不生效且不报错"。
    """
    import inspect

    from app.utils import limiter

    params = list(inspect.signature(limiter.get_limiter).parameters)
    check("CR9-18：get_limiter 不再有第二个参数通道（签名只剩 name）",
          params == ["name"], str(params))
    try:
        limiter.get_limiter("eastmoney", min_interval=99.0)  # type: ignore[call-arg]
        kwargs_rejected = False
    except TypeError:
        kwargs_rejected = True
    check("CR9-18🔁：传参数会被拒（调参只能改 PROFILES 一处）", kwargs_rejected)

    em = limiter.get_limiter("eastmoney")
    declared = limiter.PROFILES["eastmoney"]
    actual = {k: getattr(em, k) for k in declared}
    check("CR9-18：线上实例的六个值逐项等于 PROFILES", actual == declared, str(actual))
    check("CR9-18：两个调用点拿到同一个源族实例",
          limiter.get_limiter("eastmoney") is em)

    from app.hotspot import pipeline
    from app.providers import akshare_provider

    check("CR9-18：pipeline._EM 与 akshare.EM_LIMITER 同源同实例",
          pipeline._EM is akshare_provider.EM_LIMITER is em)

    # 🔁 反向对照：改唯一来源，新建族必须真的取到新值（证明这条链没被别处覆盖）
    fake = "__cr9_18_family"
    undeclared = "__cr9_18_undeclared"
    try:
        limiter.PROFILES[fake] = {"min_interval": 0.75, "rate_per_min": 3}
        created = limiter.get_limiter(fake)
        check("CR9-18🔁：PROFILES 改动对新建源族立即生效",
              created.min_interval == 0.75 and created.rate_per_min == 3,
              f"got={created.min_interval}/{created.rate_per_min}")
        unset = limiter.get_limiter(undeclared)
        check("CR9-18🔁：未声明的族回落到类默认值（不是别处的隐式参数）",
              unset.min_interval == FamilyLimiter("probe").min_interval)
    finally:
        limiter.PROFILES.pop(fake, None)
        limiter._LIMITERS.pop(fake, None)
        limiter._LIMITERS.pop(undeclared, None)
        check("CR9-18：临时源族已清干净（不污染其它用例）",
              fake not in limiter.PROFILES and fake not in limiter._LIMITERS)


# ---------- 桶外 akshare 的观测族（#27 第一步，10-03） ----------


def test_akshare_out_of_bucket_observation() -> None:
    """#27 第一步：桶外那条 akshare 路的**计数面**。

    红线是「OPT-3 不得动东财桶」，而 `_ak_request` 里若干处实际打的仍是 eastmoney 域名。
    补限流之前先得有次数可看 ⇒ 观测族 `akshare-obs`。C34 成对：计数长在真实调用点上
    ⇔ `observe()` 本身不改行为（不走 `acquire`、不进冷却、不与东财族同实例）⇔ 老族参数一个没动。

    ⚠️ **本组的口径在 CR9-97（#66 甲）之后收窄了一半**：原文写的是"只数数、一条都不拦"，
    而 `_ak_request` 现在**确实会拦**（`observe()` ＋ `acquire()`，参数见 PROFILES）。
    所以本组从此只证两件仍然为真的事——`observe()` 这个**方法**纯计数不拦，以及两族仍是
    不同实例／东财族参数没被挪动；"闸会不会咬、咬到什么程度"归下面那一组（`cr9_97`）。
    """
    from app.providers import akshare_provider as akp
    from app.utils import limiter

    obs = limiter.get_limiter("akshare-obs")
    em = limiter.get_limiter("eastmoney")
    check("#27：观测族与东财族是两个不同实例（共用＝把「不占东财桶」悄悄改掉）",
          obs is not em and akp.AK_OBS_LIMITER is obs and akp.EM_LIMITER is em,
          f"{id(obs)}/{id(em)}")
    declared = limiter.PROFILES["akshare-obs"]
    check("#27：观测族参数逐项等于 PROFILES（调参仍只有一个来源，CR9-18 同条纪律）",
          {k: getattr(obs, k) for k in declared} == declared, str(obs.state()))

    before = obs.state()
    probe = "__cr9_27_probe"
    for _ in range(200):
        obs.observe(probe)
    st = obs.state()
    check("#27：observe 只加 seen，granted/denied 一个都不动（没走 acquire ⇒ 不可能拦）",
          st["granted"] == before["granted"] and st["denied"] == before["denied"]
          and obs._seen.get(probe) == 200, str(st))
    check("🔁 #27：连记 200 次之后观测族仍不进冷却（纯计数，不产生任何拒绝路径）",
          obs.in_cooldown() is False and obs.cooldown_remaining() == 0.0, str(st))
    em_declared = limiter.PROFILES["eastmoney"]
    check("🔁 #27：东财族六个参数逐项仍等于 PROFILES（新族没挪动真桶）",
          {k: getattr(em, k) for k in em_declared} == em_declared, str(em.state()))

    # 计数真的装在调用点上：本地 lambda ⇒ 零出网，但走的是生产那条 `_ak_request`
    name = "ak.__cr9_27_callsite"
    seen_before = akp.AK_OBS_LIMITER.state()["seenTotal"]
    got = akp._ak_request(lambda: "ok", 5.0, name)
    st2 = akp.AK_OBS_LIMITER.state()
    check("#27：`_ak_request` 记了一笔且返回值原样通过（CR9-97 之后它还 `acquire`，"
          "但成功路径的返回值与逐函数计数都不变）",
          got == "ok" and st2["seenTotal"] == seen_before + 1
          and akp.AK_OBS_LIMITER._seen.get(name) == 1, str(st2))
    try:
        akp._ak_request(lambda: (_ for _ in ()).throw(RuntimeError("boom")), 5.0, f"{name}-fail")
        raised = False
    except akp.ProviderError:
        raised = True
    check("🔁 #27：上游抛错仍按原样变 ProviderError（观测位没把它吞成成功）", raised, "")

    names = [s["name"] for s in limiter.snapshot_all()]
    check("#27：/health 的读数面按字典序带出两族（纯观测也得一条 curl 读得到）",
          names == sorted(names) and "eastmoney" in names and "akshare-obs" in names, str(names))

    for k in (probe, name, f"{name}-fail"):
        obs._seen.pop(k, None)
    check("#27：探针样本已清（观测位不得把自己的计数留在别人读到的地方）",
          probe not in obs.state()["seen"] and name not in obs.state()["seen"], str(obs.state()))


# ---------- CR9-97（#66 甲）：`akshare-obs` 从"只数数"变成真闸 ----------


def test_akshare_family_gate_cr9_97() -> None:
    """#66 甲：数值已定（7 日窗 `seenTotal` 42／其中打东财域名 22 次）⇒ 调用点从 `observe()`
    升成 `observe()`＋`acquire()`。四件事必须一起证，缺一件这枚闸就是装饰品：

    ① 它**会咬**（构造一个必然等不到的额度 ⇒ 拒绝＋ProviderError）；
    ② 🔁 按 PROFILES 那套真参数**日常咬不到**（同一形放宽后两发都过 ⇒ ①不是恒真桩）；
    ③ 上闸**没丢掉逐函数维度**（`seen[name]` 仍在涨——东财族 `seen` 恒空、47 发只能归因到
      "量级"就是先例，不许在这一步重演）；
    ④ 不连坐＋不动东财桶：这一族**没有熔断**（连续失败后仍能拿到额度），且整组跑完
      `eastmoney` 的 granted/denied 一个都没变。
    """
    from app.providers import akshare_provider as akp
    from app.utils import limiter

    obs = limiter.get_limiter("akshare-obs")
    em = limiter.get_limiter("eastmoney")
    declared = limiter.PROFILES["akshare-obs"]
    check("CR9-97：PROFILES 里这一族已是真参数（三个速率位不再是「写了也不生效」的极大值）",
          declared["min_interval"] == 1.0 and declared["burst"] == 4
          and declared["rate_per_min"] == 30 and declared["failure_threshold"] > 10**6
          and declared["cooldown_max"] == 0.0, str(declared))
    check("CR9-97：参数逐项等于实例上的值（调参仍只有 PROFILES 一处，CR9-18 同条纪律）",
          {k: getattr(obs, k) for k in declared} == declared, str(obs.state()))
    check("CR9-97：取额度的等待上限＝5s，不是 `acquire()` 的默认 20s（BFF 预算＝`QUOTE_TIMEOUT_MS` 30s；#63 那次抬之前写的 15s 已作废）",
          akp.AK_ACQUIRE_TIMEOUT_S == 5.0, str(akp.AK_ACQUIRE_TIMEOUT_S))

    name = "ak.__cr9_97_gate"
    saved = (obs.min_interval, obs.burst, obs.rate_per_min, akp.AK_ACQUIRE_TIMEOUT_S)
    seen0 = obs.state()["seenTotal"]
    em0 = em.state()
    try:
        # ① 会咬：min_interval 抬到 5s、突发容量收到 0、等待上限压到 0.05s ⇒ 第二发必等不到。
        #    滑窗与"上一发时刻"要先清：上一组 #27 真调过两次 `_ak_request`，留着它们的话
        #    `burst=0` 会让**第一发**就被判超突发 ⇒ 红在错的地方（10-13 23:5x 首跑实测）。
        obs._recent.clear()
        obs._last_ts = 0.0
        obs.min_interval, obs.burst, obs.rate_per_min = 5.0, 0, 10**9
        akp.AK_ACQUIRE_TIMEOUT_S = 0.05
        denied0 = obs.state()["denied"]
        first = akp._ak_request(lambda: "ok", 5.0, name)
        try:
            akp._ak_request(lambda: "ok", 5.0, name)
            raised = None
        except akp.ProviderError as e:
            raised = str(e)
        st = obs.state()
        check("CR9-97①：撞到闸 ⇒ 第二发被拒并抛 ProviderError，文案点名是**本族的闸**不是东财冷却",
              first == "ok" and raised is not None and "rate-limited" in raised
              and "akshare family gate" in raised, str(raised))
        check("CR9-97①：拒绝在读数面留痕（denied +1）⇒ 撞闸这件事一条 curl 就读得到，不靠日志",
              st["denied"] == denied0 + 1, f'{denied0} → {st["denied"]}')
        check("CR9-97③：上闸之后 `seen[name]` 仍逐函数在记，**被拒那一发也记**（谁在撞闸答得出）",
              obs._seen.get(name) == 2 and obs.state()["seenTotal"] == seen0 + 2,
              f'seen={obs._seen.get(name)} delta={obs.state()["seenTotal"] - seen0}')
        em1 = em.state()
        check("CR9-97④：整组跑完东财桶 granted/denied 一个都没动（红线：两族仍是两个实例）",
              (em1["granted"], em1["denied"]) == (em0["granted"], em0["denied"]),
              f'{(em0["granted"], em0["denied"])} → {(em1["granted"], em1["denied"])}')
    finally:
        obs.min_interval, obs.burst, obs.rate_per_min = saved[0], saved[1], saved[2]
        akp.AK_ACQUIRE_TIMEOUT_S = saved[3]
        obs._recent.clear()

    # ②🔁 真参数下同一形（连打两发）都过 ⇒ 上面那枚红不是恒真桩；burst=4 的突发容量内
    #    豁免 min_interval，所以"日常那 3–4 发一次都不等"这句是跑出来的、不是算出来的
    loose = f"{name}-loose"
    got = [akp._ak_request(lambda: "ok", 5.0, loose) for _ in range(2)]
    check("CR9-97②🔁：按真参数连打两发都通过、且不进冷却（日常量级咬不到 ⇒ 闸只治 runaway）",
          got == ["ok", "ok"] and obs.in_cooldown() is False and obs.state()["cooldown"] == 0.0,
          str(got))

    # ④ 不连坐：连失败 5 次也不进冷却，下一发照样放行
    fail_name = f"{name}-fail"
    fails = 0
    for _ in range(5):
        try:
            akp._ak_request(lambda: (_ for _ in ()).throw(RuntimeError("boom")), 5.0, fail_name)
        except akp.ProviderError:
            fails += 1
    after = obs.state()
    through = akp._ak_request(lambda: "still-through", 5.0, fail_name)
    check("CR9-97④：连失败 5 次也不进冷却、下一发照样放行（`failure_threshold` 刻意不设＝不连坐，"
          "CR7-7 那条「stock 熔断连坐 hk」的教训）",
          fails == 5 and obs.in_cooldown() is False and after["cooldown"] == 0.0
          and through == "still-through", f"fails={fails} cooldown={after['cooldown']}")

    for k in (name, loose, fail_name):
        obs._seen.pop(k, None)
    obs._recent.clear()
    check("CR9-97：探针样本已清（不许把自己的计数留在别人读到的地方）",
          not any(str(k).startswith("ak.__cr9_97") for k in obs._seen), str(sorted(obs._seen)))


# ---------- 列表来源元信息（CR9-31） ----------


def test_list_products_meta() -> None:
    """列表类内部主备切换必须声明来源，否则降级对消费侧不可见（R16）。

    实证（09-27）：东财冷却时 `/products?type=bond` 返回 327 只，响应里只有
    type/count/products——与"上游真只有 327 只"长得一模一样，web 侧缩水保护
    只能写"疑似"。现在 provider 用 `(items, meta)` 形态自己说清楚。
    """
    import akshare as ak
    import pandas as pd

    import app.providers.akshare_provider as akp
    from app.providers.base import ProviderError, list_products_with_meta

    orig = {n: getattr(ak, n) for n in ("bond_zh_cov", "bond_zh_hs_cov_spot")}
    orig_limiter = (akp.EM_LIMITER.acquire, akp.EM_LIMITER.on_success, akp.EM_LIMITER.on_failure)
    akp.EM_LIMITER.acquire = lambda *a, **k: True  # type: ignore[assignment]
    akp.EM_LIMITER.on_success = lambda: None  # type: ignore[assignment]
    akp.EM_LIMITER.on_failure = lambda: None  # type: ignore[assignment]

    em_df = pd.DataFrame(
        {"债券代码": ["113050", "123285"], "债券简称": ["N价值", "润禾转02"]}
    )
    sina_df = pd.DataFrame({"symbol": ["sh113050", "sz123285"], "name": ["价值转债", "润禾转债"]})

    class _Plain:  # 默认契约：只回 list，不带元信息
        source = "plain-src"

        def list_products(self, type_: str):
            return [{"code": "00700"}]

    try:
        items, meta = list_products_with_meta(_Plain(), "hk")
        check("CR9-31：裸 list 契约不变，meta 回落 provider.source",
              items == [{"code": "00700"}] and meta == {"source": "plain-src"}, str(meta))

        # ① 主源（东财）成功 → 声明 akshare，且不得带 degraded 标记
        ak.bond_zh_cov = lambda: em_df
        ak.bond_zh_hs_cov_spot = lambda: sina_df
        items, meta = list_products_with_meta(akp._akshare, "bond")
        check("CR9-31：东财主源 count 与 schema 不变",
              len(items) == 2 and items[0]["type"] == "bond" and "可转债" in items[0]["tags"],
              str(items[:1]))
        check("CR9-31：主源不谎称降级",
              meta.get("source") == "akshare" and "degraded" not in meta, str(meta))

        # ② 主源失败 → 备源必须自报来源 + degraded + note（含本次条数与原始错误）
        def _boom():
            raise RuntimeError("bond_zh_cov timeout")

        ak.bond_zh_cov = _boom
        items, meta = list_products_with_meta(akp._akshare, "bond")
        note = meta.get("note") or ""
        check("CR9-31🔁：备源来自 320 只快照（2 条样例）", len(items) == 2, str(items[:1]))
        check("CR9-31🔁：备源显式声明 source/degraded",
              meta.get("source") == "sina-bond-cov-spot" and meta.get("degraded") is True,
              str(meta))
        check("CR9-31🔁：note 说得出降级原因原文与本次覆盖面",
              "bond_zh_cov timeout" in note and "本次 2 只" in note and "cov_spot" in note,
              note[:200])
        check("CR9-31🔁：备源 exchange 仍按新浪前缀解析（CR-17 口径未破）",
              [x["exchange"] for x in items] == ["SH", "SZ"], str(items))

        # ③ 两源皆空 → 仍按原契约抛 ProviderError（不静默返回空列表）
        ak.bond_zh_hs_cov_spot = lambda: pd.DataFrame({"symbol": [], "name": []})
        try:
            list_products_with_meta(akp._akshare, "bond")
            check("CR9-31🔁：两源皆空仍抛 ProviderError", False, "没抛错")
        except ProviderError as e:
            check("CR9-31🔁：两源皆空仍抛 ProviderError", "empty from all sources" in str(e), str(e))
    finally:
        for n, f in orig.items():
            setattr(ak, n, f)
        akp.EM_LIMITER.acquire, akp.EM_LIMITER.on_success, akp.EM_LIMITER.on_failure = orig_limiter


# ---------- `/products` 端点的 meta 透传（CR9-68／#40 丙） ----------


def test_products_endpoint_passthrough_meta() -> None:
    """provider 声明的那四个键，必须**整包**走出 HTTP 边界——这一跳此前零断言。

    为什么单开一组（10-06 断言强度审计登记的 #40 (c)）：`intentionalSubset` 等四个键此前被断的
    两处（`test_cr9_59_us_list.py` 那条 `#35／CR9-63`、本文件 `乙③🔁` 那条『不带有意子集声明』）**都停在 provider／
    `list_products_with_meta` 那一层**，而 `app/main.py` 用 `**meta` 把它们透传出去那一跳，
    只有 ③／⑤ 真网窗口才读得到。⇒ 将来谁把 meta 收成白名单（`{"source": meta.get(...)}`），
    ①② 都静默，而后果正是 CR9-63 要防的那件事＝**us 永远停在旧名单**（web 读不到声明 ⇒
    缩水闸每一天都挡回同一份名单）。同族的 `/quotes` 已由 CR9-67 补了三句真调用，这一条补齐。

    零出网：`list_products_with_meta` 整个换成假对象，只断端点自己那一跳。
    """
    import app.main as m
    import app.us_list_job as usj
    from app.providers.base import ProviderError

    items = [{"code": "AAPL"}, {"code": "NVDA"}]
    orig = m.list_products_with_meta
    sid = "unit-test-us-candidate"
    try:
        # ① 四键齐的一轮（＝us 那种"有意子集"的真实形状）。
        # CR10-49：us 不再走 `list_products_with_meta`，改由持久化任务的候选直接供数；
        # 这里种一份 candidate_ready，端点必须把候选里的声明**整包**透传出去。
        usj._write_json(
            usj._candidate_path(sid),
            {
                "snapshotId": sid,
                "products": items,
                "count": len(items),
                "source": "sina-us-list",
                "degraded": True,
                "note": "只取前排 1 页",
                "intentionalSubset": True,
                "acquisitionComplete": True,
                "declaredCount": len(items),
                "acquiredCount": len(items),
            },
        )
        usj._save_state(
            {**usj._default_state(), "state": "candidate_ready", "snapshotId": sid}
        )
        body = m.products(type="us")
        check("CR9-68：四个 meta 键逐项在响应体里，且值与 provider 给的一字不差",
              body.get("source") == "sina-us-list" and body.get("degraded") is True
              and body.get("note") == "只取前排 1 页" and body.get("intentionalSubset") is True,
              str(body)[:200])
        check("CR9-68：既有三键形态不变（加键不是换契约，`count` 仍是 `len(items)`）",
              body.get("type") == "us" and body.get("count") == 2 and body.get("products") == items,
              str(body)[:160])
        check("CR10-49：us 候选的 snapshotId 透传到 HTTP 边界（发布幂等键）",
              body.get("snapshotId") == sid and body.get("acquisitionComplete") is True,
              str(body)[:200])

        # ② 🔁 主源态：provider **不给** degraded/note ⇒ 端点也不许凭空造出来
        m.list_products_with_meta = lambda provider, type_: (  # type: ignore[assignment]
            items, {"source": "akshare"}
        )
        body2 = m.products(type="stock")
        check("CR9-68🔁：provider 没声明降级 ⇒ `degraded`/`note`/`intentionalSubset` 不许被造出来",
              "degraded" not in body2 and "note" not in body2 and "intentionalSubset" not in body2,
              str(sorted(body2))[:200])

        # ③ 🔁 显式的假值与 None 必须原样出去：`if v` 那种"过滤空值"的写法会吃掉它们，
        #    而 web 侧读的正是 `degraded === true`／`snapshotAt ?? updatedAt` 这类"假也要在"的判据
        m.list_products_with_meta = lambda provider, type_: (  # type: ignore[assignment]
            items,
            {"source": "akshare", "degraded": False, "note": None, "intentionalSubset": False},
        )
        body3 = m.products(type="bond")
        check("CR9-68🔁：`degraded=False`／`note=None`／`intentionalSubset=False` 三个显式假值原样透传"
              "（键必须在，不能被「空值过滤」顺手删掉）",
              body3.get("degraded") is False and "note" in body3 and body3.get("note") is None
              and body3.get("intentionalSubset") is False, str(sorted(body3))[:200])

        # ④ 既有的两道映射仍在透传之前生效（未注册类型 400／上游失败 502）
        from fastapi import HTTPException

        try:
            m.products(type="bogus")
            check("CR9-68🔁：未注册类型仍 400（白名单闸在取数与透传之前）", False, "没抛 HTTPException")
        except HTTPException as e:
            check("CR9-68🔁：未注册类型仍 400（白名单闸在取数与透传之前）",
                  e.status_code == 400, str(e.status_code))
        m.list_products_with_meta = lambda provider, type_: (_ for _ in ()).throw(  # type: ignore[assignment]
            ProviderError("empty from all sources")
        )
        try:
            m.products(type="fund")
            check("CR9-68🔁：上游 ProviderError 仍映射 502（不是带着半包 meta 返回 200）", False, "没抛")
        except HTTPException as e:
            check("CR9-68🔁：上游 ProviderError 仍映射 502（不是带着半包 meta 返回 200）",
                  e.status_code == 502, str(e.status_code))
    finally:
        m.list_products_with_meta = orig  # type: ignore[assignment]
        usj._save_state({**usj._default_state(), "state": "idle"})


# ---------- #41 甲（CR9-69）：计数落盘 ----------


def test_limiter_counters_survive_a_restart() -> None:
    """源族计数从此**跨重启**可读（主人 10-06 的字＝「#41 走甲」）。

    为什么这一组必须存在（待拍板 #41 的实体）：`FamilyLimiter` 的 `_granted/_denied/_seen`
    住在实例字段里、族实例住在模块作用域 ⇒ 每次重启归零，10-06 实测字面 `seenTotal=2`
    而历次读数 `11→10→47→2` 非单调。#27 第二步（真给桶外那五处补限流）的立项依据原文是
    "拿一周真实计数定数值"——不落盘，"一周"永远攒不出来，那条决定会一直悬着。

    落法照 `backups/state.json`／`hotspot-state.json` 那一族：按北京日分桶、先 `.tmp` 再
    `os.replace`、写不进只 `log.warning`、留存 30 天。**测的是三件独立的事**：
    ① 数进得去（且观测族不虚增额度）；② 重启是**相加**而不是覆盖（这条才是本刀的存在理由）；
    ③ 观测不得拖垮取额度（CR9-45 同族）。

    零出网、零碰仓库目录：`LIMITER_STATE_FILE` 指到系统临时目录，临时族名用
    `cr9-69-tmp*`，`finally` 里从注册表摘掉——不许把测试产物留在别人的读数面上。
    """
    import json
    import shutil
    import tempfile
    from datetime import date, timedelta

    import app.utils.limiter as lim

    tmpdir = tempfile.mkdtemp()
    path = os.path.join(tmpdir, "limiter-state.json")
    prev_env = os.environ.get("LIMITER_STATE_FILE")
    os.environ["LIMITER_STATE_FILE"] = path
    FAMILY = "cr9-69-tmp"
    GHOST = "cr9-69-ghost"  # 只存在于盘上、本进程没有实例的那一族
    today = lim.beijing_today()

    def fresh(name: str) -> lim.FamilyLimiter:
        """换一个新实例顶掉注册表里那一族＝离线模拟"重启后从 0 开始数"。"""
        inst = lim.FamilyLimiter(name, failure_threshold=10**9)
        with lim._REGISTRY_LOCK:
            lim._LIMITERS[name] = inst
        return inst

    def bucket() -> dict:
        return ((lim.read_state() or {}).get("days") or {}).get(today, {}).get(FAMILY, {})

    try:
        # ① 一条观测进得去，且观测族不虚增额度
        a = fresh(FAMILY)
        a.observe("ak.foo")
        wrote = lim.flush(force=True)
        check("CR9-69：一条 observe 落进「今天」那一格，而 granted/denied 恒 0（观测族不虚增额度）",
              wrote is True and bucket().get("seenTotal") == 1
              and bucket().get("granted") == 0 and bucket().get("denied") == 0,
              str(lim.read_state())[:220])

        # ①b 游标推进：没有新增就别再写
        snapshot = json.dumps(lim.read_state(), sort_keys=True, ensure_ascii=False)
        again = lim.flush(force=True)
        check("CR9-69🔁：同一批增量不会被并两次（第二次 flush 返回 False 且盘上那份一字未变）",
              again is False and json.dumps(lim.read_state(), sort_keys=True, ensure_ascii=False) == snapshot,
              str(bucket())[:180])

        # ①c 取额度那条路同样落盘
        a.acquire(timeout=0.5)
        lim.flush(force=True)
        check("CR9-69：acquire 的 granted 同样进账（不是只有观测族被持久化）",
              bucket().get("granted") == 1, str(bucket())[:180])

        # ② 重启＝相加，不是覆盖（本刀的存在理由）
        b = fresh(FAMILY)
        b.observe("ak.bar")
        lim.flush(force=True)
        after_restart = bucket()
        check("CR9-69🔁：换新实例（重启近似）之后，「今天」那份是**相加**不是覆盖："
              "seenTotal=2、granted 仍是上一进程那 1",
              after_restart.get("seenTotal") == 2 and after_restart.get("granted") == 1
              and set(after_restart.get("seen", {})) == {"ak.foo", "ak.bar"},
              str(after_restart)[:220])

        # ②b 读数面＝盘上那份 ＋ 本进程未落盘的那半（只回落盘上会读少）
        b.observe("ak.baz")
        view = lim.durable_today()
        check("CR9-69：`durable_today()` 把未落盘的增量也并进读数（读「今天多少次」不能读少）",
              view["families"][FAMILY]["seenTotal"] == 3 and view["fromDisk"] is False,
              str(view)[:220])
        lim.flush(force=True)
        view2 = lim.durable_today()
        check("CR9-69🔁：落盘之后同一位数不变，而 `fromDisk` 翻成 True（这些数不再由本进程贡献）",
              view2["families"][FAMILY]["seenTotal"] == 3 and view2["fromDisk"] is True,
              str(view2)[:220])

        # ②c 留存上限 30 天
        origin = date.fromisoformat(today)
        stale = {
            (origin - timedelta(days=n)).isoformat(): {GHOST: {"granted": 1, "denied": 0, "seenTotal": 0, "seen": {}}}
            for n in range(1, 36)
        }
        stale[today] = {GHOST: {"granted": 0, "denied": 0, "seenTotal": 0, "seen": {}}}
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"day": today, "days": stale}, f, ensure_ascii=False)
        b.observe("ak.qux")
        lim.flush(force=True)
        kept = sorted(((lim.read_state() or {}).get("days") or {}).keys())
        check("CR9-69🔁：只留最近 30 天（与备份那条同一口径），最旧那几天被轮换掉而今天还在",
              len(kept) == 30 and today in kept and "2026-09-01" not in kept, str(kept)[:220])

        # ③ 观测不得拖垮取额度（CR9-45 同族）：写不进只 warning
        blocker = os.path.join(tmpdir, "blocker")
        with open(blocker, "w", encoding="utf-8") as f:
            f.write("占位：blocker 是个文件，它下面的目录建不出来")
        os.environ["LIMITER_STATE_FILE"] = os.path.join(blocker, "sub", "limiter-state.json")
        b.observe("ak.while-unwritable")
        acquired = b.acquire(timeout=0.5)
        failed_flush = lim.flush(force=True)
        check("CR9-69🔁：写不进 ⇒ flush 返回 False、`flushFailures` 递增，而 acquire/observe 的行为一个字没变",
              failed_flush is False and acquired is True
              and lim.durable_today()["flushFailures"] >= 1,
              f"flush={failed_flush} acquired={acquired}")

        # ③b 没有增量时连文件都不创建（不冒充"这个进程写过盘"）
        os.environ["LIMITER_STATE_FILE"] = path
        lim.flush(force=True)  # 先把上面那次没写成的增量并掉
        # 删文件这一步要容错：如果落盘本身是坏的（＝钻 #41 那种回退），文件根本不存在，
        # 那时必须让下面的断言给出精确红，而不是让套件崩在 FileNotFoundError 上（C34 演练口径）
        try:
            os.remove(path)
        except FileNotFoundError:
            pass
        check("CR9-69🔁：一条都没新增 ⇒ 返回 False 且**不把文件创建出来**（mtime 不许说谎）",
              lim.flush(force=True) is False and not os.path.exists(path), "写了文件")

        # ④ 坏文件一律当"没有"，非数值当 0（健康检查不 500）
        with open(path, "w", encoding="utf-8") as f:
            f.write("{ 半截的 JSON")
        check("CR9-69：半截 JSON ⇒ read_state 给 None、durable_today 不抛（观测位不能让 /health 500）",
              lim.read_state() is None and isinstance(lim.durable_today(), dict), "corrupt")
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"day": today, "days": {today: {GHOST: {
                "granted": "abc", "denied": None, "seenTotal": [], "seen": "坏形状"}}}}, f)
        ghost = lim.durable_today()["families"].get(GHOST, {})
        check("CR9-69🔁：盘上被手改过的非数值一律读成 0（不是把「abc」原样交给 curl 那一侧的读者）",
              ghost.get("granted") == 0 and ghost.get("denied") == 0
              and ghost.get("seenTotal") == 0 and ghost.get("seen") == {}, str(ghost)[:180])
    finally:
        with lim._REGISTRY_LOCK:
            for name in (FAMILY, GHOST):
                lim._LIMITERS.pop(name, None)
        if prev_env is None:
            os.environ.pop("LIMITER_STATE_FILE", None)
        else:
            os.environ["LIMITER_STATE_FILE"] = prev_env
        shutil.rmtree(tmpdir, ignore_errors=True)


def test_limiter_flush_failure_retries_without_losing_delta() -> None:
    """os.replace 失败不得推进游标：重试仍落盘、写盘期间新增留给下一发、盘上/读数一致不双计。"""
    import shutil

    import app.utils.limiter as lim

    tmpdir = tempfile.mkdtemp()
    path = os.path.join(tmpdir, "limiter-state.json")
    prev_env = os.environ.get("LIMITER_STATE_FILE")
    FAMILY = "cr9-69-flush-retry"
    today = lim.beijing_today()
    inst = lim.FamilyLimiter(FAMILY, failure_threshold=10**9)
    real_os = lim.os
    hook_state = {"on_replace": None}

    class FlakyOs:
        def __getattr__(self, name):
            return getattr(real_os, name)

        def replace(self, src, dst):
            if hook_state["on_replace"] is not None:
                hook_state["on_replace"]()
            return real_os.replace(src, dst)

    flaky_os = FlakyOs()

    def bump(granted: int = 0, denied: int = 0, seen: dict | None = None) -> None:
        with inst._lock:
            inst._granted += granted
            inst._denied += denied
            for k, v in (seen or {}).items():
                inst._seen[k] = inst._seen.get(k, 0) + v

    def bucket() -> dict:
        return ((lim.read_state() or {}).get("days") or {}).get(today, {}).get(FAMILY, {})

    try:
        os.environ["LIMITER_STATE_FILE"] = path
        # 先收掉前序用例可能遗留的未落盘增量，并清空临时文件，让本用例只观察自己这一族。
        lim.flush(force=True)
        try:
            os.remove(path)
        except FileNotFoundError:
            pass
        base_failures = lim._flush_failures
        lim.os = flaky_os
        with lim._REGISTRY_LOCK:
            lim._LIMITERS[FAMILY] = inst
        bump(granted=2, denied=1, seen={"ak.before": 3})

        def fail_once() -> None:
            bump(granted=1, denied=1, seen={"ak.during-fail": 2})
            raise OSError("injected os.replace failure")

        hook_state["on_replace"] = fail_once
        failed = lim.flush(force=True)
        view_failed = lim.durable_today()
        fam_failed = view_failed["families"].get(FAMILY, {})
        check(
            "CR9-69🔁：os.replace 失败 ⇒ flush False、不留临时文件、不推进游标（盘上无文件而读数仍含全部增量，含写盘期间新增）",
            failed is False and not os.path.exists(path) and not os.path.exists(path + ".tmp")
            and lim._flush_failures == base_failures + 1
            and fam_failed.get("granted") == 3 and fam_failed.get("denied") == 2
            and fam_failed.get("seenTotal") == 5
            and fam_failed.get("seen") == {"ak.before": 3, "ak.during-fail": 2}
            and view_failed.get("fromDisk") is False,
            f"failed={failed} view={view_failed} fam={fam_failed}",
        )

        def bump_during_retry() -> None:
            bump(granted=4, seen={"ak.during-ok": 1})

        hook_state["on_replace"] = bump_during_retry
        retried = lim.flush(force=True)
        disk_after_retry = bucket()
        view_retry = lim.durable_today()
        fam_retry = view_retry["families"].get(FAMILY, {})
        check(
            "CR9-69🔁：失败后重试成功 ⇒ 上一发快照原样落盘（失败期间新增也在内），写盘期间新增只留在内存等下一发",
            retried is True
            and disk_after_retry.get("granted") == 3
            and disk_after_retry.get("denied") == 2
            and disk_after_retry.get("seenTotal") == 5
            and disk_after_retry.get("seen") == {"ak.before": 3, "ak.during-fail": 2}
            and inst.outstanding() == {"granted": 4, "denied": 0, "seen": {"ak.during-ok": 1}}
            and fam_retry.get("granted") == 7 and fam_retry.get("denied") == 2
            and fam_retry.get("seenTotal") == 6
            and view_retry.get("fromDisk") is False,
            f"retried={retried} disk={disk_after_retry} out={inst.outstanding()} fam={fam_retry}",
        )

        hook_state["on_replace"] = None
        third = lim.flush(force=True)
        disk_third = bucket()
        view_third = lim.durable_today()
        fam_third = view_third["families"].get(FAMILY, {})
        out_after_third = inst.outstanding()
        fourth = lim.flush(force=True)
        check(
            "CR9-69🔁：提交游标后下一发只并写盘期间新增；盘上/读数一致、不双计，且此后无增量不写盘",
            third is True
            and disk_third.get("granted") == 7 and disk_third.get("denied") == 2
            and disk_third.get("seenTotal") == 6
            and disk_third.get("seen") == {"ak.before": 3, "ak.during-fail": 2, "ak.during-ok": 1}
            and out_after_third == {"granted": 0, "denied": 0, "seen": {}}
            and fam_third.get("granted") == 7 and fam_third.get("denied") == 2
            and fam_third.get("seenTotal") == 6
            and fam_third.get("seen") == {"ak.before": 3, "ak.during-fail": 2, "ak.during-ok": 1}
            and view_third.get("fromDisk") is True and fourth is False,
            f"third={third} fourth={fourth} disk={disk_third} out={out_after_third} fam={fam_third}",
        )
    finally:
        hook_state["on_replace"] = None
        lim.os = real_os
        with lim._REGISTRY_LOCK:
            lim._LIMITERS.pop(FAMILY, None)
        if prev_env is None:
            os.environ.pop("LIMITER_STATE_FILE", None)
        else:
            os.environ["LIMITER_STATE_FILE"] = prev_env
        shutil.rmtree(tmpdir, ignore_errors=True)


# ---------- #41 甲（CR9-69）的接线：落盘是不是**事件自己**触发的 ----------


def test_limiter_dumps_from_the_event_path() -> None:
    """#40 那把尺第一次量到**我自己新写的刀**（10-06 19:4x 钻 #41 时抓到）。

    上面那一组 11 条**从头到尾都在手调 `lim.flush(force=True)`**——它证明的是"`flush()` 写得对"，
    证明不了"`observe()`/`acquire()` 会去叫它"。实测：把 `_maybe_dump()` 整行摘掉，
    那 123/123 **一条不红**，与 #40 (a)(b) 完全同形（生产那一步没人从调用点读）。

    这一组只走事件路径：`observe()`／`acquire()` 之后**一次都不碰 flush**，看盘上有没有东西。
    节流常数在这里是**被测试自己设定**的输入（设完恢复），不是被断言读的那个数——
    与"演练不许改用例当输入读的常数"同族，区别在于这里改它是为了让"接线"单独可见，
    而断言读的是**文件内容**。
    """
    import shutil
    import tempfile

    import app.utils.limiter as lim

    tmpdir = tempfile.mkdtemp()
    path = os.path.join(tmpdir, "wiring.json")
    prev_env = os.environ.get("LIMITER_STATE_FILE")
    prev_interval = lim.FLUSH_MIN_INTERVAL_S
    os.environ["LIMITER_STATE_FILE"] = path
    FAMILY = "cr9-69-wiring"
    today = lim.beijing_today()

    def fam() -> dict:
        return ((lim.read_state() or {}).get("days") or {}).get(today, {}).get(FAMILY, {})

    try:
        lim.FLUSH_MIN_INTERVAL_S = 0.0  # 把节流放到最松，好让"有没有接线"单独可见
        inst = lim.FamilyLimiter(FAMILY, failure_threshold=10**9)
        with lim._REGISTRY_LOCK:
            lim._LIMITERS[FAMILY] = inst

        inst.observe("ak.from-observe")
        check("CR9-69：`observe()` 自己就把数落盘（这一条**没有**调 flush）",
              fam().get("seenTotal") == 1, str(lim.read_state())[:200])
        inst.acquire(timeout=0.5)
        check("CR9-69：`acquire()` 同样自己落盘——没有这条接线，「一周计数」永远攒不起来",
              fam().get("granted", 0) >= 1, str(fam())[:200])

        # 🔁 接线 ≠ 每出一条都动文件：把间隔抬回去 ⇒ 这一条留在内存里，等下一次 flush
        lim.FLUSH_MIN_INTERVAL_S = 10**6
        try:
            os.remove(path)
        except FileNotFoundError:
            pass  # 落盘坏的那一档，让下面两条断言去红，别让套件崩在这里
        inst.observe("ak.throttled")
        check("CR9-69🔁：节流档下事件不再动文件（「最多一分钟写一次」这句话的可判别形式）",
              not os.path.exists(path), "节流档下仍然写了盘")
        check("CR9-69：内存那份 `state()` 与盘上那份是两件事——内存永远即时（观测不改变行为）",
              inst.state()["seenTotal"] == 2 and not os.path.exists(path), str(inst.state())[:160])
    finally:
        lim.FLUSH_MIN_INTERVAL_S = prev_interval
        with lim._REGISTRY_LOCK:
            lim._LIMITERS.pop(FAMILY, None)
        if prev_env is None:
            os.environ.pop("LIMITER_STATE_FILE", None)
        else:
            os.environ["LIMITER_STATE_FILE"] = prev_env
        shutil.rmtree(tmpdir, ignore_errors=True)


# ---------- A 股名单名字清洗（#25 乙口径②） ----------


def test_stock_name_status_prefix() -> None:
    """交易状态前缀不是名字的一部分（10-03 主人拍板 #25 乙口径②）。

    东财 `f14` 在除息日同样带 `XD`，新浪 `hs_a` 带得更频繁；而 `Product.name` 是
    整表覆盖写入的 ⇒ 不洗的话同一个代码的库内权威名会随"这一批由哪家上游供数"来回变，
    搜索/详情页跟着抖。更糟的是 `name` 还喂 `_pinyin_pair()` ⇒ 拼音串会变成
    `XDanhuifeng`（实测值），前缀字母被拼进检索键与 FTS。
    刻意**不剥** `ST`/`*ST`：CR8-8 的既有口径是"只滤退市，ST/*ST 与北交所保留"
    （主人 09-30 定的字，`web/lib/hotspots.ts`）。
    """
    import app.providers.akshare_provider as akp

    strip = akp.strip_status_prefix
    check(
        "乙②：XD/DR/XR/N/C 五种状态前缀剥掉",
        [strip(x) for x in ("XD安徽凤", "DR贵州茅台", "XR中国平安", "N英诺", "C英诺")]
        == ["安徽凤", "贵州茅台", "中国平安", "英诺", "英诺"],
    )
    check("乙②🔁：ST/*ST 刻意不剥（CR8-8 保留口径不被踩）",
          strip("*ST华融") == "*ST华融" and strip("ST必康") == "ST必康")
    check("乙②🔁：「退市」原样保留 ⇒ 仍被 CR8-8 的 includes('退市') 滤掉",
          strip("退市金钰") == "退市金钰" and "退市" in strip("退市金钰"))
    check("乙②🔁：不误啃拉丁真名／不整条清空",
          strip("TCL科技") == "TCL科技" and strip("XD") == "XD" and strip("") == "")
    check("乙②：幂等（已是干净名再过一次不变）",
          strip(strip("XD安徽凤")) == "安徽凤")

    # 端到端：东财主路径的产出面（零出网——直接喂 stub 的东财响应）
    payload = {
        "data": {
            "total": 4,
            "diff": [
                {"f12": "920000", "f14": "XD安徽凤"},   # 新浪探针里的字面样本（bj 前缀）
                {"f12": "600086", "f14": "退市金钰"},
                {"f12": "000016", "f14": "*ST华融"},
                {"f12": "301399", "f14": "N英诺"},
            ],
        }
    }
    orig_get = akp._em_get
    akp._em_get = lambda path, params: payload  # type: ignore[assignment]
    try:
        items = akp._akshare._list_stocks_em()
        check("乙②🔁：入库名是洗过的权威名，行序与条数不变",
              [x["name"] for x in items] == ["安徽凤", "退市金钰", "*ST华融", "英诺"],
              str(items))
        check("乙②🔁：拼音由洗过的名字生成（不是 XDanhuifeng/XDahf）",
              items[0]["pinyin"] == "anhuifeng" and items[0]["pinyinInitials"] == "ahf",
              str(items[0]))
        check("乙②：schema 面一处不多一处不少（含 tags 本来就是 []，口径③）",
              all(
                  x
                  == {
                      "type": "stock",
                      "code": x["code"],
                      "name": x["name"],
                      "pinyin": x["pinyin"],
                      "pinyinInitials": x["pinyinInitials"],
                      "exchange": x["exchange"],
                      "tags": [],
                  }
                  for x in items
              )
              and [x["exchange"] for x in items] == ["BJ", "SH", "SZ", "SZ"],
              str(items[:1]),
            )
    finally:
        akp._em_get = orig_get  # type: ignore[assignment]


# ---------- A 股名单主备切换（#25 乙第 3 步） ----------


def test_stock_list_backup_source() -> None:
    """`_list_stocks()` 的 A 股主备语义（W2，2026-11-27 起为 fail-closed）。

    立项依据（10-03 实测）：东财 `clist/get` 曾对三个 host、`pz=200`/`pz=10000` 一律
    `RemoteDisconnected` ⇒ 列表链路硬不可用，`Product.stock` 停在 09-12 已 21 天；
    两份全量对比给出差集归因：东财多出的 343 只**全是已摘牌/退市类代码**（含「退市」61、
    `ST`/`*ST` 112），新浪独有 1 只（`920202`），且新浪含北交所 348 只＝与主源同市场面。

    ⚠️ **11-27 改判（W2）**：当时候选"新浪可发布"的理由只在条数上成立——覆盖面、名称列、
    `-U/-W` 后缀全都不等价，11-27 那轮据此把 5,580 行换进来，行数看着没变而源与口径都变了。
    现在东财是唯一可发布源：东财失败 ⇒ `products=[]` + `acquisitionComplete=False`，
    Web 侧在写暂存表之前拒绝，正式 `Product` 零写入。本用例既钉"主源成功照常发布、
    备源零调用"，也钉"主源失败**不再**交付可发布候选"。
    """
    import pandas as pd

    import app.providers.akshare_provider as akp
    from app.providers.base import ProviderError, list_products_with_meta

    em_payload = {
        "data": {
            "total": 1,
            "diff": [{"f12": "600519", "f14": "贵州茅台"}],
        }
    }
    sina_df = pd.DataFrame(
        {
            "代码": ["sh600028", "sz000012", "bj920000", "sh600519"],
            "名称": ["XD中国石", "南 玻Ａ", "XD安徽凤", "贵州茅台"],
        }
    )

    orig_get = akp._em_get
    import akshare as ak

    orig_spot = ak.stock_zh_a_spot
    sina_calls = []

    def _sina_stub():
        sina_calls.append(1)
        return sina_df

    ak.stock_zh_a_spot = _sina_stub  # type: ignore[assignment]
    try:
        # ① 主源正常 → 出网源声明为 akshare，**且一次都不碰备源**
        akp._em_get = lambda path, params: em_payload  # type: ignore[assignment]
        items, meta = list_products_with_meta(akp._akshare, "stock")
        check("乙③：主源态 schema 与条数不变", len(items) == 1 and items[0]["code"] == "600519", str(items))
        check("乙③：主源态 source=akshare 且不谎称降级",
              meta.get("source") == "akshare" and "degraded" not in meta and "note" not in meta, str(meta))
        check("乙③🔁：主源成功时备源一次都没被调用（不是「每次都先问一遍新浪」）",
              sina_calls == [], str(sina_calls))
        check("W2🔁：主源成功时不带 acquisitionComplete=False（fail-closed 不是永久禁用）",
              meta.get("acquisitionComplete") is not False, str(meta))

        # ② 主源失败 → 新浪只作诊断，**不再交付可发布候选**（W2 行为变更）
        def _em_down(path, params):
            raise ProviderError("eastmoney request failed on all hosts: RemoteDisconnected")

        akp._em_get = _em_down  # type: ignore[assignment]
        items, meta = list_products_with_meta(akp._akshare, "stock")
        note = meta.get("note") or ""
        check("W2🔁：主源失败时 products 为空（新浪快照不再是等价候选）",
              items == [], str(items)[:160])
        check("W2🔁：主源失败时显式声明 acquisitionComplete=False（Web 据此零写入）",
              meta.get("acquisitionComplete") is False, str(meta))
        check("W2🔁：仍保留 source/degraded 说明，下标不被写成「正常」",
              meta.get("source") == "sina-a-share-spot" and meta.get("degraded") is True, str(meta))
        check("W2🔁：这条路径**不带**『有意子集』声明（#35／CR9-63 的放行通道没被写宽）",
              "intentionalSubset" not in meta, str(meta)[:120])
        check("W2🔁：note 说得出主源错误原文＋诊断条数＋拒绝交付",
              "RemoteDisconnected" in note and "本次 4 只" in note and "拒绝交付" in note,
              note[:240])
        check("W2🔁：note 说得出两处真实代价（摘牌代码不会带来／新浪短名与 -U 后缀）",
              "已摘牌" in note and "短名" in note and "-U" in note, note[:260])
        check("W2🔁：诊断计数确实来自新浪（备源被调用过一次，不是凭空写数）",
              len(sina_calls) == 1, str(sina_calls))

        # ②b 同一份数据换成**英文列名**也要能数得动：本机 akshare 的
        # `stock_zh_a_spot` 给中文列名（代码=带 sh/sz/bj 前缀的 symbol），而同版本的
        # `bond_zh_hs_cov_spot` 给英文列名——**不能按"akshare 都用英文列名"推**，
        # 10-03 就是按英文键取 `code` 拿到 5571 行却一个 code 都没存下来。
        ak.stock_zh_a_spot = lambda: pd.DataFrame({  # type: ignore[assignment]
            "symbol": ["sh600028", "bj920000"],
            "name": ["XD中国石", "XD安徽凤"],
        })
        items_en, meta_en = list_products_with_meta(akp._akshare, "stock")
        check("乙③🔁：英文列名形态（symbol/name）同样数得出来——不押注本机那套中文列名",
              items_en == [] and meta_en.get("acquisitionComplete") is False
              and "本次 2 只" in (meta_en.get("note") or ""),
              str(meta_en)[:200])

        # ③ 两源皆失败 → 按既有契约抛 ProviderError，且两个错误原因都留得住
        ak.stock_zh_a_spot = lambda: (_ for _ in ()).throw(RuntimeError("sina hs_a timeout"))  # type: ignore[assignment]
        try:
            list_products_with_meta(akp._akshare, "stock")
            check("乙③🔁：两源皆失败抛 ProviderError", False, "没抛错")
        except ProviderError as e:
            msg = str(e)
            check("乙③🔁：两源皆失败抛 ProviderError", "stock list unavailable" in msg, msg[:160])
            check("W2🔁：抛错时两个错误原因都在（东财原文＋新浪原文）",
                  "RemoteDisconnected" in msg and "sina hs_a timeout" in msg, msg[:240])

        # ④ 备源回来了但一行都没有 → 同样抛，不能让"0 只"伪装成一次成功同步
        ak.stock_zh_a_spot = lambda: pd.DataFrame({"代码": [], "名称": []})  # type: ignore[assignment]
        try:
            list_products_with_meta(akp._akshare, "stock")
            check("乙③🔁：备源空表也抛（不静默产出 0 只）", False, "没抛错")
        except ProviderError as e:
            check("乙③🔁：备源空表也抛（不静默产出 0 只）", "empty from all sources" in str(e), str(e)[:160])
    finally:
        akp._em_get = orig_get  # type: ignore[assignment]
        ak.stock_zh_a_spot = orig_spot  # type: ignore[assignment]


# ---------- 符号映射 ----------


def test_symbol_mapping() -> None:
    check("腾讯符号：600519→sh", _symbol("600519") == "sh600519")
    check("腾讯符号：159915→sz", _symbol("159915") == "sz159915")
    check("腾讯符号：113710→sh（沪转债）", _symbol("113710") == "sh113710")
    check("腾讯符号：123285→sz（深转债）", _symbol("123285") == "sz123285")
    check("腾讯符号：920001→bj", _symbol("920001") == "bj920001")
    check("新浪符号：159915→sz", _etf_symbol("159915") == "sz159915")
    check("新浪符号：510300→sh", _etf_symbol("510300") == "sh510300")
    check("新浪符号：场外基金不支持", _etf_symbol("110022") is None)
    # CR-17：新浪转债 symbol → 交易所显式解析（不依赖数字前缀推断）
    check("CR-17：sh113050→SH", _sina_symbol_exchange("sh113050") == "SH")
    check("CR-17：sz123285→SZ", _sina_symbol_exchange("sz123285") == "SZ")
    check("CR-17：未知前缀→空", _sina_symbol_exchange("xx000000") == "")


# ---------- 主备链 ----------


class _FailingProvider(BaseProvider):
    source = "failp"

    def get_quote(self, type_: str, code: str) -> dict:
        raise ProviderError("boom")

    def get_kline(self, type_, code, start=None, end=None, interval="1d") -> dict:
        raise ProviderError("boom")


class _GoodProvider(BaseProvider):
    source = "goodp"

    def get_quote(self, type_: str, code: str) -> dict:
        return {"source": self.source, "price": 1.0}

    def get_kline(self, type_, code, start=None, end=None, interval="1d") -> dict:
        return {"source": self.source, "candles": [1, 2]}


def test_chain() -> None:
    register(["__chain_a"], _FailingProvider())
    register_chain(["__chain_a"], _GoodProvider(), position=1)
    chain = [p.source for p in get_provider_chain("__chain_a")]
    check("链路顺序：主源在前、备源在后", chain == ["failp", "goodp"], str(chain))

    from app.main import _chain_call

    register(["__chain_b"], _FailingProvider())
    register_chain(["__chain_b"], _GoodProvider(), position=1)
    result = _chain_call("__chain_b", lambda p: p.get_quote("__chain_b", "X"))
    check("链路：主源失败自动降级备源", result.get("source") == "goodp", str(result))
    check("链路：降级响应带 note 标注",
          "已降级至" in str(result.get("note")), str(result.get("note")))

    register(["__chain_c"], _FailingProvider())
    raised = False
    try:
        _chain_call("__chain_c", lambda p: p.get_quote("__chain_c", "X"))
    except ProviderError:
        raised = True
    check("链路：全部失败抛 ProviderError（页面降级说明）", raised)


# ---------- 备源解析（离线 monkeypatch） ----------


def test_tencent_parsers() -> None:
    import app.providers.tencent_provider as tp

    # K 线解析
    class KResp:
        def raise_for_status(self):
            pass

        def json(self):
            return {
                "data": {
                    "sz159915": {
                        "qfqday": [
                            ["2026-09-11", "3.323", "3.341", "3.354", "3.280", "19052972"]
                        ]
                    }
                }
            }

    orig = tp.requests.get
    tp.requests.get = lambda *a, **k: KResp()
    try:
        out = TencentProvider().get_kline("fund", "159915", "20260701", "20260912")
    finally:
        tp.requests.get = orig
    c = out["candles"][0]
    check("腾讯 K 线：source/candles 解析正确",
          out["source"] == "tencent" and c["open"] == 3.323 and c["close"] == 3.341
          and c["high"] == 3.354 and c["low"] == 3.280,
          str(c))
    # CR9-29（2026-09-26）：腾讯日 K 每行恰 6 字段、无成交额（实测）。原行为是"键不存在"
    # ⇒ 同一端点在主源/备源下形态不同，消费端只能靠猜。现契约：字段恒在 + 值 null + note 说明。
    check("CR9-29🔁：amount 键恒在且为 null（不再静默缺字段）", "amount" in c and c["amount"] is None, str(c))
    check("CR9-29🔁：响应 note 显式声明成交额不可用", "成交额" in str(out.get("note")), str(out.get("note")))

    # 行情解析（程序化构造，字段位标 30/31/32/33/34）
    fields = ["51", "创业板ETF易方达", "159915", "3.341", "3.358", "3.323", "19052972", "9905270", "9147702"]
    fields += [str(i) for i in range(20)]
    fields += ["3.341/19052972/6320257883", "20260911150000", "-0.017", "-0.51", "3.354", "3.280"]
    payload = 'v_sz159915="' + "~".join(fields) + '";'

    class QResp:
        content = payload.encode("gbk")

        def raise_for_status(self):
            pass

    tp.requests.get = lambda *a, **k: QResp()
    try:
        q = TencentProvider().get_quote("fund", "159915")
    finally:
        tp.requests.get = orig
    check("腾讯行情：价格/涨跌幅/高低解析正确",
          q["price"] == 3.341 and q["changePct"] == -0.51
          and q["high"] == 3.354 and q["low"] == 3.280,
          str({k: q[k] for k in ("price", "changePct", "high", "low")}))
    # CR9-7：原断言为 `== "20260911150000"`，那等于把"备源时间戳原样透传"锁成契约。
    # 现断言归一后的 ISO 形态（若回退 _ts_iso，本条精确失败）。
    check("腾讯行情：时间字段归一为 ISO（CR9-7）",
          q["timestamp"] == "2026-09-11T15:00:00", str(q["timestamp"]))
    check("腾讯行情：备源也带币种（CR9-6，A股=CNY）", q.get("currency") == "CNY", str(q.get("currency")))


# ---------- CR5-1：CoinGecko 失败负缓存（修复静默失效的回归防线） ----------


def test_crypto_failure_negative_cache() -> None:
    """CR5-1（2026-09-17 review）：失败路径必须与成功路径对称记账。

    背景：`_markets_fail_ts` 此前只在 __init__ 与**成功**路径置 0，失败路径从不写入，
    导致守卫 `now - fail_ts < CG_FAIL_COOLDOWN` 恒假 → 负缓存是死代码，
    CoinGecko 不可达时每个 crypto 请求仍完整重试约 41s。
    """
    import app.providers.crypto_provider as cp

    provider = cp.CoinGeckoProvider()
    calls = {"n": 0}

    def _boom(path, params):
        calls["n"] += 1
        raise ProviderError("coingecko unreachable (simulated)")

    orig_request = provider._request
    orig_sleep = cp.time.sleep
    orig_time = cp.time.time
    provider._request = _boom
    cp.time.sleep = lambda *_: None  # 避免测试真的 sleep
    try:
        # 第一次：真实尝试并失败
        raised1 = False
        try:
            provider.get_quote("crypto", "BTC")
        except ProviderError:
            raised1 = True
        check("CR5-1：首次失败如实抛错", raised1)
        check("CR5-1：首次失败确实发起了外部请求", calls["n"] == 1, str(calls))

        # 第二次：必须命中负缓存，**不得**再发起外部请求
        raised2 = False
        msg = ""
        try:
            provider.get_quote("crypto", "BTC")
        except ProviderError as e:
            raised2 = True
            msg = str(e)
        check("CR5-1：冷却期内再次调用仍抛降级错误", raised2)
        check("CR5-1：冷却期内不再发起外部请求（负缓存生效）", calls["n"] == 1, str(calls))
        check("CR5-1：降级说明含冷却提示", "cooling down" in msg, msg)

        # 越过冷却窗口后应可恢复重试
        cp.time.time = lambda: 1e12  # 远大于 _markets_fail_ts
        provider._request = lambda path, params: [
            {"symbol": "btc", "name": "Bitcoin", "current_price": 1.0}
        ]
        quote = provider.get_quote("crypto", "BTC")
        check("CR5-1：冷却窗口过后可恢复", quote.get("code") == "BTC", str(quote))
    finally:
        provider._request = orig_request
        cp.time.sleep = orig_sleep
        cp.time.time = orig_time


# ---------- CR6-P1-3：K 线脏行（null OHLC）契约统一 ----------


def test_kline_null_ohlc_filtered() -> None:
    """CR6-P1-3（2026-09-18 review）：akshare/tencent 必须剔除 OHLC 缺失的行。

    KlineDaily.open/high/low/close 为 NOT NULL，单行 null 会让 web 侧整批
    upsert 失败、该标的 K 线持续不可用。以 sina 为契约基准，任一 OHLC
    为 None 即跳过该行（其余行保留）。
    """
    import app.providers.akshare_provider as akp
    import app.providers.tencent_provider as tp

    # --- akshare/eastmoney：一行正常 + 一行 open 为 "-"（→ None）---
    # 格式：日期,开,收,高,低,量,额,...
    good = "2026-09-11,10.0,10.5,10.8,9.9,1000,10500,1.0,5.0,0.5,1.0"
    bad = "2026-09-12,-,10.5,10.8,9.9,1000,10500,1.0,5.0,0.5,1.0"
    orig_em = akp._em_request
    akp._em_request = lambda fn: [good, bad]
    try:
        out = akp.AkshareProvider().get_kline("stock", "600000", "20260911", "20260912")
    finally:
        akp._em_request = orig_em
    dates = [c["date"] for c in out["candles"]]
    check("CR6-P1-3：akshare 剔除 null OHLC 行（保留正常行）",
          dates == ["2026-09-11"], str(dates))

    # --- tencent：一行正常 + 一行 high 为 "-"（非数值）---
    class KResp:
        def raise_for_status(self):
            pass

        def json(self):
            return {
                "data": {
                    "sz159915": {
                        "qfqday": [
                            ["2026-09-11", "3.323", "3.341", "3.354", "3.280", "100"],
                            ["2026-09-12", "3.400", "3.410", "-", "3.390", "100"],
                        ]
                    }
                }
            }

    orig_get = tp.requests.get
    tp.requests.get = lambda *a, **k: KResp()
    try:
        tout = tp.TencentProvider().get_kline("fund", "159915", "20260911", "20260912")
    finally:
        tp.requests.get = orig_get
    tdates = [c["date"] for c in tout["candles"]]
    check("CR6-P1-3：tencent 剔除 null OHLC 行（保留正常行）",
          tdates == ["2026-09-11"], str(tdates))


# ---------- CR-19：场外基金净值表单失败负缓存 ----------


def test_fund_nav_failure_negative_cache() -> None:
    """CR-19（本轮 code review）：失败路径必须与成功路径对称记账。

    此前 `_fund_nav_table` 失败时不写任何冷却时间戳 → 限流期每个场外基金请求
    都会整表重拉（60s 看门狗），反复捶打天天基金。修复后失败写 `_fund_nav_fail_ts`，
    冷却期内直接降级不再发起外部请求。
    """
    import app.providers.akshare_provider as akp

    provider = akp.AkshareProvider()
    calls = {"n": 0}

    def _boom(*a, **k):
        calls["n"] += 1
        raise RuntimeError("nav table blocked (simulated)")

    orig = akp._ak_request
    akp._ak_request = _boom
    try:
        # 第一次：真实尝试并失败
        raised1 = False
        try:
            provider._fund_nav_table()
        except ProviderError:
            raised1 = True
        check("CR-19：净值表首次失败如实抛错", raised1)
        check("CR-19：首次失败确实发起外部请求", calls["n"] == 1, str(calls))

        # 第二次：命中失败冷却，不再发起外部请求
        raised2 = False
        msg = ""
        try:
            provider._fund_nav_table()
        except ProviderError as e:
            raised2 = True
            msg = str(e)
        check("CR-19：冷却期内仍抛降级错误", raised2)
        check("CR-19：冷却期内不再发起外部请求（负缓存生效）", calls["n"] == 1, str(calls))
        check("CR-19：降级说明含冷却提示", "cooling down" in msg, msg)
    finally:
        akp._ak_request = orig


def test_fund_nav_empty_table_and_missing_columns() -> None:
    """C2（CR7-8，2026-09-25）：空表/列缺失必须显式降级，不得"成功但空"。

    此前：① `_fund_nav_table` 拿到空 df 照样写缓存 30min（"成功但空"），
    期间**所有**场外基金静默无净值；② `_fund_nav_quotes` 定位不到净值列时
    `return {}` 无 note 无冷却。修复后两者都抛 ProviderError 进失败窗口。
    """
    import pandas as pd

    import app.providers.akshare_provider as akp

    provider = akp.AkshareProvider()
    # 复位实例缓存（该 provider 实例可能与其它测试共享模块级单例）
    provider._fund_nav = None
    provider._fund_nav_ts = 0.0
    provider._fund_nav_fail_ts = 0.0

    orig = akp._ak_request

    # ① 空 df → 抛 ProviderError 且记失败冷却
    akp._ak_request = lambda *a, **k: pd.DataFrame()
    try:
        raised = False
        try:
            provider._fund_nav_table()
        except ProviderError as e:
            raised = "empty" in str(e)
        check("C2🔁：空表如实抛错（不写成功缓存）", raised)
        check(
            "C2🔁：空表计入失败冷却",
            provider._fund_nav_fail_ts > 0,
            str(provider._fund_nav_fail_ts),
        )
        # 冷却期内再次调用不发外部请求
        calls = {"n": 0}

        def _count(*a, **k):
            calls["n"] += 1
            return pd.DataFrame()

        akp._ak_request = _count
        try:
            provider._fund_nav_table()
            check("C2🔁：空表冷却期内不再请求", False, "未抛错")
        except ProviderError:
            check("C2🔁：空表冷却期内不再请求", calls["n"] == 0, str(calls))
    finally:
        akp._ak_request = orig
        provider._fund_nav = None
        provider._fund_nav_ts = 0.0
        provider._fund_nav_fail_ts = 0.0

    # ② 列缺失（上游改列名）→ _fund_nav_quotes 抛 ProviderError 而非 return {}
    ok_df = pd.DataFrame(
        {
            "基金代码": ["012414"],
            "基金简称": ["测试基金"],
            "2026-09-24-单位净值": [1.2345],
            "日增长率": [0.12],
        }
    )
    provider._fund_nav = ok_df
    provider._fund_nav_ts = time.time() + 10**9  # 缓存命中，跳过外部请求
    try:
        quotes = provider._fund_nav_quotes(["012414"])
        check("C2🔁：列齐全时正常产出", quotes.get("012414", {}).get("price") == 1.2345, str(quotes)[:80])

        bad_df = ok_df.rename(columns={"2026-09-24-单位净值": "单位净值"})  # 去掉日期前缀
        provider._fund_nav = bad_df
        raised = False
        msg = ""
        try:
            provider._fund_nav_quotes(["012414"])
        except ProviderError as e:
            raised = True
            msg = str(e)
        check("C2🔁：净值列缺失 → ProviderError（不再 return {}）", raised, msg[:120])
        check("C2🔁：错误说明含列名诊断", "columns missing" in msg and "日增长率" in msg, msg[:160])
    finally:
        provider._fund_nav = None
        provider._fund_nav_ts = 0.0
        provider._fund_nav_fail_ts = 0.0


def test_abandoned_watchdog_count() -> None:
    """CR-22：超时放弃的看门狗线程应被计数（观测用）。"""
    import time as _t

    from app.utils import timeout as to

    before = to.abandoned_count()
    # 一个必然超时的调用：fn 睡 2s，超时 0.1s
    value, err = to.run_with_timeout(lambda: _t.sleep(2.0) or "done", 0.1, "cr22-slow")
    check("CR-22：超时返回 (None, TimeoutError)", value is None and isinstance(err, TimeoutError))
    check("CR-22：放弃线程计数 +1", to.abandoned_count() == before + 1, str(to.abandoned_count()))
    # 正常完成的调用不计入
    v2, e2 = to.run_with_timeout(lambda: "ok", 1.0, "cr22-fast")
    check("CR-22：正常完成不计入", v2 == "ok" and e2 is None and to.abandoned_count() == before + 1)


def test_abandoned_count_race_narrow_window() -> None:
    """D2（CR7-12，2026-09-25）：窄窗口竞态——超时放弃后线程立刻自然结束。

    此前时序：主线程 join 超时 → 锁外置 box["_abandoned"]=True → 拿锁 +1；
    runner 恰在"置标志前"走到 finally 读标志（无值）→ 不递减 → 计数虚高 +1。
    修复后置标志/递减同锁互斥，且主线程拿锁后二次确认 is_alive()。
    压测 N 次"超时阈值极贴边"的调用（fn 快速完成但 join 更快到期），
    断言计数最终精确回落——修复前此断言会偶发虚高。
    """
    import time as _t

    from app.utils import timeout as to

    before = to.abandoned_count()
    # fn 立即完成，join 用极短超时——制造"主线程判超时 vs 线程实际已完成"的贴边窗口
    for i in range(50):
        to.run_with_timeout(lambda: i, 0.0005, f"race-{i}")
    # 等 runner 们全部走完 finally
    _t.sleep(0.5)
    after = to.abandoned_count()
    check(
        "D2🔁：贴边竞态 50 次后计数精确（无虚增）",
        after == before,
        f"before={before} after={after}（虚增 {after - before}）",
    )


def test_fund_holdings_missing_column_and_beijing_dates() -> None:
    """CR9-17 / CR9-16（2026-09-26）：持仓表缺列的降级形态 + 日期一律走北京时间。

    CR9-17：`get_fund_holdings` 里 `df["季度"]` 原本落在 try 之外，上游一改列名就是裸
    `KeyError` → HTTP 500（C2 同族：外部数据的列缺失必须显式降级，不许冒泡）。
    CR9-16：分钟线"当日"窗口与持仓/报告的年份枚举都用过本地 `date.today()`（§B 禁用），
    这里把 `beijing_today` 钉成一个与本机不同的日期来断口径——若代码仍走本地时区必挂。
    """
    import types

    import pandas as pd

    import app.providers.akshare_provider as akp

    provider = akp.AkshareProvider()
    orig_ak_req = akp._ak_request

    good = pd.DataFrame(
        [{"季度": "2026年1季度", "股票代码": "600519", "股票名称": "贵州茅台", "占净值比例": 5.1}]
    )
    no_col = pd.DataFrame([{"股票简称": "某股票", "占净值比例": 1.0}])

    # ① 缺「季度」列 → ProviderError（含列名诊断），且绝不是 KeyError
    akp._ak_request = lambda *a, **k: no_col
    try:
        kind = "none"
        msg = ""
        try:
            provider.get_fund_holdings("012414")
        except ProviderError as e:
            kind, msg = "ProviderError", str(e)
        except Exception as e:  # noqa: BLE001
            kind, msg = type(e).__name__, str(e)
        check("CR9-17🔁：缺列不冒泡成 KeyError", kind == "ProviderError", f"{kind}: {msg[:120]}")
        # 注意：不能只断 "季度" in msg —— 裸 KeyError 的文本本身就是 "'季度'"，
        # 那样这条断言在坏状态下也是绿的（回退实证抓到过）。必须断"显式降级"的措辞。
        check("CR9-17🔁：降级说明为显式缺列诊断", "缺列" in msg and "季度" in msg, msg[:160])
        check("CR9-17🔁：降级说明带实际列名可诊断", "实际列" in msg, msg[:160])
    finally:
        akp._ak_request = orig_ak_req

    # ② 正向对照：列齐全必须照常产出（证明 ① 不是恒假的桩）
    akp._ak_request = lambda *a, **k: good
    try:
        out = provider.get_fund_holdings("012414")
        check(
            "CR9-17🔁：列齐全时正常产出持仓（正向对照）",
            out.get("quarter") == "2026年1季度" and len(out.get("holdings") or []) == 1,
            str(out)[:160],
        )
    finally:
        akp._ak_request = orig_ak_req

    # ③ CR9-16：1m 的 beg/end 必须是北京日期（把 beijing_today 钉成非本机日期）
    captured: dict = {}

    class _Resp:
        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict:
            return {"data": {"klines": ["2026-03-31 09:30,1.0,2.0,0.5,1.5,100,20000"]}}

    def _fake_get(url, params=None, **kw):
        captured["params"] = params
        return _Resp()

    orig_requests = akp.requests
    orig_em_request = akp._em_request
    orig_today = akp.beijing_today
    akp.requests = types.SimpleNamespace(get=_fake_get)
    # 绕开源族令牌桶：本用例只验日期口径，不该被限速器状态左右
    akp._em_request = lambda fn, *a, **k: fn()
    akp.beijing_today = lambda: "2026-03-31"
    try:
        out = provider.get_kline("stock", "600519", interval="1m")
        p = captured.get("params") or {}
        check(
            "CR9-16🔁：1m 请求的 beg/end = 北京日期紧凑串",
            p.get("beg") == "20260331" and p.get("end") == "20260331",
            str(p)[:160],
        )
        check("CR9-16🔁：klt=1 且分时解析出 1 根", p.get("klt") == "1" and len(out.get("candles") or []) == 1, str(out)[:160])
    finally:
        akp.requests = orig_requests
        akp._em_request = orig_em_request
        akp.beijing_today = orig_today

    # ④ CR9-16：持仓年份枚举走北京时区年（本机年 + 上一年），不再引用 date.today()
    import inspect

    src = inspect.getsource(akp.AkshareProvider.get_fund_holdings)
    check("CR9-16🔁：get_fund_holdings 源码内不再出现 date.today()", "date.today()" not in src, src[:120])
    check("CR9-16🔁：改用 beijing_now().year", "beijing_now().year" in src)


def test_fund_holdings_empty_state_and_cache() -> None:
    """CR10-56（2026-12-09）：两年都明确答空是结构性空态，不是 `(None)` 取数失败。

    事实：`fund_portfolio_hold_em` 只抓股票持仓；ETF 联接基金主要持有目标 ETF，
    `018392` 2026／2025 两年都正常返回空表。此前这里走完整循环后抛
    `fund holdings failed: ... (None)`，页面把"没有股票持仓"标成 amber「不可用」。
    修法：只有两年都明确答空且零异常才回结构化空态，并加 30 分钟空结论缓存；
    任意一年失败仍抛 ProviderError（带真实原因），且失败不缓存。
    """
    import pandas as pd

    import app.providers.akshare_provider as akp

    empty = pd.DataFrame()
    orig = akp._ak_request
    calls = {"n": 0}

    # ① 两年都明确答空 → 结构化空态，不抛错；空结论命中缓存，TTL 过期后重取
    provider = akp.AkshareProvider()

    def _empty(*a, **k):
        calls["n"] += 1
        return empty

    akp._ak_request = _empty
    try:
        out = provider.get_fund_holdings("018392")
        check(
            "CR10-56🔁：两年答空 ⇒ 结构化空态（holdings=[]、quarter=null）",
            out.get("holdings") == [] and out.get("quarter") is None,
            str(out)[:160],
        )
        check("CR10-56🔁：空态带 source 可追溯", "fund-holdings" in str(out.get("source")), str(out.get("source")))
        n0 = calls["n"]
        out2 = provider.get_fund_holdings("018392")
        check(
            "CR10-56🔁：空结论缓存生效（二次零上游）",
            calls["n"] == n0 and out2 == out,
            f"calls={calls['n'] - n0}",
        )
        provider.FUND_HOLDINGS_EMPTY_TTL = 0
        provider.get_fund_holdings("018392")
        check("CR10-56🔁：TTL 过期后重新取数", calls["n"] > n0, f"calls={calls['n'] - n0}")
    finally:
        akp._ak_request = orig

    # ② 一年异常一年空 → 仍显式降级；原因可见、不再出现 (None)；失败不缓存
    provider2 = akp.AkshareProvider()
    seq = {"i": 0}

    def _one_fails(*a, **k):
        seq["i"] += 1
        if seq["i"] == 1:
            raise RuntimeError("upstream boom")
        return empty

    akp._ak_request = _one_fails
    try:
        kind, msg = "none", ""
        try:
            provider2.get_fund_holdings("018392")
        except ProviderError as e:
            kind, msg = "ProviderError", str(e)
        except Exception as e:  # noqa: BLE001
            kind, msg = type(e).__name__, str(e)
        check(
            "CR10-56🔁：一年失败一年空 ⇒ 仍显式降级且带真实原因",
            kind == "ProviderError" and "upstream boom" in msg,
            f"{kind}: {msg[:120]}",
        )
        check("CR10-56🔁：降级消息不再出现 (None)", "(None)" not in msg, msg[:160])
    finally:
        akp._ak_request = orig

    provider3 = akp.AkshareProvider()
    n_fail = {"n": 0}

    def _always_fails(*a, **k):
        n_fail["n"] += 1
        raise RuntimeError("upstream boom")

    akp._ak_request = _always_fails
    try:
        for _ in range(2):
            try:
                provider3.get_fund_holdings("018392")
            except ProviderError:
                pass
        check("CR10-56🔁：失败结论不缓存（二次仍重试两年）", n_fail["n"] == 4, f"calls={n_fail['n']}")
    finally:
        akp._ak_request = orig

    # ③ 正向对照：列齐全仍走原成功分支（证明空态不是恒空）
    provider4 = akp.AkshareProvider()
    good = pd.DataFrame(
        [{"季度": "2026年1季度", "股票代码": "600519", "股票名称": "贵州茅台", "占净值比例": 5.1}]
    )
    akp._ak_request = lambda *a, **k: good
    try:
        out4 = provider4.get_fund_holdings("012414")
        check(
            "CR10-56🔁：有持仓时仍走原成功分支",
            len(out4.get("holdings") or []) == 1 and out4.get("quarter") == "2026年1季度",
            str(out4)[:160],
        )
    finally:
        akp._ak_request = orig


# ---------- #42 丙（CR9-70）：读侧的「最近 N 日汇总」 ----------


def test_limiter_flushes_pending_deltas_at_exit() -> None:
    """CR9-99（#69 乙）：**子进程自然退出**这一发，把游标之后那半截增量补落盘。

    上面两组各自证了"`flush()` 写得对"与"事件路径会去叫它"，两组都量不到第三形：
    `observe()` 收尾那次 `_maybe_dump()` 在进程首发时不受节流、当场把 `_last_flush` 推到当下，
    紧随其后的 `acquire()` 收尾那次落在 `FLUSH_MIN_INTERVAL_S` 窗里被跳过 ⇒
    **活不过 60 秒的进程只把 `seen` 留在盘上，`granted`/`denied` 一个字都没进**
    （10-14 18:4x 在仓库外做成过 A／B 两格：不补收尾＝`granted:0`，补一次 `flush()`＝`granted:1`）。
    而 `akshare-obs.granted` 恰是 CR9-97 那枚闸唯一能自证「真咬过」的读数面——它恒 0 会让
    「闸没生效」与「闸生效但没落盘」在一条 curl 里长得一模一样。

    形状只能是"起真子进程、让它自然退出"：atexit 在父进程里永远测不到。零出网——子进程只碰
    内存桶与临时目录里那份账本，每发各指一个独立 `LIMITER_STATE_FILE`（仓库那份同样不碰，
    测试产物一次都不许落进别人的读数面）。
    """
    import shutil
    import subprocess
    import tempfile

    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # data-service/
    tmpdir = tempfile.mkdtemp()

    def run(src: str, state_file: str | None) -> subprocess.CompletedProcess:
        env = dict(os.environ)
        if state_file is None:
            env.pop("LIMITER_STATE_FILE", None)
        else:
            env["LIMITER_STATE_FILE"] = state_file
        return subprocess.run([sys.executable, "-c", src], cwd=root, env=env,
                              capture_output=True, text=True, timeout=90,
                              # CR9-101（#71）：父进程 locale 是 GBK 而子进程可能继承
                              # `PYTHONIOENCODING=utf-8` ⇒ 不显式给 encoding，reader 线程
                              # 会 UnicodeDecodeError 死掉、stderr 回 None（闸1 带该变量时自红）。
                              encoding="utf-8", errors="replace")

    def bucket(path: str, family: str = "cr9-99-child") -> dict:
        import json
        if not os.path.exists(path):
            return {}
        data = json.load(open(path, encoding="utf-8"))
        return ((data.get("days") or {}).get(data.get("day"), {}) or {}).get(family, {})

    OBS_ACQ = ("from app.utils import limiter as L; "
               "f = L.get_limiter('cr9-99-child'); "
               "f.observe('ak.both'); "
               "print('inproc=%d' % (1 if f.acquire(timeout=5.0) else 0))")
    ONLY_IMPORT = "from app.utils import limiter as L; print('inproc=0')"
    ONLY_OBS = ("from app.utils import limiter as L; "
                "f = L.get_limiter('cr9-99-child'); "
                "f.observe('ak.obs-only'); print('inproc=0')")

    try:
        # ① 主形：observe＋acquire 之后**一次都不 flush**，靠自然退出把两列一起带上盘
        p1 = os.path.join(tmpdir, "A.json")
        r = run(OBS_ACQ, p1)
        b = bucket(p1)
        check("CR9-99：子进程不手调 flush，退出后 `granted`/`seenTotal` 一起进盘（atexit 那一发接住了）",
              r.returncode == 0 and "inproc=1" in r.stdout
              and b.get("granted") == 1 and b.get("denied") == 0
              and b.get("seenTotal") == 1 and list(b.get("seen", {})) == ["ak.both"],
              f"rc={r.returncode} stdout={r.stdout.strip()[:60]} err={r.stderr.strip()[:80]} bucket={str(b)[:150]}")

        # ② 🔁 对照：一条都没新增 ⇒ 钩子**不碰文件**（否则 mtime 会谎称「这个进程写过盘」）
        p2 = os.path.join(tmpdir, "B.json")
        r2 = run(ONLY_IMPORT, p2)
        check("CR9-99🔁：只 import 不计数 ⇒ 退出时不创建文件（收尾落盘不是「每条都动一次盘」）",
              r2.returncode == 0 and not os.path.exists(p2),
              f"rc={r2.returncode} exists={os.path.exists(p2)} err={r2.stderr.strip()[:80]}")

        # ③ 🔁 只 observe 的那一发：seen 进盘而 granted/denied 恒 0 ⇒ 钩子带着两列走，但不造额度
        p3 = os.path.join(tmpdir, "C.json")
        r3 = run(ONLY_OBS, p3)
        b3 = bucket(p3)
        check("CR9-99🔁：纯 observe 的子进程落 `seenTotal=1`、`granted=denied=0`（收尾落盘不虚增额度）",
              r3.returncode == 0 and b3.get("seenTotal") == 1
              and b3.get("granted") == 0 and b3.get("denied") == 0,
              f"bucket={str(b3)[:150]} err={r3.stderr.strip()[:80]}")

        # ④ 落点写不进 ⇒ 退出码仍为 0（观测位不得让进程退出路径抛，CR9-45 同条纪律）
        blocker = os.path.join(tmpdir, "blocker")
        with open(blocker, "w", encoding="utf-8") as f:
            f.write("占位：blocker 是文件，它下面的目录建不出来")
        r4 = run(OBS_ACQ, os.path.join(blocker, "sub", "D.json"))
        check("CR9-99🔁：落点写不进时子进程**仍以 0 退出**，只留 `flush()` 那行 warning（收尾落盘不绊退出）",
              r4.returncode == 0 and "inproc=1" in r4.stdout
              and "could not be written" in (r4.stderr or "").lower(),
              f"rc={r4.returncode} err={r4.stderr.strip()[:120]}")

        # ⑤ 本刀自己带出来的一条危害：钩子读的是**退出那一刻**的 env ⇒ 任何"先恢复 env 再退出"
        #   的收尾顺序都会把增量倒进恢复后的那个落点（套件自己的 `finally` 就是这个形状，
        #   10-14 19:3x 实测一次 run 漏进仓库那本账 +6 granted）。这一枚用两枚临时落点当替身，
        #   断言"窗口内补一次 flush"这条顺序把增量锁在第一落点、第二落点连文件都不该有。
        iso = os.path.join(tmpdir, "E-iso.json")
        decoy = os.path.join(tmpdir, "F-after-restore.json")
        src5 = ("import os\n"
                "from app.utils import limiter as L\n"
                "f = L.get_limiter('cr9-99-seq')\n"
                "f.observe('ak.seq')\n"
                "print('acquired=%d' % (1 if f.acquire(timeout=5.0) else 0))\n"
                "L.flush(force=True)\n"  # CR9-99 ⑤：这一步是被断言的那一步，摘掉它 ⑤ 必红
                f"os.environ['LIMITER_STATE_FILE'] = {decoy!r}\n")
        r5 = run(src5, iso)
        b5 = bucket(iso, family="cr9-99-seq")
        check("CR9-99🔁：落点在退出前被换走时，**窗口内那次 flush** 才是把增量锁在隔离落点的那一步"
              "（换走的落点连文件都不许出现——本刀反过来会倒进仓库账本）",
              r5.returncode == 0 and "acquired=1" in r5.stdout
              and b5.get("granted") == 1 and b5.get("seenTotal") == 1
              and not os.path.exists(decoy),
              f"rc={r5.returncode} iso={str(b5)[:120]} decoy_exists={os.path.exists(decoy)} "
              f"err={r5.stderr.strip()[:80]}")
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def test_limiter_window_rolls_up_the_days() -> None:
    """`limitersWindow`＝把盘上最近 N 个日桶相加（主人 10-06 20:3x 的字＝「走丙」）。

    为什么这条长在读数面（见「待你拍板」#42）：日桶已经把原料存着了，#27 第二步缺的只是
    "把 7 格相加"的出口；换成"自起点累计"要多养一个清零出口 ⇒ 写侧一字不动。

    **本刀自带的两条尺，两条都在下面钉着**：
    ① `windowDays` 是**上限**不是覆盖天数——`coveredDays` 必须老实说"只有 2 天"，
      否则 2 天的数会伪装成一周（10-06 我把进程内计数说成"已累积 3 天"就是同一个错）；
    ② 它属"落盘／接线"族 ⇒ 最后那组**一次都不手调 `flush()`**，只走 `observe()`／`acquire()`，
      因为上一轮的钻 #41 证明了"手调 flush 的那 11 条"对"接线被摘掉"是零红。

    零出网；`LIMITER_STATE_FILE` 指到独立临时目录，临时族名 `cr9-70-*`，`finally` 摘干净。
    """
    import json
    import shutil
    import tempfile
    from datetime import date, timedelta

    import app.utils.limiter as lim

    tmpdir = tempfile.mkdtemp()
    path = os.path.join(tmpdir, "window.json")
    prev_env = os.environ.get("LIMITER_STATE_FILE")
    prev_interval = lim.FLUSH_MIN_INTERVAL_S
    os.environ["LIMITER_STATE_FILE"] = path
    FAMILY = "cr9-70-win"
    GHOST = "cr9-70-ghost"  # 只住在盘上、本进程没有实例的那一族
    today = lim.beijing_today()
    yesterday = (date.fromisoformat(today) - timedelta(days=1)).isoformat()

    def put(days_map: dict) -> None:
        """直接铺盘上那份（测"读"的时候，输入必须来自文件而不是内存）。"""
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"day": today, "days": days_map}, f, ensure_ascii=False)

    def fam(name: str) -> dict:
        return lim.durable_window()["families"].get(name, {})

    try:
        # ① 只有今天有数：上限 7、覆盖 1，两件事必须分开可读
        put({today: {FAMILY: {"granted": 3, "denied": 1, "seenTotal": 2, "seen": {"a": 1, "b": 1}}}})
        view = lim.durable_window()
        check("CR9-70：单有今天那一格时，`windowDays`＝请求上限 7 而 `coveredDays` 老实给 1 天",
              view["windowDays"] == lim.WINDOW_DAYS == 7 and view["coveredDays"] == [today]
              and view["families"][FAMILY]["granted"] == 3
              and view["families"][FAMILY]["denied"] == 1, str(view)[:220])

        # ② 跨日相加：三样都并，`coveredDays` 升序
        put({
            today: {FAMILY: {"granted": 3, "denied": 1, "seenTotal": 2, "seen": {"a": 1, "b": 1}}},
            yesterday: {FAMILY: {"granted": 4, "denied": 2, "seenTotal": 1, "seen": {"a": 1}},
                        GHOST: {"granted": 7, "denied": 0, "seenTotal": 0, "seen": {}}},
        })
        view = lim.durable_window()
        check("CR9-70：相邻两天的 granted／denied／逐调用点 seen 全部相加，两族各自成账",
              view["coveredDays"] == [yesterday, today]
              and fam(FAMILY)["granted"] == 7 and fam(FAMILY)["denied"] == 3
              and fam(FAMILY)["seen"] == {"a": 2, "b": 1} and fam(FAMILY)["seenTotal"] == 3
              and fam(GHOST)["granted"] == 7, str(view)[:260])

        # ③ 🔁 N 是**截断**而不只是求和：给 10 天而只要 3 天 ⇒ 第 4 近的那天不许进来
        ten_days = {
            (date.fromisoformat(today) - timedelta(days=n)).isoformat(): {
                FAMILY: {"granted": 1, "denied": 0, "seenTotal": 0, "seen": {}}
            }
            for n in range(10)
        }
        put(ten_days)
        three = lim.durable_window(days=3)
        check("CR9-70🔁：`days=3` 真的只并最近 3 个有数之日（第 4 天那 1 次不许进读数；摘掉截断就红）",
              three["coveredDays"] == sorted(ten_days)[-3:]
              and three["families"][FAMILY]["granted"] == 3
              and three["keptDays"] == 10, str(three)[:240])

        # ④ 🔁 今天那格含**未落盘**的增量，且不双计（游标之后那半截才叫 outstanding）
        put({today: {FAMILY: {"granted": 5, "denied": 0, "seenTotal": 0, "seen": {}}}})
        inst = lim.FamilyLimiter(FAMILY, failure_threshold=10**9)
        with lim._REGISTRY_LOCK:
            lim._LIMITERS[FAMILY] = inst
        inst.observe("ak.pending")
        with_pending = lim.durable_window()
        check("CR9-70：`observe()` 还没落盘就已经并进读数（读「总共多少次」不能读少这 ≤60 秒）",
              with_pending["families"][FAMILY]["seenTotal"] == 1
              and with_pending["families"][FAMILY]["granted"] == 5
              and with_pending["fromDisk"] is False, str(with_pending)[:220])
        lim.flush(force=True)
        after_flush = lim.durable_window()
        check("CR9-70🔁：落盘之后同一位数一个字不变（并两次＝把已进盘的再算一遍，那就是假账）",
              after_flush["families"][FAMILY] == with_pending["families"][FAMILY],
              f"{after_flush['families'][FAMILY]} vs {with_pending['families'][FAMILY]}")

        # ⑤ 坏形状不 500，且 `seenTotal` 不信盘上那个已存字段
        put({today: {GHOST: {"granted": "abc", "denied": None, "seenTotal": 999, "seen": "坏形状"}}})
        bad = lim.durable_window()["families"].get(GHOST, {})
        check("CR9-70：盘上被手改过的那一族读成 0／{}，`seenTotal` 是**重求和**而不是抄盘上那个 999",
              bad.get("granted") == 0 and bad.get("denied") == 0
              and bad.get("seen") == {} and bad.get("seenTotal") == 0, str(bad)[:180])

        # ⑥ 🔁 事件路径那一条：一次都不手调 flush，只让 observe/acquire 自己去落盘
        lim._LIMITERS.pop(FAMILY, None)
        put({yesterday: {GHOST: {"granted": 1, "denied": 0, "seenTotal": 0, "seen": {}}}})
        lim.FLUSH_MIN_INTERVAL_S = 0.0  # 把节流放到最松，好让"有没有接线"单独可见
        ev = lim.FamilyLimiter(FAMILY, failure_threshold=10**9)
        with lim._REGISTRY_LOCK:
            lim._LIMITERS[FAMILY] = ev
        ev.observe("ak.from-event")
        ev.acquire(timeout=0.5)
        ev_view = lim.durable_window()
        check("CR9-70🔁：**这一组一次都没手调 flush**——只有事件自己落盘，今天才会进 `coveredDays`；"
              "摘掉 `_maybe_dump()` 这条就红（上一轮那枚先绿的钻不许在本刀上重演）",
              ev_view["coveredDays"] == [yesterday, today]
              and ev_view["families"][FAMILY]["seenTotal"] == 1
              and ev_view["families"][FAMILY]["granted"] >= 1
              and ev_view["families"][GHOST]["granted"] == 1, str(ev_view)[:260])
    finally:
        lim.FLUSH_MIN_INTERVAL_S = prev_interval
        with lim._REGISTRY_LOCK:
            for name in (FAMILY, GHOST):
                lim._LIMITERS.pop(name, None)
        if prev_env is None:
            os.environ.pop("LIMITER_STATE_FILE", None)
        else:
            os.environ["LIMITER_STATE_FILE"] = prev_env
        shutil.rmtree(tmpdir, ignore_errors=True)


if __name__ == "__main__":
    # #41 甲（CR9-69）之后 `acquire`/`observe` 会顺带落盘 ⇒ 整个 run 的落点指到临时目录。
    # 不许把仓库里那份 `runtime/limiter-state.json` 当测试产物写（CR9-51／#26 同族纪律：
    # 用例不许把本机状态当常数读，也不许反过来污染它）。
    import shutil as _sh
    import tempfile as _tf

    _tmp = _tf.mkdtemp()
    _prev_env = os.environ.get("LIMITER_STATE_FILE")
    os.environ["LIMITER_STATE_FILE"] = os.path.join(_tmp, "limiter-state.json")
    try:
        test_limiter()
        test_limiter_profile_single_source()
        test_akshare_out_of_bucket_observation()
        test_akshare_family_gate_cr9_97()
        test_limiter_counters_survive_a_restart()
        test_limiter_flush_failure_retries_without_losing_delta()
        test_limiter_dumps_from_the_event_path()
        test_limiter_flushes_pending_deltas_at_exit()
        test_limiter_window_rolls_up_the_days()
        test_list_products_meta()
        test_products_endpoint_passthrough_meta()
        test_stock_name_status_prefix()
        test_stock_list_backup_source()
        test_symbol_mapping()
        test_chain()
        test_tencent_parsers()
        test_crypto_failure_negative_cache()
        test_kline_null_ohlc_filtered()
        test_fund_nav_failure_negative_cache()
        test_fund_nav_empty_table_and_missing_columns()
        test_fund_holdings_missing_column_and_beijing_dates()
        test_fund_holdings_empty_state_and_cache()
        test_abandoned_watchdog_count()
        test_abandoned_count_race_narrow_window()
        fails = [x for x in results if not x[1]]
        print(f"\n===== {len(results) - len(fails)}/{len(results)} 通过 =====")
        if fails:
            print("失败项：")
            for name, _, detail in fails:
                print(f"  - {name}: {detail[:160]}")
    finally:
        # CR9-99（#69 乙）：**顺序是这条的存在理由**——先把游标之后那半截并进临时那份，
        # 再恢复 env。反过来的话，本进程剩的增量会由 atexit 收尾落盘写进**仓库**那本账
        # （10-14 19:3x 实测：钩子落下后一次 run 漏进 `runtime/limiter-state.json` +6 granted／
        # +6 seen，落点正是被恢复成"未设"的 env 所指向的仓库路径）。
        try:
            import app.utils.limiter as _lim
            _lim.flush(force=True)
        except Exception as _e:  # noqa: BLE001 收尾不该让套件的退出码变红
            print(f"cleanup flush failed: {_e}")
        if _prev_env is None:
            os.environ.pop("LIMITER_STATE_FILE", None)
        else:
            os.environ["LIMITER_STATE_FILE"] = _prev_env
        _sh.rmtree(_tmp, ignore_errors=True)
    sys.exit(1 if fails else 0)
