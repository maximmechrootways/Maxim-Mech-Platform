-- Store the Google identity used for Drive OAuth (can differ from Maxim User.email)
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "googleDriveAccountEmail" TEXT;
