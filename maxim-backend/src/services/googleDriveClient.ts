/**
 * Google Drive API helpers — OAuth only (Client ID + Secret + connected Workspace/personal account).
 * Shared Drive ID is chosen in the UI and stored on the connector user — never required from .env.
 */
import fs from 'fs'
import { google, drive_v3 } from 'googleapis'
import { prisma } from '../lib/prisma'

const clientId = process.env.GOOGLE_CLIENT_ID
const clientSecret = process.env.GOOGLE_CLIENT_SECRET
const redirectUri = process.env.GOOGLE_DRIVE_REDIRECT_URI || ''
const PLATFORM_ROOT_NAME = process.env.GOOGLE_DRIVE_ROOT_FOLDER_NAME || 'Maxim Platform'

export function isDriveConfigured(): boolean {
    return Boolean(clientId && clientSecret && redirectUri)
}

export function getOAuth2Client() {
    if (!clientId || !clientSecret) throw { status: 503, message: 'Google Drive integration is not configured' }
    return new google.auth.OAuth2(clientId, clientSecret, redirectUri || undefined)
}

/** Platform Drive connector (most recently connected user with a refresh token). */
export async function getDriveConnector() {
    const user = await prisma.user.findFirst({
        where: { googleDriveRefreshToken: { not: null } },
        orderBy: { googleDriveConnectedAt: 'desc' },
        select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            googleDriveRefreshToken: true,
            googleDriveAccountEmail: true,
            googleDriveRootFolderId: true,
            googleDriveSharedDriveId: true,
            googleDriveSharedDriveName: true,
            googleDriveConnectedAt: true,
        },
    })
    if (!user?.googleDriveRefreshToken) return null
    return user
}

/** Resolve the Google account email for the current Drive token (about.user). */
export async function fetchGoogleAccountEmail(): Promise<string | null> {
    const drive = await getDrive()
    const about = await drive.about.get({ fields: 'user(emailAddress,displayName)' })
    return about.data.user?.emailAddress || null
}

async function getAuthClient() {
    const connector = await getDriveConnector()
    if (!connector?.googleDriveRefreshToken) {
        throw { status: 400, message: 'Google Drive is not connected. An Owner or HR must connect Drive first.' }
    }
    const oauth2 = getOAuth2Client()
    oauth2.setCredentials({ refresh_token: connector.googleDriveRefreshToken })
    return oauth2
}

export async function getDrive(): Promise<drive_v3.Drive> {
    const auth = await getAuthClient()
    return google.drive({ version: 'v3', auth })
}

export type SharedDriveOption = { id: string; name: string }

function googleApiErrorMessage(err: any, fallback: string): string {
    const apiMsg =
        err?.response?.data?.error?.message ||
        err?.errors?.[0]?.message ||
        err?.message
    if (typeof apiMsg === 'string' && /Drive API has not been used|SERVICE_DISABLED|accessNotConfigured/i.test(apiMsg)) {
        return (
            'Google Drive API is not enabled for this OAuth project. ' +
            'In Google Cloud Console → APIs & Services → enable “Google Drive API”, wait a minute, then refresh. ' +
            '(OAuth Connect can succeed even when Drive API is still disabled.)'
        )
    }
    return typeof apiMsg === 'string' && apiMsg.trim() ? apiMsg : fallback
}

/** List Shared Drives visible to the connected Workspace account. */
export async function listSharedDrives(): Promise<SharedDriveOption[]> {
    const drive = await getDrive()
    const items: SharedDriveOption[] = []
    let pageToken: string | undefined
    try {
        do {
            const res = await drive.drives.list({
                pageSize: 100,
                pageToken,
                fields: 'nextPageToken, drives(id, name)',
            })
            for (const d of res.data.drives || []) {
                if (d.id && d.name) items.push({ id: d.id, name: d.name })
            }
            pageToken = res.data.nextPageToken || undefined
        } while (pageToken)
    } catch (err: any) {
        console.error('[GoogleDrive] drives.list failed:', err?.response?.data || err?.message)
        throw {
            status: err?.code === 403 ? 403 : 502,
            message: googleApiErrorMessage(err, 'Failed to list Shared Drives'),
        }
    }
    return items
}

/**
 * Create or locate "Maxim Platform" under My Drive or a Shared Drive,
 * and persist target + root folder on the connector user.
 */
export async function selectDriveTarget(opts: {
    sharedDriveId: string | null
    sharedDriveName?: string | null
}): Promise<{ rootFolderId: string; sharedDriveId: string | null; sharedDriveName: string | null }> {
    const connector = await getDriveConnector()
    if (!connector) throw { status: 400, message: 'Google Drive is not connected' }

    const drive = await getDrive()
    const sharedDriveId = opts.sharedDriveId?.trim() || null
    let sharedDriveName = opts.sharedDriveName?.trim() || null

    if (sharedDriveId && !sharedDriveName) {
        try {
            const meta = await drive.drives.get({ driveId: sharedDriveId, fields: 'name' })
            sharedDriveName = meta.data.name || null
        } catch {
            sharedDriveName = null
        }
    }

    const parentId = sharedDriveId || 'root'
    const escapedName = PLATFORM_ROOT_NAME.replace(/'/g, "\\'")

    const listParams: drive_v3.Params$Resource$Files$List = {
        q: `name='${escapedName}' and mimeType='application/vnd.google-apps.folder' and trashed=false and '${parentId}' in parents`,
        fields: 'files(id, name)',
        pageSize: 1,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
    }
    if (sharedDriveId) {
        listParams.corpora = 'drive'
        listParams.driveId = sharedDriveId
    } else {
        listParams.spaces = 'drive'
        listParams.corpora = 'user'
    }

    const found = await drive.files.list(listParams)
    let rootId = found.data.files?.[0]?.id

    if (!rootId) {
        try {
            const created = await drive.files.create({
                requestBody: {
                    name: PLATFORM_ROOT_NAME,
                    mimeType: 'application/vnd.google-apps.folder',
                    parents: sharedDriveId ? [sharedDriveId] : undefined,
                },
                fields: 'id',
                supportsAllDrives: true,
            })
            rootId = created.data.id || undefined
        } catch (err: any) {
            console.error('[GoogleDrive] create root folder failed:', err?.response?.data || err?.message)
            throw {
                status: err?.code === 403 ? 403 : 502,
                message: googleApiErrorMessage(err, 'Failed to create Maxim Platform root folder in Google Drive'),
            }
        }
    }
    if (!rootId) throw { status: 500, message: 'Failed to create Maxim Platform root folder in Google Drive' }

    await prisma.user.update({
        where: { id: connector.id },
        data: {
            googleDriveRootFolderId: rootId,
            googleDriveSharedDriveId: sharedDriveId,
            googleDriveSharedDriveName: sharedDriveName,
        },
    })

    return { rootFolderId: rootId, sharedDriveId, sharedDriveName }
}

/** Ensure platform root exists; requires a target to have been selected first. */
export async function ensurePlatformRootFolderId(): Promise<string> {
    const connector = await getDriveConnector()
    if (!connector) throw { status: 400, message: 'Google Drive is not connected' }
    if (connector.googleDriveRootFolderId) return connector.googleDriveRootFolderId
    throw {
        status: 400,
        message: 'Select a Shared Drive (or My Drive) before using Drive.',
    }
}

export async function createDriveFolder(
    name: string,
    parentDriveId: string,
    driveClient?: drive_v3.Drive,
): Promise<string> {
    const drive = driveClient || (await getDrive())
    const res = await drive.files.create({
        requestBody: {
            name,
            mimeType: 'application/vnd.google-apps.folder',
            parents: [parentDriveId],
        },
        fields: 'id',
        supportsAllDrives: true,
    })
    const id = res.data.id
    if (!id) throw { status: 500, message: 'Google Drive did not return a folder id' }
    return id
}

export async function uploadDriveFile(opts: {
    name: string
    parentDriveId: string
    mimeType: string
    body: fs.ReadStream | Buffer
}): Promise<{ id: string; size?: string }> {
    const drive = await getDrive()
    const res = await drive.files.create({
        requestBody: {
            name: opts.name,
            parents: [opts.parentDriveId],
        },
        media: {
            mimeType: opts.mimeType,
            body: opts.body,
        },
        fields: 'id, size',
        supportsAllDrives: true,
    })
    const id = res.data.id
    if (!id) throw { status: 500, message: 'Google Drive did not return a file id' }
    return { id, size: res.data.size || undefined }
}

export async function downloadDriveFile(driveFileId: string): Promise<{ stream: NodeJS.ReadableStream; mimeType?: string }> {
    const drive = await getDrive()
    const meta = await drive.files.get({
        fileId: driveFileId,
        fields: 'mimeType',
        supportsAllDrives: true,
    })
    const res = await drive.files.get(
        { fileId: driveFileId, alt: 'media', supportsAllDrives: true },
        { responseType: 'stream' },
    )
    return { stream: res.data as NodeJS.ReadableStream, mimeType: meta.data.mimeType || undefined }
}

/**
 * Remove a file/folder from Google Drive.
 * Prefers trash (same as Drive UI "Move to trash") which works more reliably on Shared Drives
 * than permanent files.delete for many roles.
 */
export async function deleteDriveItem(driveId: string): Promise<void> {
    const drive = await getDrive()
    try {
        await drive.files.update({
            fileId: driveId,
            requestBody: { trashed: true },
            supportsAllDrives: true,
        })
        return
    } catch (trashErr: any) {
        // Fall back to permanent delete if trash is blocked
        try {
            await drive.files.delete({
                fileId: driveId,
                supportsAllDrives: true,
            })
            return
        } catch (deleteErr: any) {
            console.error('[GoogleDrive] trash failed:', trashErr?.response?.data || trashErr?.message)
            console.error('[GoogleDrive] delete failed:', deleteErr?.response?.data || deleteErr?.message)
            throw {
                status: deleteErr?.code === 403 || trashErr?.code === 403 ? 403 : 502,
                message: googleApiErrorMessage(
                    deleteErr || trashErr,
                    'Failed to delete item in Google Drive. Check Shared Drive permissions for the connected account.',
                ),
            }
        }
    }
}

export async function renameDriveItem(driveId: string, name: string): Promise<void> {
    const drive = await getDrive()
    await drive.files.update({
        fileId: driveId,
        requestBody: { name },
        supportsAllDrives: true,
    })
}

export async function moveDriveItem(driveId: string, newParentDriveId: string): Promise<void> {
    const drive = await getDrive()
    try {
        const meta = await drive.files.get({
            fileId: driveId,
            fields: 'parents',
            supportsAllDrives: true,
        })
        const previousParents = (meta.data.parents || []).filter((p) => p !== newParentDriveId).join(',')
        if (meta.data.parents?.includes(newParentDriveId) && !previousParents) return
        await drive.files.update({
            fileId: driveId,
            addParents: newParentDriveId,
            removeParents: previousParents || undefined,
            fields: 'id, parents',
            supportsAllDrives: true,
        })
    } catch (err: any) {
        console.error('[GoogleDrive] move failed:', err?.response?.data || err?.message)
        throw {
            status: err?.code === 403 ? 403 : 502,
            message: googleApiErrorMessage(err, 'Failed to move item in Google Drive.'),
        }
    }
}

export { PLATFORM_ROOT_NAME }
