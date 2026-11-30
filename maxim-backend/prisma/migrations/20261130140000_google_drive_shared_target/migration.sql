-- Store Shared Drive target selected via UI (OAuth); no service-account / .env drive ID required
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "googleDriveSharedDriveId" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "googleDriveSharedDriveName" TEXT;
