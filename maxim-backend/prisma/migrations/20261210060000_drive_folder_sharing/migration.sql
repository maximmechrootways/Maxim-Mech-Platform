-- DriveFolder Maxim ACL (inherits to contents)
ALTER TABLE "DriveFolder" ADD COLUMN IF NOT EXISTS "visibility" TEXT NOT NULL DEFAULT 'restricted';
ALTER TABLE "DriveFolder" ADD COLUMN IF NOT EXISTS "visibleToUserIds" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "DriveFolder" ADD COLUMN IF NOT EXISTS "visibleToRoles" JSONB NOT NULL DEFAULT '[]';

CREATE INDEX IF NOT EXISTS "DriveFolder_visibility_idx" ON "DriveFolder"("visibility");
