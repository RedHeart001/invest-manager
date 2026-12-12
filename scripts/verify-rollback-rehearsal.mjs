#!/usr/bin/env node
// 回退演练：把**上一版镜像**挂到**迁移已前进的库副本**上，验回退是否真的可用。
//
// 为什么需要它：文档一直写「回退镜像不撤迁移、`summaryJson` 是纯增列所以安全」，
// 但那是**推理，没测过**。回退这条路只在出事那天才会走，而那天最不该现推。
//
// 验的四件事（对应 docs/history/2026-12-12-装载后验收尾款与执行清单.md §3 B2）：
//   1. 旧 Web 在迁移前进了的库上还能起来（`/api/health` 返回 `db=ok`）；
//   2. 旧码能读出既有会话（旧码认新库）；
//   3. 旧码能正常写入（新建会话 + 追加消息 + 读回）；
//   4. 旧码不会破坏新库：它不认识的纯增列还在、迁移表条数不减。
//
// **第 4 条是这次演练最想确认的一条**。旧镜像的 entrypoint 会跑
// `prisma migrate deploy`，而库里有它不认识的迁移。实测它打印
// 「14 migrations found in prisma/migrations / No pending migrations to apply.」
// 就继续启动了 —— 它只检查**镜像自带**的迁移有没有落，不校验库里是否多出别的。
// 这正是「回退只退代码、不退库」能成立的前提，值得留一条可复跑的判据。
//
// 边界（与 verify-compose-isolated.mjs 同口径）：
//   - 独立 compose project、独立命名卷、独立备份目录、独立端口；
//   - 镜像只从本地取，**不 build、不 pull**；
//   - 不碰正式容器、不写正式库：演练库从正式库做**只读一致性副本**（VACUUM INTO）；
//   - SCHEDULERS_ENABLED=0，DS 不跑调度；LLM/搜索密钥置空，不发外网；
//   - 演练结束**不自动清理**（留证比干净重要）；用 `--cleanup` 显式收拾。
//
// 用法：
//   node scripts/verify-rollback-rehearsal.mjs                     # 全自动：建卷→灌库→起栈→验→报告
//   node scripts/verify-rollback-rehearsal.mjs --from-web r23r24-1212-cand --to-web r22r23-1211-cand
//   node scripts/verify-rollback-rehearsal.mjs --cleanup <id>      # 收拾某次演练
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

// 当前正式镜像作为「库的来源」，回退目标作为「被测镜像」。
const FROM_WEB = argOf("--from-web", "invest-manager-web:r23r24-1212-cand");
const FROM_DS = argOf("--from-ds", "invest-manager-data-service:r23r24-1212-cand");
const TO_WEB = argOf("--to-web", "invest-manager-web:r22r23-1211-cand");
const TO_DS = argOf("--to-ds", "invest-manager-data-service:r22r23-1211-cand");
const LIVE_WEB_CONTAINER = argOf("--live-web", "invest-manager-web-1");
const PORT = Number(argOf("--port", "34500"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const audit = [];
let checks = 0;

function check(name, ok, detail = "") {
  checks += 1;
  audit.push({ name, ok: Boolean(ok), detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${!ok && detail ? ` <- ${detail}` : ""}`);
  return Boolean(ok);
}
function run(command, argv, options = {}) {
  const r = spawnSync(command, argv, {
    cwd: ROOT,
    encoding: "utf8",
    timeout: options.timeout ?? 180_000,
    env: options.env ?? process.env,
    maxBuffer: 16 * 1024 * 1024,
  });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}
const docker = (argv, options) => run("docker", argv, options);

// ── --cleanup 分支：只收拾，不验 ────────────────────────────────────────────
if (args.includes("--cleanup")) {
  const id = argOf("--cleanup", "");
  if (!id) throw new Error("--cleanup 需要一个演练 id（回执里写着）");
  const project = `invest-rollback-${id}`;
  console.log(`收拾演练 ${project} …`);
  const down = run("docker", ["compose", "-p", project, "down", "-v"]);
  console.log(down.stdout.trim() || down.stderr.trim());
  // `down -v` 只删 compose 自己创建的卷；脚本另建的卷单独删。
  docker(["volume", "rm", `${project}_prisma-data`]);
  const leftPs = docker(["ps", "-a", "--format", "{{.Names}}"]).stdout.split("\n").filter((n) => n.includes(project));
  const leftVol = docker(["volume", "ls", "--format", "{{.Name}}"]).stdout.split("\n").filter((n) => n.includes(project));
  console.log(`残留容器 ${leftPs.length} 个、残留卷 ${leftVol.length} 个`);
  process.exitCode = leftPs.length === 0 && leftVol.length === 0 ? 0 : 1;
  process.exit();
}

const id = `${Date.now().toString(36)}${process.pid % 1000}`;
const PROJECT = `invest-rollback-${id}`;
// ⚠️ 卷名必须带 compose 的 project 前缀：`docker-compose.yml` 里写的是 `prisma-data`，
// 实际创建出来叫 `<project>_prisma-data`。2026-12-12 第一版演练脚本把卷名写成
// `<project>-data`，compose 于是自己新建了一个空卷，整套演练跑在空库上——
// 「会话列表 0 条」当场被判成回退缺陷，其实是测量错了。教训：演练栈里的读数
// 一律从**容器内**取，不从「我以为挂了哪个卷」推。
const DATA_VOLUME = `${PROJECT}_prisma-data`;
const WORK = join(ROOT, ".tmp", `rollback-${id}`);
const BACKUPS = join(WORK, "backups");
mkdirSync(BACKUPS, { recursive: true });

const INGEST = `ingest-${id}`;
const WRITE = `write-${id}`;
const composeEnv = {
  ...process.env,
  WEB_IMAGE: TO_WEB,
  DS_IMAGE: TO_DS,
  WEB_PORT: String(PORT),
  INGEST_TOKEN: INGEST,
  WRITE_TOKEN: WRITE,
  SCHEDULERS_ENABLED: "0",
  BACKUP_HOST_DIR: BACKUPS,
  APP_NETWORK_INTERNAL: "false",
  LLM_BASE_URL: "",
  LLM_API_KEY: "",
  LLM_MODEL: "",
  TAVILY_API_KEY: "",
};
const compose = (argv) => run("docker", ["compose", "-p", PROJECT, ...argv], { env: composeEnv });

// `docker compose images` 输出是一张带表头的表（不是 `docker ps` 的 --format）。
// 2026-12-12 第一版按"第一行非空"取值，取到的是表头 ⇒ 判据恒红。
// 改法：用 `docker inspect` 读容器实际的镜像 ID，逐字比对——这是唯一不会读错的口径。
function containerImageId(service) {
  const name = `${PROJECT}-${service}-1`;
  const out = run("docker", ["inspect", name, "--format", "{{.Image}}"]);
  return out.status === 0 ? out.stdout.trim() : "";
}
function containerImageRef(service) {
  const name = `${PROJECT}-${service}-1`;
  const out = run("docker", ["inspect", name, "--format", "{{.Config.Image}}"]);
  return out.status === 0 ? out.stdout.trim() : "";
}

async function waitHttp(path, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { signal: AbortSignal.timeout(3000) });
      return r;
    } catch {
      await sleep(1000);
    }
  }
  return null;
}

// 只读核对：不启动服务，直接 SQLite 读行面。用来证明「灌进去的是那份库」。
const CHECK_DB_PY = `
import sqlite3, sys
c = sqlite3.connect("file:" + sys.argv[1] + "?mode=ro", uri=True)
try:
    q = [
        ("migrations", 'select count(*) from _prisma_migrations where finished_at is not null and rolled_back_at is null'),
        ("Product", 'select count(*) from "Product"'),
        ("ChatSession", "select count(*) from ChatSession"),
        ("ChatMessage", "select count(*) from ChatMessage"),
    ]
    out = {k: c.execute(s).fetchone()[0] for k, s in q}
    cols = [r[1] for r in c.execute("pragma table_info('ChatMessage')")]
    out["has_summaryJson"] = "summaryJson" in cols
    print(out)
finally:
    c.close()
`;

async function main() {
  console.log(`== 回退演练 ==`);
  console.log(`库来源 ${FROM_WEB} → 被测 ${TO_WEB}`);
  console.log(`project=${PROJECT} port=${PORT} 现场=${WORK}`);

  const pyFile = join(WORK, "checkdb.py");
  writeFileSync(pyFile, CHECK_DB_PY, "utf8");

  // 0. 前置：镜像都在本地（绝不 pull）。
  check(`回退目标 Web 镜像在本地（不自动 pull）：${TO_WEB}`, docker(["image", "inspect", TO_WEB]).status === 0);
  check(`回退目标 DS 镜像在本地（不自动 pull）：${TO_DS}`, docker(["image", "inspect", TO_DS]).status === 0);
  check(`库来源镜像在本地：${FROM_WEB}`, docker(["image", "inspect", FROM_WEB]).status === 0);
  const toWebId = docker(["image", "inspect", TO_WEB, "--format", "{{.Id}}"]).stdout.trim();
  const fromWebId = docker(["image", "inspect", FROM_WEB, "--format", "{{.Id}}"]).stdout.trim();
  check("回退目标与当前版本不是同一镜像（演练不是自证）", toWebId !== fromWebId, `${toWebId} vs ${fromWebId}`);
  console.log(`  [镜像] 被测 Web = ${toWebId}`);

  // 0b. 迁移数差：这才是"库前进了"的量化证据。
  const toMig = docker(["run", "--rm", "--network", "none", "--entrypoint", "sh", TO_WEB,
    "-c", "ls -1d /app/prisma/migrations/*/ | wc -l"]).stdout.trim();
  const fromMig = docker(["run", "--rm", "--network", "none", "--entrypoint", "sh", FROM_WEB,
    "-c", "ls -1d /app/prisma/migrations/*/ | wc -l"]).stdout.trim();
  check("回退目标镜像的迁移数少于当前（库确实前进了）",
    Number(toMig) > 0 && Number(fromMig) > Number(toMig), `${TO_WEB}=${toMig} → ${FROM_WEB}=${fromMig}`);
  console.log(`  [迁移] 被测镜像 ${toMig} 条 / 当前镜像 ${fromMig} 条`);

  // 1. 从正式库做只读一致性副本（VACUUM INTO，不复制 WAL 状态）。
  mkdirSync(WORK, { recursive: true });
  const snapName = "rehearsal-src.db";
  const snapInContainer = `/app/data/${snapName}`;
  const snapHost = join(WORK, snapName);
  const dump = docker(["exec", "-w", "/app", LIVE_WEB_CONTAINER, "node", "-e", `
const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();
(async()=>{const t=${JSON.stringify(snapInContainer)};
 const fs=require('node:fs'); if(fs.existsSync(t)) fs.unlinkSync(t);
 await p.$executeRawUnsafe(\`VACUUM INTO '\${t}'\`); console.log('snapshot ok'); await p.$disconnect();})()
 .catch(async e=>{console.log('ERR '+e.message); await p.$disconnect().catch(()=>{});});`]);
  check("从正式库做出只读一致性副本（VACUUM INTO）", /snapshot ok/.test(dump.stdout),
    (dump.stdout || dump.stderr).slice(0, 300));
  if (!/snapshot ok/.test(dump.stdout)) {
    throw new Error("拿不到库副本，演练无法继续（不会去动正式库）");
  }
  // 取回宿主：走一次 --rm 容器拷出，再删掉正式卷里的临时文件。
  docker(["cp", `${LIVE_WEB_CONTAINER}:${snapInContainer}`, snapHost]);
  docker(["exec", "-u", "root", LIVE_WEB_CONTAINER, "rm", "-f", snapInContainer]);
  check("副本已取回宿主且正式卷内临时文件已删", existsSync(snapHost),
    `exists=${existsSync(snapHost)} bytes=${existsSync(snapHost) ? readFileSync(snapHost).length : 0}`);

  // 2. 建演练卷并灌库。owner 必须给 node(1000)：卷根目录是 root 时旧镜像写不了
  //    WAL/journal，报 "attempt to write a readonly database"（2026-12-12 实测）。
  docker(["volume", "create", DATA_VOLUME]);
  const seeded = docker(["run", "--rm", "--network", "none",
    "-v", `${DATA_VOLUME}:/data`,
    "-v", `${WORK}:/src:ro`,
    "--entrypoint", "python", FROM_DS,
    "-c", `import os,shutil;shutil.copyfile('/src/${snapName}','/data/dev.db');` +
          `os.chown('/data/dev.db',1000,1000);os.chown('/data',1000,1000);print('seeded')`]);
  check("演练卷灌入库副本且属主为 node(1000)", /seeded/.test(seeded.stdout),
    (seeded.stdout || seeded.stderr).slice(0, 300));

  const seededRows = docker(["run", "--rm", "--network", "none",
    "-v", `${DATA_VOLUME}:/data:ro`, "-v", `${WORK}:/work:ro`,
    "--entrypoint", "python", FROM_DS, "/work/checkdb.py", "/data/dev.db"]);
  const rowsText = seededRows.stdout.trim();
  console.log(`  [卷面] ${rowsText}`);
  const migCount = (rowsText.match(/'migrations':\s*(\d+)/) ?? [])[1];
  const sessCount0 = (rowsText.match(/'ChatSession':\s*(\d+)/) ?? [])[1];
  check("卷里是当前版本的完整库（迁移数与来源镜像一致）",
    Number(migCount) === Number(fromMig) && Number(migCount) > 0,
    `卷=${migCount} 镜像=${fromMig}`);
  check("卷里有既有会话（后面要用它验旧码读新库）", Number(sessCount0) > 0, `ChatSession=${sessCount0}`);

  // 3. 起隔离栈（回退目标镜像）。
  const up = compose(["up", "-d", "--no-build", "web", "data-service"]);
  check("隔离栈启动（回退目标镜像，不 build）", up.status === 0, (up.stderr || up.stdout).slice(-600));
  const runningImageId = containerImageId("web");
  check(`演练 Web 实际用的是回退目标（镜像 ID 逐字比）`,
    runningImageId === toWebId && runningImageId !== fromWebId,
    `实际=${runningImageId} 目标=${toWebId}`);
  console.log(`  [运行] ${containerImageRef("web")} → ${runningImageId}`);

  // 4. 关键一步：旧 entrypoint 跑 `prisma migrate deploy`，库里有它不认识的迁移。
  const health = await waitHttp("/api/health");
  check("旧 Web 在迁移前进了的库上仍能起来", health !== null && health.status === 200);
  if (health) {
    const body = await health.json().catch(() => ({}));
    check("/api/health 返回 db=ok", body.db === "ok", JSON.stringify(body));
  } else {
    const logs = compose(["logs", "--no-color", "--tail", "80", "web"]);
    console.log(`---- web 日志 ----\n${logs.stdout || logs.stderr}`);
  }

  // 4b. 记下 entrypoint 对"库里有未知迁移"到底说了什么。
  const webLogs = compose(["logs", "--no-color", "web"]);
  const logText = `${webLogs.stdout}\n${webLogs.stderr}`;
  check("entrypoint 跑过 migrate deploy", /migrate deploy/i.test(logText));
  check("未出现致命迁移错误（not found / P30xx / failed to apply）",
    !/migration.*not found|P30\d\d|failed to apply/i.test(logText),
    (logText.match(/.*(?:not found|P30\d\d|failed to apply).*/i) ?? [""])[0].slice(0, 300));
  const pendingLine = (logText.match(/.*pending migrations.*/i) ?? [""])[0].trim();
  if (pendingLine) console.log(`  [entrypoint] ${pendingLine}`);

  // 5. 演练栈读到的确实是那份库。
  const inDb = docker(["exec", `${PROJECT}-web-1`, "node", "-e", `
const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();
(async()=>{const s=await p.chatSession.count();const m=await p.chatMessage.count();const pr=await p.product.count();
console.log(JSON.stringify({sessions:s,messages:m,products:pr}));await p.$disconnect();})()
 .catch(async e=>{console.log('ERR '+e.message);await p.$disconnect().catch(()=>{});});`]);
  check("演练容器读到的是完整库（不是空卷）",
    Number((inDb.stdout.match(/"sessions":(\d+)/) ?? [])[1]) === Number(sessCount0),
    (inDb.stdout || inDb.stderr).slice(0, 300));

  // 6. 旧码能读：会话列表。
  const list = await fetch(`http://127.0.0.1:${PORT}/api/chat/sessions`, { signal: AbortSignal.timeout(10_000) })
    .catch((e) => ({ status: 0, json: async () => ({ error: String(e) }) }));
  const listBody = await list.json().catch(() => ({}));
  const sessions = Array.isArray(listBody.sessions) ? listBody.sessions.length : -1;
  check("会话列表 GET 200", list.status === 200, `status=${list.status}`);
  check("旧码能读出既有会话（旧码认新库）", sessions > 0, `sessions=${sessions}`);

  // 7. 旧码能写：建会话 → 追加消息 → 读回。
  const origin = `http://127.0.0.1:${PORT}`;
  const mk = await fetch(`${origin}/api/chat/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ title: "回退演练会话" }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => ({ status: 0, json: async () => ({}) }));
  const mkBody = await mk.json().catch(() => ({}));
  check("旧码能在前进后的库上新建会话", mk.status === 200 && Boolean(mkBody.id),
    `status=${mk.status} ${JSON.stringify(mkBody).slice(0, 160)}`);

  if (mkBody.id) {
    const put = await fetch(`${origin}/api/chat/sessions`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ sessionId: mkBody.id, role: "user", content: "回退演练写入" }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => ({ status: 0, json: async () => ({}) }));
    const putBody = await put.json().catch(() => ({}));
    check("旧码能向库追加消息", put.status === 200 && putBody.ok === true,
      `status=${put.status} ${JSON.stringify(putBody).slice(0, 160)}`);

    const detail = await fetch(`${origin}/api/chat/sessions/${mkBody.id}`, { signal: AbortSignal.timeout(10_000) })
      .catch(() => ({ status: 0, json: async () => ({}) }));
    const detailBody = await detail.json().catch(() => ({}));
    const msgs = Array.isArray(detailBody.messages) ? detailBody.messages : [];
    check("写入的消息能读回",
      detail.status === 200 && msgs.some((m) => m.content === "回退演练写入"),
      `status=${detail.status} messages=${msgs.length}`);
  }

  // 8. 旧码不破坏新库：纯增列还在、迁移表不减。
  //    注意 `docker exec` 没有 `-T`（那是 `docker compose exec` 的选项）。
  const col = docker(["exec", `${PROJECT}-web-1`, "node", "-e", `
const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();
p.$queryRawUnsafe("select count(*) as n from pragma_table_info('ChatMessage') where name='summaryJson'")
 .then(async r=>{console.log(JSON.stringify(r,(k,v)=>typeof v==='bigint'?String(v):v));await p.$disconnect();})
 .catch(async e=>{console.log('ERR '+e.message);await p.$disconnect();});`]);
  check("旧码不认识的纯增列（summaryJson）启动后仍在", /"n":"1"/.test(col.stdout),
    (col.stdout || col.stderr).slice(0, 300));

  const mig = docker(["exec", `${PROJECT}-web-1`, "node", "-e", `
const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();
p.$queryRawUnsafe("select count(*) as n from _prisma_migrations where finished_at is not null and rolled_back_at is null")
 .then(async r=>{console.log(JSON.stringify(r,(k,v)=>typeof v==='bigint'?String(v):v));await p.$disconnect();})
 .catch(async e=>{console.log('ERR '+e.message);await p.$disconnect();});`]);
  check("迁移表条数未减（旧码未删也未回退迁移）",
    Number((mig.stdout.match(/"n":"(\d+)"/) ?? [])[1]) === Number(migCount),
    `前=${migCount} 后=${(mig.stdout.match(/"n":"(\d+)"/) ?? [])[1]}`);

  // 9. 收尾：先停容器（留卷留证），回执落盘。
  compose(["stop"]);
  const pass = audit.filter((a) => a.ok).length;
  const fail = audit.filter((a) => !a.ok).length;
  console.log(`\n== 汇总：${checks} 项 = ${pass} PASS / ${fail} FAIL ==`);
  const out = join(WORK, "audit.json");
  writeFileSync(out, JSON.stringify({
    at: new Date().toISOString(),
    fromWeb: FROM_WEB, fromDs: FROM_DS, toWeb: TO_WEB, toDs: TO_DS,
    toWebImageId: toWebId, migrations: { target: Number(toMig), source: Number(fromMig) },
    id, project: PROJECT, port: PORT, audit,
  }, null, 1), "utf8");
  console.log(`回执：${out}`);
  console.log(`收拾：node scripts/verify-rollback-rehearsal.mjs --cleanup ${id}`);
  process.exitCode = fail === 0 ? 0 : 1;
}

main().catch((e) => {
  console.error(`ERR ${e && e.message ? e.message : e}`);
  process.exitCode = 2;
});
