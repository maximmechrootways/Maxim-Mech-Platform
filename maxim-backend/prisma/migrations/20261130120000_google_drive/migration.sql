-- Google Drive platform connector fields on User
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "googleDriveRefreshToken" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "googleDriveConnectedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "googleDriveRootFolderId" TEXT;

-- DriveFolder: Maxim-indexed Google Drive folders
CREATE TABLE IF NOT EXISTS "DriveFolder" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "driveFolderId" TEXT NOT NULL,
    "jobId" TEXT,
    "isProjectRoot" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DriveFolder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DriveFolder_jobId_key" ON "DriveFolder"("jobId");
CREATE INDEX IF NOT EXISTS "DriveFolder_parentId_idx" ON "DriveFolder"("parentId");
CREATE INDEX IF NOT EXISTS "DriveFolder_driveFolderId_idx" ON "DriveFolder"("driveFolderId");

-- DriveFile: Maxim-indexed Google Drive files
CREATE TABLE IF NOT EXISTS "DriveFile" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "folderId" TEXT,
    "driveFileId" TEXT NOT NULL,
    "mimeType" TEXT,
    "sizeBytes" INTEGER,
    "uploadedById" TEXT NOT NULL,
    "visibility" TEXT NOT NULL DEFAULT 'restricted',
    "visibleToUserIds" JSONB NOT NULL DEFAULT '[]',
    "visibleToRoles" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DriveFile_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DriveFile_folderId_idx" ON "DriveFile"("folderId");
CREATE INDEX IF NOT EXISTS "DriveFile_driveFileId_idx" ON "DriveFile"("driveFileId");
CREATE INDEX IF NOT EXISTS "DriveFile_visibility_idx" ON "DriveFile"("visibility");

DO $$ BEGIN
  ALTER TABLE "DriveFolder" ADD CONSTRAINT "DriveFolder_parentId_fkey"
    FOREIGN KEY ("parentId") REFERENCES "DriveFolder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DriveFolder" ADD CONSTRAINT "DriveFolder_jobId_fkey"
    FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DriveFolder" ADD CONSTRAINT "DriveFolder_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DriveFile" ADD CONSTRAINT "DriveFile_folderId_fkey"
    FOREIGN KEY ("folderId") REFERENCES "DriveFolder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DriveFile" ADD CONSTRAINT "DriveFile_uploadedById_fkey"
    FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
