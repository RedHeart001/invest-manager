-- CreateTable
CREATE TABLE "FundEvaluation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "methodologyVersion" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "asOf" TEXT,
    "factsJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "FundPosition" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "shares" REAL NOT NULL,
    "avgCost" REAL,
    "confirmedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "FundEvaluation_code_methodologyVersion_inputHash_key" ON "FundEvaluation"("code", "methodologyVersion", "inputHash");

-- CreateIndex
CREATE INDEX "FundEvaluation_code_createdAt_idx" ON "FundEvaluation"("code", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FundPosition_code_key" ON "FundPosition"("code");
