-- R23 / B1：五领域资讯订阅最小闭环数据模型
-- 只新增表，不改 Product、HotspotDigest 及其索引；资讯检索不写入 Product_fts。

CREATE TABLE "Tag" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Tag_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Tag" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Tag_slug_key" ON "Tag"("slug");
CREATE INDEX "Tag_category_status_idx" ON "Tag"("category", "status");
CREATE INDEX "Tag_parentId_idx" ON "Tag"("parentId");

CREATE TABLE "TagAlias" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tagId" TEXT NOT NULL,
    "alias" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'seed',
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TagAlias_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TagAlias_tagId_alias_key" ON "TagAlias"("tagId", "alias");
CREATE INDEX "TagAlias_alias_idx" ON "TagAlias"("alias");

CREATE TABLE "NewsSource" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'news',
    "baseUrl" TEXT,
    "license" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "NewsSource_name_key" ON "NewsSource"("name");

CREATE TABLE "NewsItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "canonicalUrl" TEXT,
    "urlHash" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "publishedAt" DATETIME,
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "NewsItem_urlHash_key" ON "NewsItem"("urlHash");
CREATE INDEX "NewsItem_lastSeenAt_idx" ON "NewsItem"("lastSeenAt");
CREATE INDEX "NewsItem_contentHash_idx" ON "NewsItem"("contentHash");
CREATE INDEX "NewsItem_publishedAt_idx" ON "NewsItem"("publishedAt");

CREATE TABLE "NewsObservation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "newsItemId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "observationKey" TEXT NOT NULL,
    "originalUrl" TEXT,
    "originalTitle" TEXT NOT NULL,
    "originalSummary" TEXT NOT NULL,
    "publishedAt" DATETIME,
    "seenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NewsObservation_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "NewsObservation_observationKey_key" ON "NewsObservation"("observationKey");
CREATE INDEX "NewsObservation_newsItemId_seenAt_idx" ON "NewsObservation"("newsItemId", "seenAt");
CREATE INDEX "NewsObservation_source_idx" ON "NewsObservation"("source");

CREATE TABLE "NewsItemTag" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "newsItemId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "confidence" REAL NOT NULL DEFAULT 0.5,
    "method" TEXT NOT NULL DEFAULT 'rule',
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NewsItemTag_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NewsItemTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "NewsItemTag_newsItemId_tagId_key" ON "NewsItemTag"("newsItemId", "tagId");
CREATE INDEX "NewsItemTag_tagId_idx" ON "NewsItemTag"("tagId");

CREATE TABLE "ProductTag" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "productType" TEXT NOT NULL,
    "productCode" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "confidence" REAL NOT NULL DEFAULT 0.5,
    "source" TEXT NOT NULL DEFAULT 'rule',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProductTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductTag_productType_productCode_tagId_key" ON "ProductTag"("productType", "productCode", "tagId");
CREATE INDEX "ProductTag_tagId_idx" ON "ProductTag"("tagId");

CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "frequency" TEXT NOT NULL DEFAULT 'daily',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE INDEX "Subscription_enabled_idx" ON "Subscription"("enabled");

CREATE TABLE "SubscriptionTag" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "subscriptionId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    CONSTRAINT "SubscriptionTag_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SubscriptionTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SubscriptionTag_subscriptionId_tagId_key" ON "SubscriptionTag"("subscriptionId", "tagId");
CREATE INDEX "SubscriptionTag_tagId_idx" ON "SubscriptionTag"("tagId");

CREATE TABLE "CollectionRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "taskKey" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'running',
    "countsJson" TEXT,
    "error" TEXT,
    "budgetJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "CollectionRun_taskKey_key" ON "CollectionRun"("taskKey");

CREATE TABLE "Digest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "subscriptionId" TEXT NOT NULL,
    "windowStart" DATETIME NOT NULL,
    "windowEnd" DATETIME NOT NULL,
    "summary" TEXT NOT NULL,
    "evidenceIdsJson" TEXT NOT NULL,
    "degraded" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "model" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Digest_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Digest_subscriptionId_windowEnd_key" ON "Digest"("subscriptionId", "windowEnd");
CREATE INDEX "Digest_windowEnd_idx" ON "Digest"("windowEnd");

CREATE TABLE "NewsBriefRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "taskKey" TEXT NOT NULL,
    "windowStart" DATETIME NOT NULL,
    "windowEnd" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "eventCount" INTEGER NOT NULL DEFAULT 0,
    "subscriptionCount" INTEGER NOT NULL DEFAULT 0,
    "generatedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "llmCalls" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "budgetReason" TEXT,
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE UNIQUE INDEX "NewsBriefRun_taskKey_key" ON "NewsBriefRun"("taskKey");
CREATE INDEX "NewsBriefRun_windowEnd_idx" ON "NewsBriefRun"("windowEnd");

CREATE TABLE "ThemeSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tagId" TEXT NOT NULL,
    "windowDays" INTEGER NOT NULL,
    "metricsJson" TEXT NOT NULL,
    "summary" TEXT,
    "asOf" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ThemeSnapshot_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ThemeSnapshot_tagId_windowDays_asOf_key" ON "ThemeSnapshot"("tagId", "windowDays", "asOf");
CREATE INDEX "ThemeSnapshot_asOf_idx" ON "ThemeSnapshot"("asOf");

CREATE TABLE "Scenario" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "snapshotId" TEXT,
    "type" TEXT NOT NULL,
    "assumption" TEXT NOT NULL,
    "indicatorsJson" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "invalidation" TEXT NOT NULL,
    "evidenceIdsJson" TEXT NOT NULL,
    "reviewAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Scenario_snapshotId_idx" ON "Scenario"("snapshotId");

CREATE TABLE "EvidenceLink" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerType" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "newsItemId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EvidenceLink_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "EvidenceLink_ownerType_ownerId_newsItemId_key" ON "EvidenceLink"("ownerType", "ownerId", "newsItemId");
CREATE INDEX "EvidenceLink_ownerType_ownerId_idx" ON "EvidenceLink"("ownerType", "ownerId");
CREATE INDEX "EvidenceLink_createdAt_idx" ON "EvidenceLink"("createdAt");
