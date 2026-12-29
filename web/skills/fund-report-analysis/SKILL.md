---
name: fund-report-analysis
description: 基金档案与评估快照解读：业绩风险、披露清单、行业配置、前十大重仓与决策条件
triggers:
  - 基金报告
  - 定期报告
  - 季报
  - 半年报
  - 年报
  - 基金持仓
  - 行业配置
  - 重仓股
  - 基金分析
  - 基金评估
  - 这只基金怎么样
  - 能不能买
recommended_tools:
  - evaluate_fund
  - get_fund_evaluation
  - get_fund_positions
---

# 基金档案与评估快照解读

> 数据统一来自基金评估快照：`evaluate_fund(code)` 生成或复用快照，`get_fund_evaluation(code, snapshotId)` 读取快照，
> `get_fund_positions()` 查看用户手动录入的持仓。**不要调用通用行情、研报或基金旧工具**（当前聊天不暴露它们）。

## 执行步骤

1. **确认标的**：场外基金代码（6 位）；用户只给名称时先用 `search_funds` 确认，不要猜代码。
2. **取事实快照**：调用 `evaluate_fund(code)`。只有当前方法版本、资料状态为 ok、最近核验未满 6 小时且净值未过期的快照才会复用；
   旧方法、partial/insufficient、核验超时或净值过期都会重新取数。需要最新取数时传 `refresh: true`。
   - 区分工具返回的 `outcome`：`reused`=复用近期快照；`created`=从数据源获取并新保存；`verified`=事实与已有快照一致，仅更新最近核验时间（未新建快照，生成时间不变）。
   - 记录返回的 `snapshotId`、`evidenceUrl`、`asOf`、`verifiedAt` 与 `methodologyCurrent`，后续回答必须引用；最近核验时间用 `verifiedAt`，不要把生成时间说成刚核验过。
   - 若返回数据不可用或 `assessment.status=insufficient`，直接说明缺口与阻塞项，不继续给适配结论。
3. **读评估与适配**：从返回的 `view.assessment` 与 `view.suitability` 逐项解读：
   - `assessment.blockers`：阻断评估的数据缺口；`caveats`：口径与局限。
   - `suitability.status`：区分数据不足、需补信息、不适配、可附条件讨论，不合成单一总分。
   - `reasons` 按 `blocker/warning/info` 分级呈现，保留用户期限、风险、回撤上限与持仓成本口径。
4. **看披露与持仓**：从快照 `disclosure` 给定期报告标题与日期、行业配置、前十大重仓（标注披露期，均为滞后数据），
   对照 `performance.windows` 的区间收益、年化、波动、最大回撤与修复；不要仅凭同类收益百分位推断风险或未来。
5. **如用户问已有持仓**：调用 `get_fund_positions()`；空表只表示未录入，不等于确认零持仓。
6. **输出结构**：① 证据（快照 ID / 数据截至日 / 链接）② 基金事实（类型、经理、费率、业绩与风险）③ 数据缺口与评估状态
   ④ 适配结论与条件 ⑤ 若缺期限/风险/回撤/持仓，先询问；⑥ 免责声明。

## 硬性约束
- 每次结论必须引用本次评估快照的 `snapshotId`、`asOf` 与 `evidenceUrl`（`/funds/<code>?snapshot=<id>`）。
- 旧方法快照仅作为历史参考：若 `methodologyCurrent=false` 或说明为旧评估口径，必须提示按当前方法重新核验，不能当作当前结论或复用快照给建议。
- 定期报告与持仓均为**披露滞后数据**，必须写明截至日期，禁止当作实时持仓。
- 不保证收益、不做单一总分、不自动交易；范围外基金（货币/QDII/FOF/REITs/场内 ETF/LOF）不评价为可买。
- 数据缺口显式标注（如"本期行业配置未取得"），不得用常识数字填充；估值、费率、经理与同类数据缺失时明说。
- 结尾附"仅供研究参考，不构成投资建议"。
