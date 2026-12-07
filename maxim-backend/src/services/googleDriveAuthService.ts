/**
 * Google Drive OAuth connect/disconnect.
 * Requires: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_DRIVE_REDIRECT_URI, FRONTEND_URL
 * Shared Drive is selected in the UI after connect — not from .env.
 */
import { prisma } from '../lib/prisma'
import { signDriveConnectState, verifyDriveConnectState } from '../utils/jwt'
import {
    getOAuth2Client,
    isDriveConfigured,
    getDriveConnector,
    listSharedDrives,
    selectDriveTarget,
    fetchGoogleAccountEmail,
} from './googleDriveClient'

const frontendOrigin = process.env.FRONTEND_URL || 'http://localhost:5173'

/**
 * Full drive scope so we can list Shared Drives and create folders/files there.
 * App still only indexes files created via Maxim in our DB.
 */
const SCOPES = ['https://www.googleapis.com/auth/drive']

export function getAuthUrl(userId: string): string {
    if (!isDriveConfigured()) throw { status: 503, message: 'Google Drive integration is not configured' }
    const oauth2 = getOAuth2Client()
    const state = signDriveConnectState(userId)
    return oauth2.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: SCOPES,
        state,
    })
}

export async function handleCallback(code: string, state: string): Promise<string> {
    const { userId } = verifyDriveConnectState(state)
    const oauth2 = getOAuth2Client()
    const { tokens } = await oauth2.getToken(code)
    if (!tokens.refresh_token) {
        throw new Error('Google did not return a refresh token. Revoke app access in Google Account and try again.')
    }
    await prisma.user.update({
        where: { id: userId },
        data: {
            googleDriveRefreshToken: tokens.refresh_token,
            googleDriveConnectedAt: new Date(),
            googleDriveAccountEmail: null,
            googleDriveRootFolderId: null,
            googleDriveSharedDriveId: null,
            googleDriveSharedDriveName: null,
        },
    })

    // Persist the Google identity used for OAuth (often differs from Maxim login email)
    try {
        const googleEmail = await fetchGoogleAccountEmail()
        if (googleEmail) {
            await prisma.user.update({
                where: { id: userId },
                data: { googleDriveAccountEmail: googleEmail },
            })
        }
    } catch (err) {
        console.error('[GoogleDrive] failed to resolve Google account email after connect:', err)
    }

    return `${frontendOrigin}/drive?drive=connected`
}

export async function getStatus(userId: string): Promise<{
    connected: boolean
    configured: boolean
    needsTargetSelection: boolean
    target?: {
        sharedDriveId: string | null
        sharedDriveName: string | null
        rootFolderId: string | null
        label: string
    }
    connectedBy?: {
        id: string
        /** Google account email used for Drive OAuth */
        email: string
        /** Maxim platform user display name (who clicked Connect) */
        name: string
        maximEmail?: string
    }
    isConnector?: boolean
}> {
    const configured = isDriveConfigured()
    if (!configured) {
        return { connected: false, configured: false, needsTargetSelection: false }
    }

    let connector = await getDriveConnector()
    if (!connector) {
        return { connected: false, configured: true, needsTargetSelection: false }
    }

    // Backfill Google email for connections made before this field existed
    if (!connector.googleDriveAccountEmail) {
        try {
            const googleEmail = await fetchGoogleAccountEmail()
            if (googleEmail) {
                await prisma.user.update({
                    where: { id: connector.id },
                    data: { googleDriveAccountEmail: googleEmail },
                })
                connector = { ...connector, googleDriveAccountEmail: googleEmail }
            }
        } catch (err) {
            console.error('[GoogleDrive] failed to backfill Google account email:', err)
            // If token was cleared due to invalid_grant, report disconnected
            connector = (await getDriveConnector()) as typeof connector
            if (!connector?.googleDriveRefreshToken) {
                return { connected: false, configured: true, needsTargetSelection: false }
            }
        }
    }

    const needsTargetSelection = !connector.googleDriveRootFolderId
    const label = connector.googleDriveSharedDriveId
        ? connector.googleDriveSharedDriveName || 'Shared Drive'
        : connector.googleDriveRootFolderId
          ? 'My Drive'
          : ''

    return {
        connected: true,
        configured: true,
        needsTargetSelection,
        isConnector: connector.id === userId,
        connectedBy: {
            id: connector.id,
            email: connector.googleDriveAccountEmail || connector.email,
            maximEmail: connector.email,
            name: `${connector.firstName} ${connector.lastName}`.trim(),
        },
        target: {
            sharedDriveId: connector.googleDriveSharedDriveId,
            sharedDriveName: connector.googleDriveSharedDriveName,
            rootFolderId: connector.googleDriveRootFolderId,
            label,
        },
    }
}

export async function getSharedDriveOptions(role: string) {
    if (role !== 'owner' && role !== 'hr') throw { status: 403, message: 'Only Owner or HR can manage Drive' }
    const connector = await getDriveConnector()
    if (!connector) throw { status: 400, message: 'Google Drive is not connected' }
    return listSharedDrives()
}

export async function setDriveTarget(
    role: string,
    opts: { sharedDriveId: string | null; sharedDriveName?: string | null },
) {
    if (role !== 'owner' && role !== 'hr') throw { status: 403, message: 'Only Owner or HR can manage Drive' }
    return selectDriveTarget(opts)
}

export async function disconnect(userId: string, role: string): Promise<void> {
    if (role !== 'owner' && role !== 'hr') throw { status: 403, message: 'Only Owner or HR can disconnect Google Drive' }
    const connector = await getDriveConnector()
    if (!connector) return
    if (connector.id !== userId && role !== 'owner') {
        throw { status: 403, message: 'Only the connected user or an Owner can disconnect Drive' }
    }
    await prisma.user.update({
        where: { id: connector.id },
        data: {
            googleDriveRefreshToken: null,
            googleDriveConnectedAt: null,
            googleDriveAccountEmail: null,
            googleDriveRootFolderId: null,
            googleDriveSharedDriveId: null,
            googleDriveSharedDriveName: null,
        },
    })
}
