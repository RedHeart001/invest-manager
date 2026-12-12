-- 批3：聊天结构化摘要卡（派生视图，非事实源）
-- 只写成功卡；卡片不参与 LLM 历史；客户端 PUT 不接受该字段。
ALTER TABLE "ChatMessage" ADD COLUMN "summaryJson" TEXT;
