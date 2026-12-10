import { Router } from 'express'
import multer from 'multer'
import path from 'path'
import fs from 'fs'
import { v4 as uuidv4 } from 'uuid'
import { authenticate } from '../middleware/authenticate'
import { ensureUploadDir } from '../utils/uploadDir'
import { LIBRARY_ALLOWED_MIME_TYPES } from '../utils/fileValidation'
import * as googleDriveAuthService from '../services/googleDriveAuthService'
import * as driveService from '../services/driveService'

const router = Router()

const uploadDir = ensureUploadDir()
const MAX_FILE_SIZE = (parseInt(process.env.MAX_FILE_SIZE_MB || '50', 10)) * 1024 * 1024
const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
        try {
            ensureUploadDir()
            cb(null, uploadDir)
        } catch (e) {
            cb(e as Error, uploadDir)
        }
    },
    filename: (_req, _file, cb) => {
        const ext = path.extname(_file.originalname || '').toLowerCase() || ''
        cb(null, `drive-${Date.now()}-${uuidv4()}${ext}`)
    },
})
const upload = multer({
    storage,
    limits: { fileSize: MAX_FILE_SIZE },
    fileFilter: (_req, file, cb) => {
        if (!(LIBRARY_ALLOWED_MIME_TYPES as readonly string[]).includes(file.mimetype)) {
            return cb(new Error('Only PDF, Word, Excel, PowerPoint, CSV, TXT, ZIP, PNG, or JPEG files are allowed'))
        }
        cb(null, true)
    },
})

/** Return Google OAuth URL (user must be logged in). */
router.get('/auth-url', authenticate, (req, res, next) => {
    try {
        if (req.user!.role !== 'owner' && req.user!.role !== 'hr') {
            return res.status(403).json({ error: 'Only Owner or HR can connect Google Drive' })
        }
        const url = googleDriveAuthService.getAuthUrl(req.user!.id)
        res.json({ url })
    } catch (e) {
        next(e)
    }
})

router.get('/connect', authenticate, (req, res, next) => {
    try {
        if (req.user!.role !== 'owner' && req.user!.role !== 'hr') {
            return res.status(403).json({ error: 'Only Owner or HR can connect Google Drive' })
        }
        const url = googleDriveAuthService.getAuthUrl(req.user!.id)
        res.redirect(302, url)
    } catch (e) {
        next(e)
    }
})

/** Google redirects here with ?code=...&state=... (no auth middleware). */
router.get('/callback', async (req, res, next) => {
    const frontendOrigin = process.env.FRONTEND_URL || 'http://localhost:5173'
    try {
        const code = req.query.code as string
        const state = req.query.state as string
        if (!code || !state) {
            return res.redirect(302, `${frontendOrigin}/drive?drive=error`)
        }
        const redirectUrl = await googleDriveAuthService.handleCallback(code, state)
        res.redirect(302, redirectUrl)
    } catch (e) {
        console.error('[GoogleDrive] callback error:', e)
        res.redirect(302, `${frontendOrigin}/drive?drive=error`)
    }
})

router.get('/status', authenticate, async (req, res, next) => {
    try {
        const status = await googleDriveAuthService.getStatus(req.user!.id)
        res.json(status)
    } catch (e) {
        next(e)
    }
})

router.post('/disconnect', authenticate, async (req, res, next) => {
    try {
        await googleDriveAuthService.disconnect(req.user!.id, req.user!.role)
        res.json({ message: 'Disconnected' })
    } catch (e) {
        next(e)
    }
})

/** Shared Drives visible to the connected Workspace account. */
router.get('/shared-drives', authenticate, async (req, res, next) => {
    try {
        const drives = await googleDriveAuthService.getSharedDriveOptions(req.user!.role)
        res.json(drives)
    } catch (e) {
        next(e)
    }
})

/**
 * Choose storage target after OAuth connect.
 * Body: { sharedDriveId: string | null, sharedDriveName?: string }
 * null / omitted sharedDriveId = My Drive
 */
router.post('/select-target', authenticate, async (req, res, next) => {
    try {
        const raw = req.body?.sharedDriveId
        const sharedDriveId =
            raw === undefined || raw === null || raw === '' || raw === 'my-drive' ? null : String(raw)
        const sharedDriveName = req.body?.sharedDriveName ? String(req.body.sharedDriveName) : null
        const result = await googleDriveAuthService.setDriveTarget(req.user!.role, {
            sharedDriveId,
            sharedDriveName,
        })
        res.json(result)
    } catch (e) {
        next(e)
    }
})

router.get('/jobs', authenticate, async (req, res, next) => {
    try {
        const jobs = await driveService.listJobsForDrive(req.user!.role)
        res.json(jobs)
    } catch (e) {
        next(e)
    }
})

router.get('/contents', authenticate, async (req, res, next) => {
    try {
        const folderIdRaw = req.query.folderId as string | undefined
        const folderId =
            folderIdRaw === undefined || folderIdRaw === '' || folderIdRaw === 'root' ? null : folderIdRaw
        const contents = await driveService.listContents(req.user!.id, req.user!.role, folderId)
        res.json(contents)
    } catch (e) {
        next(e)
    }
})

router.get('/folders/all', authenticate, async (req, res, next) => {
    try {
        const folders = await driveService.listAllFolders(req.user!.role)
        res.json(folders)
    } catch (e) {
        next(e)
    }
})

router.get('/folders/:folderId/path', authenticate, async (req, res, next) => {
    try {
        const pathItems = await driveService.getFolderPath(req.user!.id, req.user!.role, req.params.folderId)
        res.json(pathItems)
    } catch (e) {
        next(e)
    }
})

router.post('/folders', authenticate, async (req, res, next) => {
    try {
        const name = (req.body?.name as string) || ''
        const parentId = req.body?.parentId ? String(req.body.parentId) : null
        const folder = await driveService.createFolder(req.user!.id, req.user!.role, name, parentId)
        res.status(201).json(folder)
    } catch (e) {
        next(e)
    }
})

router.patch('/folders/:folderId', authenticate, async (req, res, next) => {
    try {
        const folder = await driveService.renameFolder(
            req.user!.id,
            req.user!.role,
            req.params.folderId,
            (req.body?.name as string) || '',
        )
        res.json(folder)
    } catch (e) {
        next(e)
    }
})

router.delete('/folders/:folderId', authenticate, async (req, res, next) => {
    try {
        const result = await driveService.deleteFolder(req.user!.id, req.user!.role, req.params.folderId)
        res.json(result)
    } catch (e) {
        next(e)
    }
})

router.post('/folders/:folderId/move', authenticate, async (req, res, next) => {
    try {
        const raw = req.body?.parentId
        const parentId = raw === undefined || raw === null || raw === '' || raw === 'root' ? null : String(raw)
        const folder = await driveService.moveFolder(req.user!.id, req.user!.role, req.params.folderId, parentId)
        res.json(folder)
    } catch (e) {
        next(e)
    }
})

/** Create project directory (1 job → 1 root) with Maxim template. Resumes if a prior run timed out. */
router.post('/project-directory', authenticate, async (req, res, next) => {
    try {
        const jobId = req.body?.jobId as string
        if (!jobId) return res.status(400).json({ error: 'jobId is required' })
        const parentId = req.body?.parentId ? String(req.body.parentId) : null
        const folder = await driveService.createProjectDirectory(req.user!.id, req.user!.role, jobId, parentId)
        res.status(201).json(folder)
    } catch (e) {
        next(e)
    }
})

router.post('/files', authenticate, upload.single('file'), async (req, res, next) => {
    const tmpPath = req.file?.path
    try {
        if (!req.file) return res.status(400).json({ error: 'file is required' })
        const name = (req.body?.name as string) || req.file.originalname
        const folderIdRaw = req.body?.folderId as string | undefined
        const folderId =
            folderIdRaw === undefined || folderIdRaw === '' || folderIdRaw === 'root' || folderIdRaw === 'null'
                ? null
                : folderIdRaw

        const file = await driveService.uploadFile(req.user!.id, req.user!.role, {
            name,
            folderId,
            filePath: req.file.path,
            mimeType: req.file.mimetype,
            originalName: req.file.originalname,
            sizeBytes: req.file.size,
        })
        res.status(201).json(file)
    } catch (e) {
        next(e)
    } finally {
        if (tmpPath && fs.existsSync(tmpPath)) {
            try {
                fs.unlinkSync(tmpPath)
            } catch {
                /* ignore */
            }
        }
    }
})

router.get('/files/:fileId/download', authenticate, async (req, res, next) => {
    try {
        const { file, stream, mimeType } = await driveService.getFileForDownload(
            req.user!.id,
            req.user!.role,
            req.params.fileId,
        )
        const disposition = req.query.download === '1' ? 'attachment' : 'inline'
        res.setHeader('Content-Type', mimeType)
        res.setHeader(
            'Content-Disposition',
            `${disposition}; filename="${encodeURIComponent(file.name).replace(/['()]/g, '_')}"`,
        )
        stream.pipe(res)
    } catch (e) {
        next(e)
    }
})

router.delete('/files/:fileId', authenticate, async (req, res, next) => {
    try {
        const result = await driveService.deleteFile(req.user!.id, req.user!.role, req.params.fileId)
        res.json(result)
    } catch (e) {
        next(e)
    }
})

router.patch('/files/:fileId', authenticate, async (req, res, next) => {
    try {
        const file = await driveService.renameFile(
            req.user!.id,
            req.user!.role,
            req.params.fileId,
            (req.body?.name as string) || '',
        )
        res.json(file)
    } catch (e) {
        next(e)
    }
})

router.patch('/files/:fileId/share', authenticate, async (req, res, next) => {
    try {
        const file = await driveService.shareFile(req.user!.id, req.user!.role, req.params.fileId, {
            visibility: req.body?.visibility,
            visibleToUserIds: req.body?.visibleToUserIds,
            visibleToRoles: req.body?.visibleToRoles,
        })
        res.json(file)
    } catch (e) {
        next(e)
    }
})

router.patch('/folders/:folderId/share', authenticate, async (req, res, next) => {
    try {
        const folder = await driveService.shareFolder(req.user!.id, req.user!.role, req.params.folderId, {
            visibility: req.body?.visibility,
            visibleToUserIds: req.body?.visibleToUserIds,
            visibleToRoles: req.body?.visibleToRoles,
        })
        res.json(folder)
    } catch (e) {
        next(e)
    }
})

router.post('/files/:fileId/move', authenticate, async (req, res, next) => {
    try {
        const raw = req.body?.folderId
        const folderId = raw === undefined || raw === null || raw === '' || raw === 'root' ? null : String(raw)
        const file = await driveService.moveFile(req.user!.id, req.user!.role, req.params.fileId, folderId)
        res.json(file)
    } catch (e) {
        next(e)
    }
})

export default router
