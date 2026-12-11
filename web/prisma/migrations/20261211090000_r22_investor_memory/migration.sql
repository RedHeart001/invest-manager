-- R22 / A6+A7：全局个人档案、修改审计、会话决策上下文（合并一次迁移）
-- SQLite：JSON 字段以 TEXT 存储，应用层解析。

ALTER TABLE "ChatSession" ADD COLUMN "decisionContext" TEXT;

CREATE TABLE "UserProfile" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "experienceLevel" TEXT NOT NULL DEFAULT 'beginner',
    "explanationStyle" TEXT NOT NULL DEFAULT 'plain_language',
    "responseVerbosity" TEXT NOT NULL DEFAULT 'balanced',
    "preferredLanguage" TEXT NOT NULL DEFAULT 'zh-CN',
    "explainJargon" BOOLEAN NOT NULL DEFAULT true,
    "showEvidence" BOOLEAN NOT NULL DEFAULT true,
    "showCounterEvidence" BOOLEAN NOT NULL DEFAULT true,
    "investmentHorizon" TEXT,
    "riskTolerance" TEXT,
    "maxDrawdownPct" REAL,
    "communicationPrefsJson" TEXT,
    "productRestrictionsJson" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE TABLE "ProfileChange" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "profileId" TEXT NOT NULL DEFAULT 'default',
    "field" TEXT NOT NULL,
    "oldValue" TEXT,
    "newValue" TEXT,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'applied',
    "sourceSessionId" TEXT,
    "sourceMessageId" TEXT,
    "reason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" DATETIME,
    CONSTRAINT "ProfileChange_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "UserProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ProfileChange_profileId_createdAt_idx" ON "ProfileChange"("profileId", "createdAt");
CREATE INDEX "ProfileChange_status_idx" ON "ProfileChange"("status");
