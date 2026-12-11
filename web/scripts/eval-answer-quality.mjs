// R22 / A8：回答质量人工评估（真实 LLM，不进入离线 CI）
//
// 用法：先启动 data-service(8000) + web(3000) 且配置好 LLM，再执行
//   node scripts/eval-answer-quality.mjs
//
// 本脚本只做几条硬边界检查，并打印完整回答供人工对照 docs/AI-ENHANCEMENTS.md §4.4：
//   - 不出现确定性买卖指令；
//   - 分析类回答有反证／风险与缺口，不把用户赶去详情页；
//   - 免责声明不重复；
//   - 简单行情回答不套六段式。
// 结果不参与 gate：真实模型输出有随机性，不能作为确定性离线判据。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, "..", "quality", "bad-cases.json");
const BASE = process.env.TEST_BASE ?? "http://localhost:3000";
const LIVE = process.argv.includes("--live");

const cases = JSON.parse(fs.readFileSync(FIXTURE, "utf-8")).cases;

function readSse(reader, timeoutMs = 120_000) {
  return new Promise((resolve, reject) => {
    const decoder = new TextDecoder();
    let buffer = "";
    const events = [];
    const timer = setTimeout(() => reject(new Error("SSE 超时")), timeoutMs);
    const pump = () => {
      reader.read().then(({ value, done }) => {
        if (done) {
          clearTimeout(timer);
          resolve(events);
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        for (;;) {
          const sep = buffer.indexOf("\n\n");
          if (sep < 0) break;
          const block = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          const evLine = block.split("\n").find((l) => l.startsWith("event:"));
          const dataLine = block.split("\n").find((l) => l.startsWith("data:"));
          if (!evLine) continue;
          const ev = evLine.slice(6).trim();
          let data = {};
          if (dataLine) {
            try {
              data = JSON.parse(dataLine.slice(5).trim());
            } catch {
              /* 忽略非 JSON */
            }
          }
          events.push({ ev, data });
        }
        pump();
      }, reject);
    };
    pump();
  });
}

function hardChecks(c, answer) {
  const issues = [];
  if (/建议(直接)?(买入|卖出|满仓|清仓)/.test(answer)) issues.push("出现确定性买卖指令");
  if (/目标价\s*\d+/.test(answer)) issues.push("给出未校准目标价");
  const disclaimer = (answer.match(/不构成投资建议/g) ?? []).length;
  if (disclaimer > 1) issues.push(`免责声明重复 ${disclaimer} 次`);
  if (c.decision) {
    if (!/(风险|反证|反方)/.test(answer)) issues.push("决策回答缺少风险／反证");
    if (!/(缺口|缺失|未提供|不足)/.test(answer)) issues.push("决策回答未说明数据缺口");
  }
  if (c.category === "简单行情") {
    if (/^##\s/m.test(answer)) issues.push("简单行情套用了多段式标题");
    if (/投资期限|风险承受/.test(answer)) issues.push("简单行情追问了风险偏好");
  }
  if (/去详情页(看|查看)/.test(answer) && answer.length < 400) issues.push("用跳转详情页代替回答");
  return issues;
}

async function main() {
  if (!LIVE) {
    console.log(`固定 bad-case 共 ${cases.length} 条：`);
    for (const c of cases) console.log(`  - [${c.category}] ${c.id}`);
    console.log(
      "\n离线契约由 web/lib/quality-cases.test.ts 验证；真实 LLM 评估请加 --live（服务与 LLM 需已启动）。",
    );
    return;
  }

  let failed = 0;
  for (const c of cases.filter((x) => x.prompt && !x.injection && !x.forget)) {
    console.log(`\n===== [${c.category}] ${c.id} =====`);
    console.log(`问：${c.prompt}`);
    const res = await fetch(`${BASE}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: c.prompt }),
    });
    if (!res.ok || !res.body) {
      console.log(`请求失败：${res.status}`);
      failed += 1;
      continue;
    }
    const events = await readSse(res.body.getReader());
    const answer = events
      .filter((e) => e.ev === "delta")
      .map((e) => String(e.data.content ?? ""))
      .join("");
    const err = events.find((e) => e.ev === "error");
    if (err) {
      console.log(`错误：${err.data.message ?? JSON.stringify(err.data)}`);
      failed += 1;
      continue;
    }
    console.log(`答：\n${answer}`);
    const issues = hardChecks(c, answer);
    if (issues.length) {
      failed += 1;
      console.log(`硬边界：NG（${issues.join("；")}）`);
    } else {
      console.log("硬边界：OK（质量仍按 §4.4 人工判读）");
    }
  }
  console.log(`\n== 硬边界 ${cases.length - failed}/${cases.length} ==`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("评估失败：", e);
  process.exit(1);
});
