"""CR10-52 装载护栏离线回归（`test-script/deploy_guard.py`）。

不访问 Docker、数据库、外部源或正式容器：全部喂字典。

为什么这份套件必须存在：装载护栏本身是"判断能不能切／切完有没有被扰动"的仪器。
它一旦常绿（读不到就当通过、缺读数就默认满足），装载夜会得到一份看起来全绿、
实际什么都没验的回执——这正是 11-28 `collecting` 被当终态那一形在部署侧的翻版。
所以每条判据都要有**反向样本**：把输入改成该失败的样子，断言它真的红。

运行（零出网、零 Docker）：
    python data-service/tests/test_cr10_52_deploy_guard.py
"""

import importlib.util
import json
import sys
from datetime import datetime
from pathlib import Path

for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

PATH = Path(__file__).resolve().parents[2] / "test-script" / "deploy_guard.py"
SPEC = importlib.util.spec_from_file_location("deploy_guard", PATH)
guard = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(guard)

DS = guard.DS_CONTAINER
WEB = guard.WEB_CONTAINER
TARGET = "2026-12-01"
results: list[tuple[str, bool]] = []


def check(name: str, condition) -> None:
    results.append((name, bool(condition)))
    print(("OK " if condition else "NG ") + name)


def test_proxy_masking_never_leaks_values():
    """代理只判空：回执里不许出现值本身。"""
    raw = {"HTTP_PROXY": "", "HTTPS_PROXY": "http://user:pass@10.0.0.1:7890",
           "http_proxy": "http://2.2.2.2:1", "SCHEDULERS_ENABLED": "1"}
    masked = guard.mask_env(raw)
    blob = json.dumps(masked, ensure_ascii=False)
    check("凭据不进回执", "user:pass" not in blob)
    check("代理主机不进回执", "10.0.0.1" not in blob and "2.2.2.2" not in blob)
    check("空代理读成 empty", masked["HTTP_PROXY"]["empty"] is True)
    check("非空代理读成非空", masked["HTTPS_PROXY"]["empty"] is False)
    check("大小写两种写法都覆盖",
          guard.judge_proxy_empty(masked)["ok"] is False
          and set(guard.judge_proxy_empty(masked)["nonEmptyKeys"]) == {"HTTPS_PROXY", "http_proxy"})
    check("全空代理判定通过",
          guard.judge_proxy_empty(guard.mask_env({"HTTP_PROXY": "", "HTTPS_PROXY": None}))["ok"] is True)
    check("NO_PROXY 不算破线",
          guard.judge_proxy_empty(guard.mask_env({"HTTP_PROXY": "", "NO_PROXY": "127.0.0.1"}))["ok"] is True)
    check("SCHEDULERS_ENABLED 值保留（判据要逐字比）",
          masked["SCHEDULERS_ENABLED"]["value"] == "1")
    check("其它配置变量只记长度不记值",
          "chars" in masked.get("SYNC_HOUR", {"chars": 0}) and "value" not in masked.get("SYNC_HOUR", {}))
    check("调度开关被关判不通过",
          guard.judge_schedulers_enabled({"SCHEDULERS_ENABLED": {"value": "0"}})["ok"] is False)


def test_collecting_is_not_terminal():
    """11-28 的病根：`collecting` 被当终态。装载前置必须在同一处红。"""
    collecting = {"lastAttempt": {"lastAttemptDate": TARGET, "lastAttemptOutcome": "collecting"}}
    completed = {"lastAttempt": {"lastAttemptDate": TARGET, "lastAttemptOutcome": "completed"}}
    check("collecting 不是终态", guard.judge_sync_terminal(collecting, TARGET)["ok"] is False)
    check("completed 是终态", guard.judge_sync_terminal(completed, TARGET)["ok"] is True)
    check("partial_failed 是终态但语义是失败（仍算已终态）",
          guard.judge_sync_terminal(
              {"lastAttempt": {"lastAttemptDate": TARGET, "lastAttemptOutcome": "partial_failed"}},
              TARGET)["ok"] is True)
    check("前一天 marker 不冒充当日",
          guard.judge_sync_terminal(
              {"lastAttempt": {"lastAttemptDate": "2026-11-30", "lastAttemptOutcome": "completed"}},
              TARGET)["ok"] is False)
    check("空 marker 不默认通过", guard.judge_sync_terminal({}, TARGET)["ok"] is False)
    check("retry=pending 算未清",
          guard.judge_sync_terminal(dict(completed, retry={"state": "pending"}), TARGET)["ok"] is False)
    check("retry=running 算未清",
          guard.judge_sync_terminal(dict(completed, retry={"state": "running"}), TARGET)["ok"] is False)
    check("retry=completed 不算未清",
          guard.judge_sync_terminal(dict(completed, retry={"state": "completed"}), TARGET)["ok"] is True)
    check("同步仍在跑判不通过",
          guard.judge_sync_terminal(dict(completed, running=True), TARGET)["ok"] is False)


def test_us_job_must_be_same_day():
    """重启不会补跑的依据：`completedDate` 必须是当天。"""
    check("当日完成判通过", guard.judge_us_completed(
        {"usListJob": {"state": "completed", "completedDate": TARGET}}, TARGET)["ok"] is True)
    check("跨日完成判不通过（否则重启会真去补跑）", guard.judge_us_completed(
        {"usListJob": {"state": "completed", "completedDate": "2026-11-30"}}, TARGET)["ok"] is False)
    check("waiting 判不通过", guard.judge_us_completed(
        {"usListJob": {"state": "waiting", "completedDate": None}}, TARGET)["ok"] is False)


def test_backup_freshness_and_accounting():
    now = datetime.fromisoformat("2026-12-01T16:30:00+08:00")
    check("13 小时内新鲜", guard.judge_backup_fresh(
        {"lastRun": "2026-12-01T03:30:08+08:00", "trigger": "daily", "ok": True}, now)["ok"] is True)
    check("超过 26 小时陈旧", guard.judge_backup_fresh(
        {"lastRun": "2026-11-29T03:30:00+08:00", "trigger": "daily", "ok": True}, now)["ok"] is False)
    check("startup-catchup 不冒充自然备份", guard.judge_backup_fresh(
        {"lastRun": "2026-12-01T15:00:00+08:00", "trigger": "startup-catchup", "ok": True}, now)["ok"] is False)
    check("无 lastRun 判不通过", guard.judge_backup_fresh({"trigger": "daily"}, now)["ok"] is False)
    check("lastRun 在未来判可疑", guard.judge_backup_fresh(
        {"lastRun": "2026-12-02T03:30:00+08:00", "trigger": "daily", "ok": True}, now)["ok"] is False)
    check("ok=false 判不通过", guard.judge_backup_fresh(
        {"lastRun": "2026-12-01T03:30:00+08:00", "trigger": "daily", "ok": False}, now)["ok"] is False)
    check("lastRun 不可解析判不通过",
          guard.judge_backup_fresh({"lastRun": "notatime", "trigger": "daily"}, now)["ok"] is False)


def test_hotspot_weekend_semantics():
    weekday_fixture = {"lastAttempt": {"lastAttemptDate": TARGET, "lastAttemptOutcome": "completed"}}
    check("工作日终态通过", guard.judge_hotspot(weekday_fixture, TARGET, 1)["ok"] is True)
    check("工作日缺记录不通过", guard.judge_hotspot({}, TARGET, 1)["ok"] is False)
    check("周末缺记录不是失败", guard.judge_hotspot({}, "2026-12-05", 5)["ok"] is True)
    check("周末热点仍在跑判不通过", guard.judge_hotspot({"running": True}, "2026-12-05", 5)["ok"] is False)
    check("周六周日都按周末口径", guard.judge_hotspot({}, "2026-12-05", 5)["mode"] == "weekend"
          and guard.judge_hotspot({}, "2026-12-06", 6)["mode"] == "weekend")


def test_next_run_parsing():
    check("同日期通过（不挑格式）",
          guard.normalize_next_run("2026-12-01 02:00:00+08:00", TARGET)["ok"] is True)
    check("换日不通过", guard.normalize_next_run("2026-12-02 02:00:00+08:00", TARGET)["ok"] is False)
    check("空值不通过（调度器没注册）", guard.normalize_next_run(None, TARGET)["ok"] is False)
    check("非时间字面不通过", guard.normalize_next_run("Select-Object failed", TARGET)["ok"] is False)
    check("T 分隔也能读", guard.normalize_next_run("2026-12-01T02:00:00", TARGET)["ok"] is True)


def test_preflight_window_is_d_minus_one():
    """装载窗口就在 `D-1` 盘后：业务日与目标日必然差一天。

    真实形态：11-30 盘后装载、目标自然日 12-01。第 4／5／6 条要 11-30 已终态，
    第 9 条要下一次同步／备份指向 12-01。两者用同一天判 ⇒ 第 4／5／6 条永远 STOP，
    把可执行的装载挡成"等明天"。这里钉住正向路径，同时钉住"不许放宽成任意日期"。
    """
    window = {
        "businessDate": "2026-11-30",
        "git": {"trackedDirty": 0, "ahead": 0, "behind": 0, "untrackedPaths": 1086, "sha": "abc"},
        "containers": {DS: {"health": "healthy"}, WEB: {"health": "healthy"}},
        "sync": {"running": False, "retry": None},
        "markers": {"sync": {"lastAttemptDate": "2026-11-30", "lastAttemptOutcome": "completed"},
                    "hotspot": {"lastAttemptDate": "2026-11-30", "lastAttemptOutcome": "completed"}},
        "usListJob": {"state": "completed", "completedDate": "2026-11-30", "snapshotId": "snap-1130"},
        "backup": {"state": {"lastRun": datetime.now(guard.BEIJING).isoformat(timespec="seconds"),
                             "trigger": "daily", "ok": True}},
        "jobs": {"sync": "2026-12-01 02:00", "backup": "2026-12-01 03:30"},
        "env": guard.mask_env({"HTTP_PROXY": "", "HTTPS_PROXY": "", "SCHEDULERS_ENABLED": "1"}),
    }
    result = guard.preflight(window, TARGET)
    check("D-1 盘后窗口：业务日 11-30 终态 + 下一次指向 12-01 ⇒ pass",
          result["verdict"] == "pass")
    check("回执同时记下业务日与目标日",
          result["businessDate"] == "2026-11-30" and result["targetDate"] == TARGET)

    # 反向：同一份读数若业务日仍停在 D-1 的前一天（即 11-29），说明当天根本没跑完。
    stale = json.loads(json.dumps(window))
    stale["markers"]["sync"]["lastAttemptDate"] = "2026-11-29"
    check("业务日终态是前一天（当天没跑完）⇒ stop",
          guard.preflight(stale, TARGET)["verdict"] == "stop")

    # 反向：业务日不能靠"目标日已终态"顶替——那正是放宽后的形状。
    future = json.loads(json.dumps(window))
    future["markers"]["sync"]["lastAttemptDate"] = TARGET
    check("拿目标日的终态冒充窗口业务日 ⇒ stop",
          guard.preflight(future, TARGET)["verdict"] == "stop")

    # 反向：collecting 在窗口业务日里仍然不是终态（11-28 的病根不许从这条缝里回来）。
    collecting = json.loads(json.dumps(window))
    collecting["markers"]["sync"]["lastAttemptOutcome"] = "collecting"
    check("窗口业务日 collecting ⇒ stop",
          guard.preflight(collecting, TARGET)["verdict"] == "stop")

    # 反向：下一次调度没指向目标日 ⇒ stop（第 9 条仍用 target_day）。
    wrong_next = json.loads(json.dumps(window))
    wrong_next["jobs"]["sync"] = "2026-11-30 02:00"
    check("下一次同步未指向目标日 ⇒ stop",
          guard.preflight(wrong_next, TARGET)["verdict"] == "stop")

    # 显式 business_day 优先于快照字段：允许调用方指定（回放旧回执时用）。
    explicit = guard.preflight(dict(window, businessDate="2026-11-29"), TARGET, "2026-11-30")
    check("显式 business_day 覆盖快照字段", explicit["verdict"] == "pass")


def test_switch_scope_blocks_web_recreate():
    """切换命令的范围与镜像身份：两条实测缺陷各钉正反两例。

    这两条都不是"事后能发现"的问题：`--force-recreate` 一旦连带重建 Web，
    `StartedAt` 当场就变，§6 第 2 条已经不可能满足。所以只能靠 dry-run 先拦。
    """
    ds_new = "invest-manager-data-service:cr1052-1130-cand"
    web_live = "invest-manager-web:w1w4-1127-accept"
    ds_live = "invest-manager-data-service:cr1051-1128-accept"

    ok_dry = "\n Container invest-manager-data-service-1 Recreate \n"
    bad_dry = ("\n Container invest-manager-web-1 Recreate \n"
               " Container invest-manager-data-service-1 Recreate \n")

    good = guard.judge_switch_scope(ok_dry, ds_new, web_live, ds_live, web_live)
    check("只重建 DS + Web 锁到在跑标签 ⇒ pass", good["ok"])
    check("判定里点名重建了谁", good["dsTouched"] and not good["webTouched"])

    # 反例①：不加 --no-deps 时的真实输出形状。
    web_scope = guard.judge_switch_scope(bad_dry, ds_new, web_live, ds_live, web_live)
    check("连带重建 Web ⇒ stop", not web_scope["ok"])
    check("拒绝理由指名 --no-deps", any("--no-deps" in p for p in web_scope["problems"]))

    # 反例②：不给 WEB_IMAGE（.env 旧标签会漂移）。
    no_web = guard.judge_switch_scope(ok_dry, ds_new, "", ds_live, web_live)
    check("未显式给 WEB_IMAGE ⇒ stop", not no_web["ok"])

    # 反例③：给了 WEB_IMAGE 但不是在跑的那个（.env 里的 cr1049 情形）。
    stale_web = guard.judge_switch_scope(
        ok_dry, ds_new, "invest-manager-web:cr1049-accept", ds_live, web_live)
    check("WEB_IMAGE 与在跑不符（旧标签）⇒ stop", not stale_web["ok"])

    # 反例④：DS_IMAGE 就是当前在跑的那个 —— 这不是切换。
    same_ds = guard.judge_switch_scope(ok_dry, ds_live, web_live, ds_live, web_live)
    check("DS_IMAGE 等于在跑镜像 ⇒ stop（没切换）", not same_ds["ok"])

    # 反例⑤：dry-run 里没有 DS —— 命令没指向 data-service。
    none_ds = guard.judge_switch_scope("nothing to do\n", ds_new, web_live, ds_live, web_live)
    check("dry-run 未重建 DS ⇒ stop", not none_ds["ok"])


def _baseline():
    return {
        "db": {"integrity": "ok", "migrations": 12, "stockCodesSha256": "aaa",
               "stockNamesSha256": "bbb", "hotspotDigest": 63, "productTotal": 43000,
               "byType": {"fund": 28000, "stock": 5900, "hk": 4700}},
        "markers": {"sync": {"lastAttemptDate": "2026-11-30",
                             "lastAttemptOutcome": "completed", "at": "T1"},
                    "hotspot": {"lastAttemptDate": "2026-11-30",
                                "lastAttemptOutcome": "completed", "at": "H1"}},
        "usListJob": {"snapshotId": "snap-1"},
        "backupFiles": ["dev-20261130-033000.db"],
        "backup": {"health": {"lastRun": "2026-11-30T03:30:00+08:00"},
                   "state": {"lastRun": "2026-11-30T03:30:00+08:00", "trigger": "daily"}},
        "sync": {"retry": None, "runs": 0, "lastRefreshSource": "web-progress",
                 "lastRefreshOutcome": "partial_failed", "weakTypes": ["fund", "hk"]},
        "refreshState": {"exists": False, "bytes": 0},
        # C3：镜像内迁移目录数，与 db.migrations 交叉校验。夹具里两者相等。
        "webMigrations": {"count": 12},
        "jobs": {"sync": "2026-12-01 02:00", "backup": "2026-12-01 03:30"},
        "containers": {
            DS: {"image": "img-old", "startedAt": "T0", "health": "healthy",
                 "imageId": "sha256:old"},
            WEB: {"image": "web-img", "startedAt": "W0", "health": "healthy",
                  "imageId": "sha256:web"},
        },
        "env": {"SCHEDULERS_ENABLED": {"value": "1"},
                "HTTP_PROXY": {"present": True, "empty": True}},
    }


def test_compare_catches_real_regressions_only():
    before = _baseline()
    after = json.loads(json.dumps(before))
    after["containers"][DS] = {"image": "img-new", "startedAt": "T9", "health": "healthy",
                               "imageId": "sha256:cand"}
    clean = guard.compare_baselines(before, after, expected_image_id="sha256:cand")
    check("干净装载无失败项", not clean["failed"])
    check("DS 换镜像记为预期差异",
          any("DS 镜像已切换" in item for item in clean["expectedDifferences"]))

    # 只为回归：采集侧把容器读数放在 `containers` 下，比对侧曾按顶层键读，
    # 导致**真实回执自比对都会报"Web 已变"**。这条断言专门钉住那个形状。
    self_cmp = guard.compare_baselines(before, json.loads(json.dumps(before)),
                                       expected_image_id="sha256:old")
    check("同一份快照自比对应无失败项（防容器键口径漂移）", not self_cmp["failed"])
    check("扁平旧形状也能读（兼容回落）",
          guard.container_snapshot({WEB: {"image": "x"}}, WEB).get("image") == "x")
    check("嵌套优先于扁平", guard.container_snapshot(
        {"containers": {WEB: {"image": "nested"}}, WEB: {"image": "flat"}}, WEB)["image"] == "nested")

    replaced = json.loads(json.dumps(after))
    replaced["db"]["stockCodesSha256"] = "changed"
    check("A 股整类替换判失败",
          any("stockCodesSha256" in c["name"]
              for c in guard.compare_baselines(before, replaced)["failed"]))

    web_restart = json.loads(json.dumps(after))
    web_restart["containers"][WEB]["startedAt"] = "W9"
    check("Web 被重启判失败",
          any("Web 镜像与启动时刻未变" in c["name"]
              for c in guard.compare_baselines(before, web_restart)["failed"]))

    new_backup = json.loads(json.dumps(after))
    new_backup["backupFiles"] = new_backup["backupFiles"] + ["dev-20261201-160000.db"]
    check("装载期间冒出新备份判失败",
          any("新增备份文件" in c["name"]
              for c in guard.compare_baselines(before, new_backup)["failed"]))

    new_gen = json.loads(json.dumps(after))
    new_gen["usListJob"]["snapshotId"] = "snap-2"
    check("美股新 generation 判失败",
          any("美股无新 generation" in c["name"]
              for c in guard.compare_baselines(before, new_gen)["failed"]))

    marker_moved = json.loads(json.dumps(after))
    marker_moved["markers"]["sync"]["at"] = "T2"
    check("marker 被改写判失败",
          any("同步 marker 未被装载改写" in c["name"]
              for c in guard.compare_baselines(before, marker_moved)["failed"]))

    cron_moved = json.loads(json.dumps(after))
    cron_moved["jobs"]["sync"] = "2026-12-01 03:00"
    check("调度时刻被改判失败",
          any("同步调度时刻未变" in c["name"]
              for c in guard.compare_baselines(before, cron_moved)["failed"]))

    hotspot_fired = json.loads(json.dumps(after))
    hotspot_fired["markers"]["hotspot"]["at"] = "H2"
    check("装载期间热点冒出新尝试判失败",
          any("热点无新尝试" in c["name"]
              for c in guard.compare_baselines(before, hotspot_fired)["failed"]))

    catchup = json.loads(json.dumps(after))
    catchup["backup"]["state"] = {"lastRun": "2026-12-01T15:00:00+08:00",
                                  "trigger": "startup-catchup"}
    check("启动补备判为启动行为异常",
          any("启动补备" in c["name"]
              for c in guard.compare_baselines(before, catchup)["failed"]))

    retry_plan = json.loads(json.dumps(after))
    retry_plan["sync"]["retry"] = {"state": "pending"}
    check("装载后冒出补试计划判失败",
          any("retry 未变" in c["name"]
              for c in guard.compare_baselines(before, retry_plan)["failed"]))

    swap = json.loads(json.dumps(after))
    swap["db"]["byType"] = {"fund": 28001, "stock": 5899, "hk": 4700}
    check("一类减一类增（总数不变）仍判失败",
          any("六类行数逐类一致" in c["name"]
              for c in guard.compare_baselines(before, swap)["failed"]))

    proxy_set = json.loads(json.dumps(after))
    proxy_set["env"]["HTTP_PROXY"] = {"present": True, "empty": False}
    check("装载时偷偷加代理判失败",
          any("代理仍为空" in c["name"]
              for c in guard.compare_baselines(before, proxy_set)["failed"]))

    sched_off = json.loads(json.dumps(after))
    sched_off["env"]["SCHEDULERS_ENABLED"] = {"value": "0"}
    check("装载时关调度判失败",
          any("调度开关未变" in c["name"]
              for c in guard.compare_baselines(before, sched_off)["failed"]))


def test_compare_asserts_image_identity_and_no_new_round():
    """§6 第 1 条与第 4 条：装载**做成了什么**，而不只是"没被扰动"。

    第 1 条此前只被记进 `expectedDifferences`——那是"点名的差异"，不是判据。
    于是"切到了错镜像"和"标签对但内容没换"这两种都会全绿。判据必须是
    **实际 image ID 等于候选 ID**，且候选 ID 缺失时按缺读数判失败。
    """
    before = _baseline()
    after = json.loads(json.dumps(before))
    after["containers"][DS] = {"image": "img-new", "startedAt": "T9", "health": "healthy",
                               "imageId": "sha256:cand"}

    ok = guard.compare_baselines(before, after, expected_image_id="sha256:cand")
    check("第 1 条：实际 ID＝候选 ⇒ 通过",
          not any("第 1 条" in c["name"] for c in ok["failed"]))

    stale = json.loads(json.dumps(after))
    stale["containers"][DS]["imageId"] = "sha256:old"
    check("第 1 条：标签换了但实际 ID 仍是旧的 ⇒ 判失败",
          any("第 1 条" in c["name"]
              for c in guard.compare_baselines(before, stale,
                                               expected_image_id="sha256:cand")["failed"]))

    no_id = guard.compare_baselines(before, after)
    detail = [c for c in no_id["failed"] if "第 1 条" in c["name"]]
    check("第 1 条：未给候选 ID ⇒ 缺读数判失败（不许靠标签冒充）", bool(detail))
    check("第 1 条：缺读数时明细写明是缺读数",
          bool(detail) and "缺读数" in detail[0]["detail"])

    unhealthy = json.loads(json.dumps(after))
    unhealthy["containers"][DS]["health"] = "starting"
    check("第 1 条：DS 未 healthy ⇒ 判失败",
          any("第 1 条" in c["name"]
              for c in guard.compare_baselines(before, unhealthy,
                                               expected_image_id="sha256:cand")["failed"]))

    ran = json.loads(json.dumps(after))
    ran["sync"]["runs"] = 1
    check("第 4 条：装载后又跑一轮同步 ⇒ 判失败",
          any("第 4 条" in c["name"]
              for c in guard.compare_baselines(before, ran,
                                               expected_image_id="sha256:cand")["failed"]))
    # 反例：before 的 runs 恰好非零（旧进程跑过 2 轮）。装载后新进程 runs=0 才是对的；
    # 若照抄"runs 与 before 相同"，这一形会被放过。
    before_busy = _baseline()
    before_busy["sync"]["runs"] = 2
    check("第 4 条：before.runs=2 时仍要求装载后为 0（不按'未变'放过）",
          not any("第 4 条" in c["name"]
                  for c in guard.compare_baselines(before_busy, after,
                                                   expected_image_id="sha256:cand")["failed"]))
    check("第 4 条：before.runs=2 且装载后又跑 2 轮 ⇒ 判失败",
          any("第 4 条" in c["name"]
              for c in guard.compare_baselines(before_busy, before_busy,
                                               expected_image_id="sha256:cand")["failed"]))
    still_running = json.loads(json.dumps(after))
    still_running["sync"]["running"] = True
    check("第 4 条：装载后同步仍在跑 ⇒ 判失败",
          any("第 4 条" in c["name"]
              for c in guard.compare_baselines(before, still_running,
                                               expected_image_id="sha256:cand")["failed"]))


def test_compare_asserts_refresh_state_invariant():
    """§6 第 11 条（2026-12-12 改判）：判前后**不变**，不判某个历史瞬间。

    原判据把 11-30 那一轮的三条业务读数写成永久断言（`weakTypes == ["fund","hk"]`、
    `lastRefreshSource == "web-progress"`、摘要文件不存在），只在 CR10-52 那次装载成立；
    此后 12-04、12-06×2、12-11、12-12 连续 5 次误报。

    改判后判：`refreshState.exists`／`bytes` 前后相同、`lastRefreshOutcome`／`weakTypes`
    前后相同。**刻意不判 `lastRefreshSource`**——它是 `sync_scheduler.status()` 的派生量，
    DS 一重启必然 `null → disk` 翻转，判它等于把「进程重启过」误报成「有人伪造」。

    反例各自对应一种「为了让回执好看而动过状态」：
      - 摘要字节变了 → 覆盖成新内容去凑 `disk`；
      - 摘要被删了 → 抹掉痕迹；
      - `weakTypes` 与 `outcome` 被抹平 → 拿 Web 侧 `completed` 覆盖真实缺口；
      - 缺读数／`exists=null` → 没读到却仍想算通过。
    """
    before = _baseline()
    after = json.loads(json.dumps(before))
    after["containers"][DS] = {"image": "img-new", "startedAt": "T9", "health": "healthy",
                               "imageId": "sha256:cand"}
    clean = guard.compare_baselines(before, after, expected_image_id="sha256:cand")
    check("第 11 条：原样读数不产生失败项",
          not any("第 11 条" in c["name"] for c in clean["failed"]))

    # 12-12 的真实形状：摘要前后同字节，`lastRefreshSource` 由 null 变 disk。
    # 这条是修 bug 的本体——旧判据在此必红，改判后必须绿。
    before_present = json.loads(json.dumps(before))
    before_present["refreshState"] = {"exists": True, "bytes": 6340}
    before_present["sync"]["lastRefreshSource"] = None
    after_present = json.loads(json.dumps(after))
    after_present["refreshState"] = {"exists": True, "bytes": 6340}
    after_present["sync"]["lastRefreshSource"] = "disk"
    check("第 11 条：已有摘要 + 重启把 source 从 null 变 disk ⇒ 不算改写",
          not any("第 11 条" in c["name"]
                  for c in guard.compare_baselines(before_present, after_present,
                                                   expected_image_id="sha256:cand")["failed"]))

    grew = json.loads(json.dumps(after_present))
    grew["refreshState"] = {"exists": True, "bytes": 7000}
    check("第 11 条：摘要文件在装载期间被改写（字节变化）判失败",
          any("第 11 条" in c["name"]
              for c in guard.compare_baselines(before_present, grew,
                                               expected_image_id="sha256:cand")["failed"]))

    deleted = json.loads(json.dumps(after_present))
    deleted["refreshState"] = {"exists": False, "bytes": 0}
    check("第 11 条：摘要文件被删掉判失败",
          any("第 11 条" in c["name"]
              for c in guard.compare_baselines(before_present, deleted,
                                               expected_image_id="sha256:cand")["failed"]))

    appeared = json.loads(json.dumps(after))
    appeared["refreshState"] = {"exists": True, "bytes": 412}
    appeared["sync"]["lastRefreshSource"] = "disk"
    check("第 11 条：凭空冒出摘要判失败",
          any("第 11 条" in c["name"]
              for c in guard.compare_baselines(before, appeared,
                                               expected_image_id="sha256:cand")["failed"]))

    wiped = json.loads(json.dumps(after))
    wiped["sync"]["weakTypes"] = []
    wiped["sync"]["lastRefreshOutcome"] = "completed"
    detail = [c for c in guard.compare_baselines(before, wiped,
                                                 expected_image_id="sha256:cand")["failed"]
              if "第 11 条" in c["name"]]
    check("第 11 条：抹平 fund/hk 缺口判失败", bool(detail))
    check("第 11 条：抹平后明细同时点出 weakTypes 与 outcome",
          bool(detail) and "weakTypes" in detail[0]["detail"]
          and "partial_failed" in detail[0]["detail"])

    unreadable = json.loads(json.dumps(after))
    unreadable["readErrors"] = ["refreshState"]
    check("第 11 条：摘要文件存在性读不出判失败",
          any("第 11 条" in c["name"]
              for c in guard.compare_baselines(before, unreadable,
                                               expected_image_id="sha256:cand")["failed"]))

    missing = json.loads(json.dumps(after))
    missing.pop("refreshState")
    check("第 11 条：refreshState 整个缺失判失败（不当 absent 放行）",
          any("第 11 条" in c["name"]
              for c in guard.compare_baselines(before, missing,
                                               expected_image_id="sha256:cand")["failed"]))

    null_exists = json.loads(json.dumps(after))
    null_exists["refreshState"] = {"exists": None, "error": "探针失败"}
    check("第 11 条：exists=null 判失败（没读到 ≠ 不存在）",
          any("第 11 条" in c["name"]
              for c in guard.compare_baselines(before, null_exists,
                                               expected_image_id="sha256:cand")["failed"]))

    # 基线不完整：before 缺 refreshState，无从比对 ⇒ 不许当「没变」放行。
    before_missing = json.loads(json.dumps(before))
    before_missing.pop("refreshState")
    check("第 11 条：before 缺 refreshState 判失败（基线不完整）",
          any("第 11 条" in c["name"]
              for c in guard.compare_baselines(before_missing, after,
                                               expected_image_id="sha256:cand")["failed"]))


def test_compare_declares_web_rebuild_and_migrations():
    """C2／C3：把「本窗有意重建 Web／有意落迁移」从人工归因变成显式声明。

    两条都只放宽**一条**判据，且都要求声明与事实相符：
      - C2：声明重建但镜像与 StartedAt 都没变 ⇒ 声明是假的，仍判失败；
      - C3：要求 after==N 且 before!=N，双向都验；库内数与镜像目录数还要交叉校验
        （12-12 当场踩过 `ls prisma/migrations` 把 `migration_lock.toml` 数进去、恒差 1）。
    """
    before = _baseline()
    after = json.loads(json.dumps(before))
    after["containers"][DS] = {"image": "img-new", "startedAt": "T9", "health": "healthy",
                              "imageId": "sha256:cand"}

    # 反例先立：不声明时 Web 变了仍拦。
    web_moved = json.loads(json.dumps(after))
    web_moved["containers"][WEB]["startedAt"] = "W9"
    check("C2：不声明重建时 Web 变了仍判失败",
          any("Web 镜像与启动时刻未变" in c["name"]
              for c in guard.compare_baselines(before, web_moved,
                                               expected_image_id="sha256:cand")["failed"]))

    declared = guard.compare_baselines(before, web_moved,
                                       expected_image_id="sha256:cand",
                                       expect_web_rebuilt=True)
    check("C2：显式声明重建 Web ⇒ 记预期差异、不判失败",
          not any("Web 镜像与启动时刻未变" in c["name"] for c in declared["failed"]))
    check("C2：预期差异里点名 Web 重建",
          any("Web 镜像与启动时刻已变" in e for e in declared["expectedDifferences"]))

    check("C2：声明重建但 Web 没动 ⇒ 判失败（声明与事实不符）",
          any("声明与事实不符" in c["name"]
              for c in guard.compare_baselines(before, after,
                                               expected_image_id="sha256:cand",
                                               expect_web_rebuilt=True)["failed"]))

    web_unhealthy = json.loads(json.dumps(web_moved))
    web_unhealthy["containers"][WEB]["health"] = "starting"
    check("C2：声明重建但 Web 未 healthy ⇒ 判失败",
          any("Web 已按声明重建且 healthy" in c["name"]
              for c in guard.compare_baselines(before, web_unhealthy,
                                               expected_image_id="sha256:cand",
                                               expect_web_rebuilt=True)["failed"]))

    # --- C3 ---
    mig_ok = json.loads(json.dumps(after))
    mig_ok["db"]["migrations"] = 13
    mig_ok["webMigrations"] = {"count": 13}
    check("C3：不声明迁移时迁移数变了仍判失败",
          any("基线不变：migrations" in c["name"]
              for c in guard.compare_baselines(before, mig_ok,
                                               expected_image_id="sha256:cand")["failed"]))

    declared_mig = guard.compare_baselines(before, mig_ok,
                                           expected_image_id="sha256:cand",
                                           expect_migrations=13)
    check("C3：声明迁移 13 且库与镜像目录都是 13 ⇒ 记预期差异、不判失败",
          not declared_mig["failed"])
    check("C3：预期差异里点名迁移数变化",
          any("迁移数按声明变化" in e for e in declared_mig["expectedDifferences"]))

    mig_off = json.loads(json.dumps(mig_ok))
    mig_off["webMigrations"] = {"count": 12}
    check("C3：库内已应用与镜像目录数不一致 ⇒ 判失败",
          any("迁移数" in c["name"]
              for c in guard.compare_baselines(before, mig_off,
                                               expected_image_id="sha256:cand",
                                               expect_migrations=13)["failed"]))

    check("C3：声明迁移 13 但库里仍是 12 ⇒ 判失败（声明是假的）",
          any("未按声明变化" in c["name"]
              for c in guard.compare_baselines(before, after,
                                               expected_image_id="sha256:cand",
                                               expect_migrations=13)["failed"]))

    unreadable = json.loads(json.dumps(after))
    unreadable["webMigrations"] = {"error": "读不出"}
    check("C3：镜像迁移目录读不出 ⇒ 判失败（缺读数不当通过）",
          any("迁移数" in c["name"]
              for c in guard.compare_baselines(before, unreadable,
                                               expected_image_id="sha256:cand")["failed"]))

    # 12-12 回执采于本判据之前，没有 `webMigrations` 键 ⇒ 交叉校验无从执行。
    # 仍按缺读数判不通过，但明细必须写「未采集」——否则会把「没采」误读成「数不对」。
    nokey = json.loads(json.dumps(after))
    nokey.pop("webMigrations")
    nokey_detail = [c for c in guard.compare_baselines(before, nokey,
                                                       expected_image_id="sha256:cand")["failed"]
                    if "迁移数" in c["name"]]
    check("C3：回执未采 webMigrations ⇒ 判失败", bool(nokey_detail))
    check("C3：未采集时明细写「未采集」而非「不一致」",
          bool(nokey_detail) and "未采集" in nokey_detail[0]["detail"])


def test_preflight_never_passes_on_missing_readings():
    empty = guard.preflight({"git": {"dirtyPaths": 0}}, TARGET)
    check("空读数判 stop", empty["verdict"] == "stop")
    check("十条都留下记录（不静默跳过）", len(empty["checks"]) == 10)
    check("十条编号连续", [c["id"] for c in empty["checks"]] == list(range(1, 11)))

    env_unreadable = guard.preflight({"readErrors": ["env"]}, TARGET)
    check("环境读不出 ⇒ stop", env_unreadable["verdict"] == "stop")
    env_check = [c for c in env_unreadable["checks"] if c["id"] == 10][0]
    check("环境读不出 ⇒ 第 10 条判不通过", env_check["ok"] is False)
    check("环境读不出时明细写明原因", "读不出" in env_check["detail"])

    full = {
        "git": {"trackedDirty": 0, "ahead": 0, "behind": 0, "untrackedPaths": 662, "sha": "abc"},
        "containers": {DS: {"health": "healthy"}, WEB: {"health": "healthy"}},
        "sync": {"running": False, "retry": None},
        "markers": {"sync": {"lastAttemptDate": "2026-12-01", "lastAttemptOutcome": "completed"},
                    "hotspot": {"lastAttemptDate": "2026-12-01", "lastAttemptOutcome": "completed"}},
        "usListJob": {"state": "completed", "completedDate": "2026-12-01"},
        "backup": {"state": {"lastRun": datetime.now(guard.BEIJING).isoformat(timespec="seconds"),
                             "trigger": "daily", "ok": True}},
        "jobs": {"sync": "2026-12-01 02:00", "backup": "2026-12-01 03:30"},
        "env": guard.mask_env({"HTTP_PROXY": "", "HTTPS_PROXY": "", "SCHEDULERS_ENABLED": "1"}),
    }
    # 2026-12-01 是周二 ⇒ 工作日口径
    ok_result = guard.preflight(full, TARGET)
    check("读数齐全且对齐 ⇒ pass", ok_result["verdict"] == "pass")
    check("未跟踪 662 条测试产物不阻断（§4.1）",
          [c for c in ok_result["checks"] if c["id"] == 1][0]["ok"] is True)

    dirty = json.loads(json.dumps(full))
    dirty["git"]["trackedDirty"] = 3
    check("已跟踪工作区不干净 ⇒ stop", guard.preflight(dirty, TARGET)["verdict"] == "stop")

    ahead = json.loads(json.dumps(full))
    ahead["git"]["ahead"] = 1
    check("有未推提交 ⇒ stop", guard.preflight(ahead, TARGET)["verdict"] == "stop")

    behind = json.loads(json.dumps(full))
    behind["git"]["behind"] = 1
    check("落后 origin/dev ⇒ stop", guard.preflight(behind, TARGET)["verdict"] == "stop")

    wrong_day = json.loads(json.dumps(full))
    wrong_day["jobs"]["sync"] = "2026-12-02 02:00"
    check("下一次同步不是目标日 ⇒ stop", guard.preflight(wrong_day, TARGET)["verdict"] == "stop")

    catchup_backup = json.loads(json.dumps(full))
    catchup_backup["backup"]["state"]["trigger"] = "startup-catchup"
    check("补备冒充自然备份 ⇒ stop", guard.preflight(catchup_backup, TARGET)["verdict"] == "stop")


def test_rehearsal_receipt_refused_as_baseline():
    """演练回执不得被当成装载窗口基线——否则"演过一次"会变成"已经冻结过"的假证据。"""
    import io
    import json as _json
    import tempfile
    from contextlib import redirect_stdout

    with tempfile.TemporaryDirectory() as tmp:
        revisit = Path(tmp) / "before.json"
        after = Path(tmp) / "after.json"
        reveal = Path(tmp) / "reveal.json"
        # 包一层假 collect：只换 phase 字段，避免碰 Docker。
        original = guard.collect
        try:
            guard.collect = lambda phase, target=None, **kw: {
                "phase": phase, "targetDate": target, "collectedAt": "2026-12-01T16:30:00+08:00",
                "readErrors": [], "git": {"trackedDirty": 0, "ahead": 0, "behind": 0},
                "db": {"integrity": "ok", "migrations": 12, "stockCodesSha256": "a",
                       "stockNamesSha256": "b", "hotspotDigest": 63},
                "containers": {}, "markers": {"sync": {}, "hotspot": {}},
                "usListJob": {}, "sync": {}, "backup": {"state": {}},
                "backupFiles": [], "jobs": {}, "env": {}, "refreshState": {},
            }
            with redirect_stdout(io.StringIO()):
                guard.main(["baseline", "--phase", "rehearsal", "--date", TARGET, "--out", str(revisit)])
                guard.main(["baseline", "--phase", "before", "--date", TARGET, "--out", str(after)])
        finally:
            guard.collect = original

        saved = _json.loads(revisit.read_text(encoding="utf-8"))
        check("演练回执带 phase=rehearsal", saved.get("phase") == "rehearsal")

        buffer = io.StringIO()
        with redirect_stdout(buffer):
            code = guard.main(["compare", "--baseline", str(revisit), "--after", str(after)])
        check("拿演练回执做 compare 被拒绝", code == 4)
        check("拒绝理由写明是演练回执", "演练回执" in buffer.getvalue())

        buffer2 = io.StringIO()
        with redirect_stdout(buffer2):
            code2 = guard.main(["compare", "--baseline", str(after), "--after", str(revisit)])
        check("演练回执也不能当 after", code2 == 4)


def test_selftest_of_guard_passes():
    """护栏自带的 `--selftest` 必须独立绿：它是装载夜唯一的即时自检入口。"""
    import io
    from contextlib import redirect_stdout

    buffer = io.StringIO()
    with redirect_stdout(buffer):
        code = guard.selftest()
    output = buffer.getvalue()
    check("护栏自检 exit=0", code == 0)
    check("护栏自检逐条全过", "FAIL" not in output)
    check("护栏自检有收尾计数", "通过 =====" in output)


def main() -> int:
    test_proxy_masking_never_leaks_values()
    test_collecting_is_not_terminal()
    test_us_job_must_be_same_day()
    test_backup_freshness_and_accounting()
    test_hotspot_weekend_semantics()
    test_next_run_parsing()
    test_compare_catches_real_regressions_only()
    test_compare_asserts_image_identity_and_no_new_round()
    test_compare_asserts_refresh_state_invariant()
    test_compare_declares_web_rebuild_and_migrations()
    test_preflight_never_passes_on_missing_readings()
    test_preflight_window_is_d_minus_one()
    test_switch_scope_blocks_web_recreate()
    test_rehearsal_receipt_refused_as_baseline()
    test_selftest_of_guard_passes()
    passed = sum(1 for _, ok in results if ok)
    print(f"===== {passed}/{len(results)} 通过 =====")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
