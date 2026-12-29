-- SQLite 不允许 ALTER TABLE ADD COLUMN 使用 CURRENT_TIMESTAMP（非常量默认值），
-- 因此以单事务重建表：已有快照把首次生成时间作为最近核验时间；不改动事实列。
PRAGMA foreign_keys=OFF;
BEGIN;
CREATE TABLE "new_FundEvaluation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "methodologyVersion" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "asOf" TEXT,
    "factsJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_FundEvaluation" (
    "id", "code", "methodologyVersion", "inputHash", "status", "asOf", "factsJson", "createdAt", "verifiedAt"
)
SELECT
    "id", "code", "methodologyVersion", "inputHash", "status", "asOf", "factsJson", "createdAt", "createdAt"
FROM "FundEvaluation";
DROP TABLE "FundEvaluation";
ALTER TABLE "new_FundEvaluation" RENAME TO "FundEvaluation";
CREATE UNIQUE INDEX "FundEvaluation_code_methodologyVersion_inputHash_key" ON "FundEvaluation"("code", "methodologyVersion", "inputHash");
CREATE INDEX "FundEvaluation_code_verifiedAt_idx" ON "FundEvaluation"("code", "verifiedAt");
COMMIT;
PRAGMA foreign_keys=ON;
