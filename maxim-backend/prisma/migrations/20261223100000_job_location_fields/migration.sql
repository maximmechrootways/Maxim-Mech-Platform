-- Per-project location and health & safety details
ALTER TABLE "Job" ADD COLUMN IF NOT EXISTS "address" TEXT;
ALTER TABLE "Job" ADD COLUMN IF NOT EXISTS "meetingPoint" TEXT;
ALTER TABLE "Job" ADD COLUMN IF NOT EXISTS "nearestHospital" TEXT;
ALTER TABLE "Job" ADD COLUMN IF NOT EXISTS "firstAiderName" TEXT;
ALTER TABLE "Job" ADD COLUMN IF NOT EXISTS "firstAiderPhone" TEXT;
ALTER TABLE "Job" ADD COLUMN IF NOT EXISTS "emergencyContact" TEXT;

-- Seed existing projects from their site so nothing appears blank
UPDATE "Job" j SET
  "address" = s."address",
  "meetingPoint" = s."meetingPoint",
  "nearestHospital" = s."nearestHospital",
  "firstAiderName" = s."firstAiderName",
  "firstAiderPhone" = s."firstAiderPhone",
  "emergencyContact" = s."emergencyContact"
FROM "Site" s
WHERE j."siteId" = s."id";
