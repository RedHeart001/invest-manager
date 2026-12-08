#!/usr/bin/env node
/**
 * 闸1（OPT-4，主人 10-12 的字＝「做闸1、闸2」）：收尾那四道零出网门禁的一条命令。
 *
 * 为什么要它：账上的覆盖面读数是「会自己红的闸＝0 枚」（追加五十六 ⑨）——五道门禁
 * 全靠人手依次敲，而"我到底跑没跑全"这件事本身没有回执。本件把 ①②＋docs 闸串成一条，
 * 并把它自己那几枚判据也做成会红的：
 *   · 逐套 exit 独立判定，**汇总解析不出来＝红**（不许"跑完就算过"）；
 *   · **清单为空＝红**（②那套批跑器曾住在 gitignore 目录里、清单靠反推，恒 `return 0`）；
 *   · `LIVE_SUITES` 名单里的文件在 `tests/` 里找不到＝红（改名/摘除得过这一关）；
 *     反方向留一道明账：新加**要花钱**的套件若没进 `LIVE_SUITES`，会被当离线跑——
 *     兜住它的是它自己会连不上/超时而变红，不是这道闸的分类判据。这一形拦不住"静默通过"，写清楚。
 *   · 抬头写**它对着哪一棵树**（sha＋分支＋dirty 数），治"363/44 与 374/45 之间那笔提交树
 *     没单独跑"那一形。
 *
 * 不做的事（别把它读成"门禁自动化了"）：
 *   · ③（p0/p1）与 ④（verify-all 七套）不在这里——它们要买上游额度，10-09 已定档＝人工到场；
 *     ⚠️ 11-03 现查更正：本文件此前自称"四道**零出网**门禁"，而 `LIVE_SUITES` 只摘了 p0/p1，
 *     于是 ③ 的逐套清单里一直含着 `test_p6_mcp.py` 那枚会买真报价的套件（**每跑一次闸1 买一发，
 *     且哪本账都读不到**）。现在它进了名单，"零出网"这句才与实现同源；防漏的牙齿在 `--selftest`。
 *   · 不挂 CI、不挂 git hook：`.git/hooks` 不在版本管理里、`--no-verify` 一道口就绕过，
 *     而绕开本就违纪律（理由抄在 FIX-LEDGER 的 OPT-4 行）。
 *   ⇒ 它省下的是"手敲四条＋手抄读数"，仍然要我（或你）按下回车。
 *
 * 用法：
 *   node scripts/gate.mjs              # 等价 --offline
 *   node scripts/gate.mjs --offline --skip vitest
 *   node scripts/gate.mjs --selftest   # 只验判据本身（零子进程、零出网）
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const VENV_PY = path.join(ROOT, "data-service", ".venv", "Scripts", "python.exe");
const PY = process.env.PY || (fs.existsSync(VENV_PY) ? VENV_PY : "python");
/** 用 node 直接指到本地入口，不经过 `npx`：Windows 下 spawn `.cmd` 需要 shell（EINVAL 那一形）。 */
const WEB = path.join(ROOT, "web");
const TSC_JS = path.join(WEB, "node_modules", "typescript", "bin", "tsc");
const VITEST_JS = path.join(WEB, "node_modules", "vitest", "vitest.mjs");
/** DS 套件统一把 tempfile 落点收进 gitignored `.tmp/gate`。
 * 本机历史上 `%TEMP%` 对 Python 子进程不可写时，tempfile 会回落到仓库根或 cwd，
 * 导致每次全量门禁都在 `data-service/` 留下上千个 `cr*`/`c3-*` 临时目录。 */
const GATE_TMP = path.join(ROOT, ".tmp", "gate");
const DS_TEST_ENV = { ...process.env, TEMP: GATE_TMP, TMP: GATE_TMP, TMPDIR: GATE_TMP };
function prepareGateTmp() {
  fs.rmSync(GATE_TMP, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  fs.mkdirSync(GATE_TMP, { recursive: true });
}
function cleanupGateTmp() {
  try {
    fs.rmSync(GATE_TMP, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch (e) {
    // 临时目录本身已 gitignored；清理失败不能把已通过的套件改判为失败。
    console.warn(`[gate] .tmp/gate 清理失败：${e instanceof Error ? e.message : String(e)}`);
  }
}
/** 要买额度的套件：不在离线闸里跑，也不许被静默算进 ② 的合计。
 * `test_p6_mcp.py` 也进这一列（CR10-11，11-03）＝它 `:93` 那枚 `get_quote(600519)` 是**无条件**
 * 真出网（成功失败都算通过，只记一条 `[网络项]` note ⇒ 套件 7/7 绿也照样买了），而 `:24-25`
 * （CR9-100）又把 `LIMITER_STATE_FILE` 指进临时目录 ⇒ 那一发不落任何一本账
 * （`test_leg_staleness.py:221` 就管这叫「账外账」）。所以「durable 读数是 0」证明不了没买。 */
export const LIVE_SUITES = new Set(["test_p0.py", "test_p1.py", "test_p6_mcp.py"]);

const VITEST_RE = [
  /Tests[^\n]*?(\d+) failed[^\n]*?(\d+) passed[^\n]*?\((\d+)\)/,
  /Tests\s+(\d+) passed\s+\((\d+)\)/,
];
const VITEST_FILES = /Test Files\s+(\d+) failed[^\n]*?(\d+) passed[^\n]*?\((\d+)\)|Test Files\s+(\d+) passed\s+\((\d+)\)/;
const SUITE_SUMMARY = [/=====\s*(\d+)\/(\d+)\s*通过\s*=====/, /==\s*[^=：\n]*：\s*(\d+)\/(\d+)\s*通过\s*==/];
const DOCS_NEW = /基线对账：NEW=(\d+)／KNOWN=(\d+)\/(\d+)/;
const DOCS_LINKS = /断链扫描[^\n]*?真引用([^\n]*)/;
const DOCS_TABLES = /表格扫描：表=(\d+) 数据行=(\d+) 错位=(\d+)/;

export function treeStamp({ sha, branch, dirty }) {
  return { sha: sha ?? null, branch: branch ?? null, dirtyPaths: Array.isArray(dirty) ? dirty.length : null };
}

export function offlineSuites(allFiles) {
  const known = new Set(allFiles);
  const missing = [...LIVE_SUITES].filter((f) => !known.has(f));
  return { offline: allFiles.filter((f) => !LIVE_SUITES.has(f)).sort(), liveListedButAbsent: missing };
}

/** ② 的汇总字面有两套；解析不出来必须交回 null 让调用方判红，不许当成 0/0 通过 */
export function parseSuiteSummary(text) {
  for (const re of SUITE_SUMMARY) {
    const m = re.exec(text);
    if (m) return { passed: Number(m[1]), total: Number(m[2]), shape: re.source.slice(0, 12) };
  }
  return null;
}

function fileCount(text) {
  const m = VITEST_FILES.exec(text);
  if (!m) return null;
  return m[1] !== undefined
    ? { failed: Number(m[1]), passed: Number(m[2]), total: Number(m[3]) }
    : { failed: 0, passed: Number(m[4]), total: Number(m[5]) };
}

export function parseVitestSummary(text) {
  const m1 = VITEST_RE[0].exec(text);
  const m2 = m1 ? null : VITEST_RE[1].exec(text);
  if (!m1 && !m2) return null;
  const files = fileCount(text);
  return m1
    ? { failed: Number(m1[1]), passed: Number(m1[2]), total: Number(m1[3]), files }
    : { failed: 0, passed: Number(m2[1]), total: Number(m2[2]), files };
}

export function parseDocsReadings(text) {
  const out = { newAlarms: null, known: null, baselineTotal: null, tables: null, linkLine: null };
  const n = DOCS_NEW.exec(text);
  if (n) out.newAlarms = Number(n[1]), (out.known = Number(n[2])), (out.baselineTotal = Number(n[3]));
  const t = DOCS_TABLES.exec(text);
  if (t) out.tables = { tables: Number(t[1]), rows: Number(t[2]), misaligned: Number(t[3]) };
  const l = DOCS_LINKS.exec(text);
  if (l) out.linkLine = l[1].trim();
  return out;
}

/** 汇总：任何一步 exit≠0、解析不出来、清单为空 ⇒ 整体红。空步骤表也红（恒绿闸那一形）。 */
export function aggregate(steps) {
  const red = steps.filter(
    (s) => s.exit !== 0 || s.unparsed || s.empty === true || s.skipped === "red",
  );
  return { red: red.map((s) => s.name), exit: red.length ? 1 : 0 };
}

function exec(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd ?? ROOT,
    env: opts.env ?? process.env,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    timeout: opts.timeout ?? 20 * 60 * 1000,
  });
  const stdout = r.stdout ?? "";
  const stderr = r.stderr ?? "";
  if (r.error) return { exit: 127, stdout, stderr, output: `${r.error.message}\n${stdout}${stderr}` };
  return { exit: r.status ?? 1, stdout, stderr, output: `${stdout}${stderr}` };
}

/** vitest 即使不在 TTY 上也照发 ANSI 转义（10-12 闸1 首跑实测：`\x1b[2m      Tests \x1b[22m \x1b[32m16 passed`）
 *  ⇒ 凡按字面行摘读数的解析都得先剥色，否则汇总"看着在、读不出"，闸就把全绿读成假红。 */
export function stripAnsi(text) {
  return String(text ?? "").replace(/\u001b\[[0-9;]*m/g, "");
}

const tail = (text, n = 3) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-n)
    .join(" ⏎ ");

/** 失败套件的逐枚 NG 行（CR10-8②，11-02）。
 *
 * 触发的那次读数：11-02 11:58 那把闸1 报「ds 离线逐套 29 套 1092/1094 红：
 * `test_backup_db.py：exit=1＋87/89`」——**那两枚是谁，回执里永远读不出来**，
 * 因为这一格只攒计数串。此后我单跑 3 次、按原序复跑 1 次都不再现，于是那枚红
 * 只能记成"未归因"。问题不在被测件，在这把尺。
 *
 * 口径不是新造的，抄同仓两处既有形状：`web/scripts/verify-all.mjs:130-134`
 * （NG 行与失败清单一律全保、**不参与 `slice(-14)` 截断**，理由写在 `:124-129`）
 * ＋`test-script/run-offline-ds-1018.py:37-38`。先 `stripAnsi`——10-12 那次就是
 * ANSI 色把汇总读成假红的。
 *
 * `ng` 全留到 40 枚为止，超出部分靠 `ngTotal` 说话（截断必须可见，
 * 违 C34 的那一形是"清单被静默变短"）。摘不到名字时至少交回 `tail`：
 * 「恒返回空的清单也算绿」是同一族病，反过来"红而空手"也不能出现。 */
export function failureExcerpt(output) {
  const lines = stripAnsi(String(output ?? ""))
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const ng = lines.filter(
    (l) =>
      /^(NG|FAIL|FAILED)\s/.test(l) ||
      /^[✗×]\s/.test(l) ||
      l.startsWith("[FAIL]") || // ds 那批离线套件的失败清单就是这个形（test_backup_db.py 末尾）
      /^- \S/.test(l), // verify-all 认的另一形：逐条失败清单
  );
  return { ng: ng.slice(0, 40), ngTotal: ng.length, tail: lines.slice(-3).join(" ⏎ ") };
}

/** ⑦（11-03）：`docs-scan.py --selftest` 的读数是**开头那行汇总**，不是末行——
 * 它汇总之后还会逐条打 `样本断链: …`（那是尺自己的样本，共 5 条），而 `tail(...,1)`
 * 取的是最后一条非空行，于是回执里那格永远写着「样本断链: … history/gone.md」＝一条假读数。
 * 判定一直用 exit（是对的），坏的只是被抄进账的那句字。找不到汇总行才退回末行。 */
const selftestReading = (text) =>
  /^SELFTEST\s+(?:PASS|FAIL).*$/m.exec(stripAnsi(text))?.[0]?.trim() ?? tail(text, 1);

/** 北京时刻（回执命名与抬头都用它——全站账面的钟点口径） */
export function beijingStamp(d = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const g = (t) => parts.find((x) => x.type === t)?.value ?? "00";
  return `${g("month")}${g("day")}-${g("hour")}${g("minute")}`;
}

function receiptPath() {
  const dir = path.join(ROOT, "data-service", "runtime");
  fs.mkdirSync(dir, { recursive: true });
  const taken = fs
    .readdirSync(dir)
    .map((f) => /^gate1-(\d+)-/.exec(f))
    .filter(Boolean)
    .map((m) => Number(m[1]));
  const n = taken.length ? Math.max(...taken) + 1 : 1;
  return path.join(dir, `gate1-${n}-${beijingStamp()}.out`);
}

export function runOffline({ skip = new Set() } = {}) {
  const steps = [];
  const push = (s) => {
    steps.push(s);
    const flag = s.exit === 0 && !s.unparsed && s.empty !== true ? "OK " : "红 ";
    console.log(`${flag} ${s.name.padEnd(26)} exit=${s.exit} ${s.reading ?? ""}`);
  };

  const sha = exec("git", ["rev-parse", "HEAD"]).output.trim();
  const branch = exec("git", ["rev-parse", "--abbrev-ref", "HEAD"]).output.trim();
  const dirty = exec("git", ["status", "--porcelain"]).output.split(/\r?\n/).filter(Boolean);
  console.log(
    `== 闸1（${PY === VENV_PY ? "venv python" : "PATH python"}／node ${process.version}）对着的树：` +
      `${branch} ${sha.slice(0, 7)} dirty=${dirty.length}`,
  );

  const t0 = Date.now();
  if (skip.has("tsc")) push({ name: "tsc（跳过）", exit: 0, skipped: true });
  else if (!fs.existsSync(TSC_JS)) push({ name: "tsc --noEmit", exit: 1, reading: `入口不在：${TSC_JS}` });
  else {
    const r = exec(process.execPath, [TSC_JS, "--noEmit"], { cwd: WEB });
    push({ name: "tsc --noEmit", exit: r.exit, reading: r.exit ? tail(r.output, 6) : "0 error" });
  }

  if (skip.has("vitest")) push({ name: "vitest（跳过）", exit: 0, skipped: true });
  else if (!fs.existsSync(VITEST_JS)) push({ name: "vitest run", exit: 1, reading: `入口不在：${VITEST_JS}` });
  else {
    const r = exec(process.execPath, [VITEST_JS, "run"], { cwd: WEB, timeout: 30 * 60 * 1000 });
    const p = parseVitestSummary(stripAnsi(`${r.stdout}${r.stderr}`));
    push({
      name: "vitest run",
      exit: r.exit,
      unparsed: !p,
      reading: p
        ? `${p.passed}/${p.total} 通过（failed=${p.failed}${p.files ? `｜文件 ${p.files.passed}/${p.files.total}` : ""}）`
        : `汇总解析不出来：${tail(r.output)}`,
    });
  }

  const testDir = path.join(ROOT, "data-service", "tests");
  const files = fs.existsSync(testDir) ? fs.readdirSync(testDir).filter((f) => /^test_.*\.py$/.test(f)) : [];
  const { offline, liveListedButAbsent } = offlineSuites(files);
  if (skip.has("ds")) push({ name: "ds 离线逐套（跳过）", exit: 0, skipped: true });
  else {
    prepareGateTmp();
    let sum = 0,
      tot = 0,
      unparsedCount = 0;
    const per = [];
    const bad = [];
    for (const f of offline) {
      const r = exec(PY, [path.join("tests", f)], {
        cwd: path.join(ROOT, "data-service"),
        env: DS_TEST_ENV,
      });
      const p = parseSuiteSummary(stripAnsi(r.stdout));
      // 三种红各自点名，不互相遮蔽（10-12 实钻：exit≠0 与"解析不出"会同时发生）
      const reasons = [];
      if (r.exit !== 0) reasons.push(`exit=${r.exit}`);
      if (!p) reasons.push("汇总解析不出");
      else if (p.passed !== p.total) reasons.push(`${p.passed}/${p.total}`);
      // CR10-8②：红的那一把才摘 NG 名（成功套件不摘＝不往回执里塞无关行）
      const ex = reasons.length ? failureExcerpt(r.output) : null;
      per.push({
        file: f,
        exit: r.exit,
        passed: p?.passed ?? null,
        total: p?.total ?? null,
        ...(ex ? { ng: ex.ng, ngTotal: ex.ngTotal, tail: ex.tail } : {}),
      });
      if (reasons.length) {
        const who = ex
          ? ex.ng.length
            ? ` 红枚：${ex.ng.slice(0, 6).join(" ／ ")}`
            : ` 没摘到 NG 行，末三行：${ex.tail}`
          : "";
        bad.push(`${f}：${reasons.join("＋")}${who}`);
      }
      if (!p) unparsedCount += 1;
      if (p) {
        sum += p.passed;
        tot += p.total;
      }
    }
    cleanupGateTmp();
    push({
      name: "ds 离线逐套",
      exit: bad.length || offline.length === 0 || liveListedButAbsent.length ? 1 : 0,
      empty: offline.length === 0,
      unparsed: unparsedCount > 0,
      suites: per,
      reading:
        offline.length === 0
          ? "清单为空（tests/ 一个离线套件都没扫到）"
          : `${offline.length} 套 ${sum}/${tot}${unparsedCount ? `｜解析不出 ${unparsedCount} 枚` : ""}${
              bad.length ? ` 红：${bad.join(",")}` : ""
            }` +
            `${liveListedButAbsent.length ? `（③名单里的 ${liveListedButAbsent.join(",")} 在 tests/ 里没找到）` : ""}`,
    });
  }

  if (skip.has("docs")) push({ name: "docs 闸（跳过）", exit: 0, skipped: true });
  else {
    const b = exec(PY, [path.join("scripts", "docs-scan.py"), "--baseline", "--print"]);
    const s = exec(PY, [path.join("scripts", "docs-scan.py"), "--selftest"]);
    const l = exec(PY, [path.join("scripts", "docs-scan.py")]);
    const read = parseDocsReadings(stripAnsi(b.output));
    push({
      name: "docs 基线对账",
      exit: b.exit,
      unparsed: read.newAlarms === null,
      reading:
        read.newAlarms === null
          ? `解析不出来：${tail(b.output)}`
          : `NEW=${read.newAlarms}／KNOWN=${read.known}/${read.baselineTotal}` +
            (read.tables ? `｜表格 ${read.tables.tables}·${read.tables.rows}·错位 ${read.tables.misaligned}` : ""),
    });
    push({ name: "docs selftest", exit: s.exit, reading: selftestReading(s.output) });
    push({ name: "docs 断链", exit: l.exit, reading: read.linkLine ? `引用 ${read.linkLine.slice(0, 60)}` : tail(l.output, 1) });
  }

  const agg = aggregate(steps);
  const skipped = steps.filter((s) => s.skipped === true).map((s) => s.name);
  const elapsed = Math.round((Date.now() - t0) / 1000);
  console.log(
    `\n== 闸1 汇总：${agg.red.length ? `红 ${agg.red.length} 枚 ⇒ ${agg.red.join("、")}` : "全绿"}` +
      `（用时 ${elapsed}s${skipped.length ? `｜**跳过了 ${skipped.length} 步：${skipped.join("、")}**，这份回执不等于全量` : ""}）`,
  );
  const file = receiptPath();
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        atBeijing: beijingStamp(),
        tree: treeStamp({ sha, branch, dirty }),
        py: PY,
        node: process.version,
        elapsedS: elapsed,
        steps,
        skipped,
        aggregate: agg,
      },
      null,
      1,
    ) + "\n",
    "utf8",
  );
  console.log(`回执：${path.relative(ROOT, file)}`);
  return agg.exit;
}

export function selftest() {
  const checks = [];
  const ck = (name, cond) => {
    checks.push(cond);
    console.log(`  ${cond ? "PASS" : "FAIL"} ${name}`);
  };

  ck("两套汇总字面都解析得出来（② 的历史形与现形）",
    parseSuiteSummary("===== 42/42 通过 =====")?.passed === 42 &&
      parseSuiteSummary("== 基金定期报告解析单测：7/7 通过 ==")?.total === 7);
  ck("解析不出来交回 null，不当成 0/0 通过", parseSuiteSummary("no summary here") === null);
  ck("带 ANSI 转义的 vitest 收尾行：剥色后才读得出来（闸1 首跑就是被它假红的）",
    parseVitestSummary(stripAnsi("\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[32m16 passed\u001b[39m\u001b[22m\u001b[90m (16)\u001b[39m")).total === 16);
  ck("不剥色时确实读不出来（证明上面那枚样本不是白给的）",
    parseVitestSummary("\u001b[2m      Tests \u001b[22m 16 passed (16)") === null);
  ck("北京时刻的字面形（回执文件名用它）", /^\d{4}-\d{4}$/.test(beijingStamp(new Date())));
  ck("Test Files 那一行也摘得出来（账上的 ① 是「测试数/文件数」两半）",
    parseVitestSummary(stripAnsi("\u001b[2m Test Files \u001b[22m \u001b[32m47 passed\u001b[39m\u001b[22m\u001b[90m (47)\u001b[39m\nTests 393 passed (393)")).files.total === 47);
  ck("vitest 两种收尾行都读得出",
    parseVitestSummary("Tests  3 failed | 371 passed (374)")?.failed === 3 &&
      parseVitestSummary("Tests  374 passed (374)")?.total === 374);
  ck("docs 读数：NEW／KNOWN／表格三枚都摘出来",
    parseDocsReadings("== 基线对账：NEW=0／KNOWN=21/21 ==\n== 表格扫描：表=43 数据行=443 错位=0 ==").newAlarms === 0);
  // ---------- ⑦（11-03）：selftest 那格的取行 ----------
  const ST_OUT =
    "SELFTEST PASS（41 判据）  broken=5 refs={'append': 4}\n" +
    "  样本断链: docs/CODE-REVIEW.md: 「追加九百九十九」在任何标题里都不存在\n" +
    "  样本断链: docs/FIX-LEDGER.md: 链接目标不存在 history/gone.md\n";
  ck("⑦ selftest 读数取开头那行汇总（不是尺自己那五条样本的末条）",
    selftestReading(ST_OUT) === "SELFTEST PASS（41 判据）  broken=5 refs={'append': 4}");
  ck("🔁 反向：旧写法（`tail(...,1)`）在这份输出上确实交出样本行＝证明上面那枚断言不是白给的",
    tail(ST_OUT, 1) === "样本断链: docs/FIX-LEDGER.md: 链接目标不存在 history/gone.md");
  ck("🔁 汇总行不在时退回末行（不许读成空字符串＝静默丢读数）",
    selftestReading("some error\nno summary line\n") === "no summary line");

  // ---------- CR10-8②：这把尺自己的牙齿（红而无名＝等于没红过） ----------
  ck("失败套件的 NG 行与 [FAIL] 清单全留、色已剥（此前只留计数，11-02 那两枚永远读不出）",
    (() => {
      const ex = failureExcerpt(
        "\u001b[31mNG \u001b[39m备份份数==1\nNG ② runs==1\n[FAIL] 目录里快照份数==1  <- 2\n" +
          "  - test_x 那条也是失败清单\n===== 87/89 通过 =====",
      );
      return (
        ex.ng.length === 4 &&
        ex.ngTotal === 4 &&
        ex.ng.every((l) => !l.includes("\u001b")) &&
        ex.ng.some((l) => l.startsWith("[FAIL]")) &&
        ex.ng.some((l) => l.startsWith("- test_x"))
      );
    })());
  ck("🔁 反向：正文里一枚 NG 都摘不到、但仍判红时，至少交回末三行（红不许空手）",
    (() => {
      const ex = failureExcerpt("Traceback (most recent call last):\nsqlite.OperationalError: locked\n===== 87/89 通过 =====");
      return ex.ng.length === 0 && ex.tail.includes("87/89") && ex.tail.includes("locked");
    })());
  ck("🔁 反向：成功套件不许顺手交出 NG 清单（否则「红」与「绿而有害」同形）",
    failureExcerpt("OK 一切正常\n===== 89/89 通过 =====").ng.length === 0);

  // ⚠️ 11-03（CR10-11）：下面这三枚旧断言把名单的**内容**（"两套"＝p0＋p1）写死了，
  // 于是"往名单里补一枚付费套件"这件事本身会让 selftest 假红——尺不该钉住自己的输入。
  // 换成按性质判：名单里的每一枚都不许出现在离线清单里，少了谁要逐枚点名。
  const paidList = [...LIVE_SUITES].sort();
  const mixed = offlineSuites([...LIVE_SUITES, "test_g6_hk.py"]);
  ck("付费名单里的每一枚都绝不进离线清单（名单里有几枚都算）",
    mixed.offline.length === 1 &&
      mixed.offline[0] === "test_g6_hk.py" &&
      paidList.every((f) => !mixed.offline.includes(f)));
  ck("🔁 `test_p6_mcp.py` 必须在付费名单里——漏出去＝每跑一次闸1 白买一发真报价（且读不到账）",
    LIVE_SUITES.has("test_p6_mcp.py"));
  ck("tests/ 里少了名单上的套件要逐枚说出来",
    offlineSuites(["test_g6_hk.py"]).liveListedButAbsent.slice().sort().join(",") === paidList.join(","));

  ck("清单为空＝红（恒返 0 的批跑器那一形）", aggregate([{ name: "ds", exit: 0, empty: true }]).exit === 1);
  ck("exit≠0＝红", aggregate([{ name: "tsc", exit: 2 }]).exit === 1);
  ck("汇总解析不出来＝红，哪怕 exit=0", aggregate([{ name: "vitest", exit: 0, unparsed: true }]).exit === 1);
  ck("名单里的文件不见了＝红，不静默少跑（名单有几枚就点名几枚）",
    offlineSuites(["test_g6_hk.py"]).liveListedButAbsent.length === LIVE_SUITES.size);
  ck("全绿时整体 0", aggregate([{ name: "tsc", exit: 0 }, { name: "ds", exit: 0, empty: false }]).exit === 0);
  ck("抬头只报 bool/长度意义上的 dirty 数",
    treeStamp({ sha: "abc", branch: "dev", dirty: ["a", "b"] }).dirtyPaths === 2);

  console.log(`\nselftest ${checks.filter(Boolean).length}/${checks.length} PASS`);
  return checks.every(Boolean) ? 0 : 1;
}

function main(argv) {
  if (argv.includes("--selftest")) return selftest();
  const skip = new Set();
  const i = argv.indexOf("--skip");
  if (i >= 0) (argv[i + 1] || "").split(",").forEach((s) => s && skip.add(s.trim()));
  // 这条定档本身**没有被推翻**：默认仍＝人工到场执行，理由（限流误读、重复买额度）一字不动。
  // 现值更正（11-02）＝主人那句「我要求你自动化，因为我需要睡觉」只在**本机夜跑（机器保证不关）**
  // 这一形上允许排一次性自动化；当晚跑的是 `data-service/runtime/full-night-1102.py`，件自带
  // 「哨兵已 DONE 即拒跑」＋判据从回执字面导出（解析不出即 RED，不兜绿）。沿革与读数＝
  // FIX-LEDGER 状态卡 11-02 12:0x 那行（其下指向 11-02 明细节的归档件）。
  if (argv.includes("--live")) {
    console.log("闸1 只有 --offline 这一档：③④ 要买上游额度，10-09 已定档＝人工到场执行（不排自动化）。");
    return 2;
  }
  return runOffline({ skip });
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) process.exit(main(process.argv.slice(2)));
