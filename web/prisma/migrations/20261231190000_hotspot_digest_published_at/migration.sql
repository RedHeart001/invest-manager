ALTER TABLE "HotspotDigest" ADD COLUMN "publishedAt" DATETIME;
CREATE INDEX "HotspotDigest_date_publishedAt_idx" ON "HotspotDigest"("date", "publishedAt");
