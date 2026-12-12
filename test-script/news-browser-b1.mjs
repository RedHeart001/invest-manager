#!/usr/bin/env node
// /news 真实浏览器验收（B1）。用 Chrome DevTools Protocol 驱动本机真实 Chrome。
//
// 为什么不用 playwright/puppeteer：仓库没有这两个依赖，装它们要动 package.json 与
// 锁文件、要联网下载浏览器，为四条验收改供应链不值得。CDP 是浏览器自带能力，
// Node 22+ 自带 WebSocket，零新增依赖。
//
// 默认只读：只连本机已在跑的正式容器（默认 http://127.0.0.1:3000），不打外部网络、
// 不写库、不触 LLM。它验的是"人打开浏览器会看到什么"。
//
// 四条判据（对应 docs/history/2026-12-12-装载后验收尾款与执行清单.md §3 B1）：
//   1. 首屏渲染出「最新资讯」区块与条目；
//   2. 翻到第 2 页，列表确实更换；
//   3. 越界页显示空态、页码不回跳 —— 用 UI 走到末页 + 直接查 API 越界契约两条一起验；
//   4. 停留在第 2 页时来一条 SSE `news-event`，页面不被刷回第 1 页。
//
// **第 4 条的诚实边界**：真实的 `news-event` 只能由 DS 真采集落库（natural pre-market
// 08:30／post-market 16:30）或真简报生成触发。本脚本**不注入、不伪造**事件——
// 那会把"我没测到"记成"测到了"。所以：
//   - 默认模式：验前 3 条，第 4 条标记 SKIP（缺事件），并额外验它的前置条件
//     （SSE 已连、页面停在 2 页、监听器已挂）。
//   - `--wait-sse <秒>`：挂机等真实事件。等到就判，等不到就如实报 SKIP。
//
// 用法：
//   node test-script/news-browser-b1.mjs
//   node test-script/news-browser-b1.mjs --base http://127.0.0.1:3000 --wait-sse 300
//   node test-script/news-browser-b1.mjs --chrome "C:\Program Files\Google\Chrome\Application\chrome.exe"
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const BASE = argOf("--base", "http://127.0.0.1:3000");
const WAIT_SSE = Number(argOf("--wait-sse", "0"));
const PORT = Number(argOf("--port", String(39300 + (process.pid % 500))));

const CHROME_CANDIDATES = [
  argOf("--chrome", ""),
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);
const CHROME = CHROME_CANDIDATES.find((p) => existsSync(p));

const audit = [];
let checks = 0;
let failures = 0;

function check(name, ok, detail = "") {
  checks += 1;
  if (!ok) failures += 1;
  audit.push({ name, ok: Boolean(ok), detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${!ok && detail ? ` <- ${detail}` : ""}`);
  return Boolean(ok);
}
function skip(name, why) {
  audit.push({ name, ok: null, detail: why });
  console.log(`[SKIP] ${name} <- ${why}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let rpcId = 0;
function rpc(ws, method, params = {}) {
  return new Promise((resolve2, reject) => {
    const msgId = ++rpcId;
    const onMsg = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id !== msgId) return;
      ws.removeEventListener("message", onMsg);
      if (m.error) reject(new Error(`${method}: ${JSON.stringify(m.error)}`));
      else resolve2(m.result);
    };
    ws.addEventListener("message", onMsg);
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });
}

async function main() {
  if (!CHROME) throw new Error(`找不到 Chrome/Edge：试过 ${CHROME_CANDIDATES.join(" | ")}`);
  console.log(`== /news 真实浏览器验收（B1）==`);
  console.log(`base=${BASE} chrome=${CHROME} wait-sse=${WAIT_SSE}s`);

  const profile = mkdtempSync(join(tmpdir(), "news-b1-"));
  const browser = spawn(CHROME, [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--disable-background-networking",
    "--disable-component-update",
    "about:blank",
  ], { stdio: "ignore" });

  try {
    let targets = null;
    for (let i = 0; i < 80; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
        if (r.ok) { targets = await r.json(); break; }
      } catch { /* 还没起来 */ }
      await sleep(250);
    }
    if (!targets) throw new Error("浏览器调试端口没起来");

    const page = targets.find((t) => t.type === "page");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener("open", res);
      ws.addEventListener("error", rej);
    });

    await rpc(ws, "Page.enable");
    await rpc(ws, "Runtime.enable");

    // 探针：记录页面自己开的 EventSource，以及收到的真实 news-event 次数。
    // 只旁观，不注入。
    await rpc(ws, "Page.addScriptToEvaluateOnNewDocument", {
      source: `
        window.__b1 = { events: 0, sources: [] };
        (() => {
          const Orig = window.EventSource;
          function Patched(url, opts) {
            const es = new Orig(url, opts);
            const rec = { url: String(url) };
            window.__b1.sources.push(rec);
            es.addEventListener('news-event', () => {
              window.__b1.events += 1;
              window.__b1.lastAt = Date.now();
            });
            return es;
          }
          Patched.prototype = Orig.prototype;
          Object.assign(Patched, Orig);
          window.EventSource = Patched;
        })();
      `,
    });

    const evaluate = async (expression) => {
      const r = await rpc(ws, "Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`页面内异常：${JSON.stringify(r.exceptionDetails)}`);
      return r.result.value;
    };

    const loaded = () =>
      new Promise((res) => {
        const onMsg = (ev) => {
          const m = JSON.parse(ev.data);
          if (m.method === "Page.loadEventFired") { ws.removeEventListener("message", onMsg); res(); }
        };
        ws.addEventListener("message", onMsg);
      });

    // 页面内快照：区块、条目、页码、按钮态、SSE 状态。
    const snap = () => evaluate(`(() => {
      const sec = document.querySelector('section[aria-labelledby="news-latest"]');
      if (!sec) return { found: false };
      const items = [...sec.querySelectorAll('[data-testid="latest-item"]')];
      const text = sec.innerText;
      const btn = (label) => [...sec.querySelectorAll('button')].find((b) => b.textContent.includes(label)) || null;
      const next = btn('下一页'), prev = btn('上一页');
      return {
        found: true,
        heading: document.getElementById('news-latest')?.textContent ?? null,
        count: items.length,
        titles: items.map((i) => (i.querySelector('a, p')?.textContent ?? '').trim()),
        pager: (text.match(/第 \\d+ 页 · 共 \\d+ 条/) ?? [null])[0],
        page: Number((text.match(/第 (\\d+) 页/) ?? [null, null])[1]),
        total: Number((text.match(/共 (\\d+) 条/) ?? [null, null])[1]),
        nextDisabled: next ? next.disabled : null,
        prevDisabled: prev ? prev.disabled : null,
        hasStaleHint: text.includes('有新资讯，回到最新'),
        emptyHint: text.includes('留存期内还没有资讯'),
        errorHint: sec.querySelector('[role="alert"]')?.textContent ?? null,
        loading: text.includes('加载中'),
      };
    })()`);

    const click = (label) => evaluate(`(() => {
      const sec = document.querySelector('section[aria-labelledby="news-latest"]');
      const b = [...sec.querySelectorAll('button')].find((x) => x.textContent.includes('${label}'));
      if (!b || b.disabled) return false;
      b.click();
      return true;
    })()`);

    // ── 1. 首屏 ──────────────────────────────────────────────────────────────
    const p1Loaded = loaded();
    await rpc(ws, "Page.navigate", { url: `${BASE}/news` });
    await p1Loaded;
    await sleep(2500);
    const s1 = await snap();
    check("首屏存在「最新资讯」区块", s1.found && s1.heading === "最新资讯", JSON.stringify(s1).slice(0, 200));
    check("首屏渲染出条目（data-testid=latest-item）", s1.count > 0, `count=${s1.count}`);
    check("首屏无错误提示、非加载中", !s1.errorHint && !s1.loading, `error=${s1.errorHint} loading=${s1.loading}`);
    check("首屏能读到分页读数（第 N 页 · 共 M 条）", Boolean(s1.pager), `pager=${s1.pager}`);
    check("首屏在第 1 页且「上一页」禁用", s1.page === 1 && s1.prevDisabled === true, `page=${s1.page} prevDisabled=${s1.prevDisabled}`);

    // ── 2. 翻到第 2 页 ───────────────────────────────────────────────────────
    const clicked = await click("下一页");
    check("「下一页」可点", clicked === true);
    await sleep(1800);
    const s2 = await snap();
    check("翻到第 2 页（页码前进）", s2.page === 2, `page=${s2.page}`);
    check("第 2 页条目数 > 0 且与首屏不同",
      s2.count > 0 && JSON.stringify(s2.titles) !== JSON.stringify(s1.titles),
      `count=${s2.count}`);
    check("第 2 页「上一页」可用", s2.prevDisabled === false);

    // ── 3. 越界页：UI 走到末页 + API 越界契约 ─────────────────────────────────
    let guard = 0;
    while (guard < 20) {
      const moved = await click("下一页");
      if (!moved) break;
      guard += 1;
      await sleep(1200);
    }
    const last = await snap();
    check("走到末页后「下一页」自动禁用", last.nextDisabled === true, `page=${last.page}`);
    check("末页条目数少于每页上限（末页不满）", last.count > 0 && last.count <= 20, `count=${last.count}`);
    // 合计核对：各页条目数之和应等于 total（这里是 20 的倍数关系，只粗验 total 稳定）。
    check("末页 total 与首屏一致（翻页不改总数）", last.total === s1.total && s1.total > 0, `${s1.total} → ${last.total}`);

    const overshoot = await evaluate(`fetch('/api/news/latest?page=9999&limit=20', { cache: 'no-store' })
      .then((r) => r.json()).then((b) => ({ page: b.page, total: b.total, items: b.items.length, hasMore: b.hasMore }))`);
    check("越界页 API 返回空列表", overshoot.items === 0, JSON.stringify(overshoot));
    check("越界页 API 的 page 不回落到 1（如实回显 9999）", overshoot.page === 9999, `page=${overshoot.page}`);
    check("越界页 API hasMore=false", overshoot.hasMore === false);

    // ── 4. SSE：不刷回第 1 页 ────────────────────────────────────────────────
    // 先把页面放回第 2 页（第 4 条的场景前提）。
    await evaluate(`location.reload()`);
    await sleep(3000);
    await click("下一页");
    await sleep(1800);
    const before4 = await snap();
    const probe = await evaluate(`({
      sources: window.__b1?.sources?.map((s) => s.url) ?? [],
      events: window.__b1?.events ?? 0,
    })`);

    check("停留在第 2 页（第 4 条的现场）", before4.page === 2, `page=${before4.page}`);
    check("页面已订阅 SSE /api/hotspots/stream",
      probe.sources.some((u) => u.includes("/api/hotspots/stream")), JSON.stringify(probe.sources));
    check("当前没有已发生的 news-event（事件须来自真实采集）", probe.events === 0, `events=${probe.events}`);

    let seenEvent = probe.events > 0;
    let waited = 0;
    if (!seenEvent && WAIT_SSE > 0) {
      console.log(`  等待真实 news-event，上限 ${WAIT_SSE}s…`);
      while (waited < WAIT_SSE && !seenEvent) {
        await sleep(Math.min(10_000, (WAIT_SSE - waited) * 1000));
        waited += 10;
        const now = await evaluate(`window.__b1?.events ?? 0`);
        if (now > 0) seenEvent = true;
        else if (waited % 60 === 0) console.log(`  已等 ${waited}s，仍无事件`);
      }
    }

    if (!seenEvent) {
      skip("停留第 2 页时收到真实 news-event 后不被刷回第 1 页",
        "本窗口没有真实 news-event；真实事件只能由 DS 自然轮采集落库或真简报生成触发，" +
        "本脚本不注入、不伪造。用 --wait-sse <秒> 挂机等自然轮到即可复验");
      check("（前置）第 2 页监听器已挂且页码稳定",
        before4.page === 2 && probe.sources.length > 0);
    } else {
      await sleep(1500);
      const after4 = await snap();
      check("收到 news-event 后仍停在第 2 页（不刷回第 1 页）", after4.page === 2, `page=${after4.page}`);
      check("收到 news-event 后出现「有新资讯，回到最新」提示", after4.hasStaleHint === true);
      const back = await evaluate(`(() => {
        const sec = document.querySelector('section[aria-labelledby="news-latest"]');
        const b = [...sec.querySelectorAll('button')].find((x) => x.textContent.includes('有新资讯，回到最新'));
        if (!b) return false;
        b.click();
        return true;
      })()`);
      check("「有新资讯，回到最新」可点", back === true);
      await sleep(1800);
      const afterBack = await snap();
      check("点提示后回到第 1 页", afterBack.page === 1, `page=${afterBack.page}`);
    }

    // 收尾：关掉 SSE 连接（不留后台长连接）。
    await rpc(ws, "Page.navigate", { url: "about:blank" }).catch(() => {});
    ws.close();
  } finally {
    try { browser.kill(); } catch { /* 已退出 */ }
  }

  const pass = audit.filter((a) => a.ok === true).length;
  const fail = audit.filter((a) => a.ok === false).length;
  const skipped = audit.filter((a) => a.ok === null).length;
  console.log(`\n== 汇总：${checks} 项判据 = ${pass} PASS / ${fail} FAIL / ${skipped} SKIP ==`);

  const out = join(ROOT, ".tmp", `news-browser-b1-${Date.now()}.json`);
  try {
    writeFileSync(out, JSON.stringify({ base: BASE, at: new Date().toISOString(), audit }, null, 1));
    console.log(`回执：${out}`);
  } catch { /* .tmp 不存在也无妨 */ }

  process.exitCode = fail === 0 ? 0 : 1;
}

main().catch((e) => {
  console.error(`ERR ${e && e.message ? e.message : e}`);
  process.exitCode = 2;
});
