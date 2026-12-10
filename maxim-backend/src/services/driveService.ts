/**
 * Maxim Drive catalog: folders/files indexed in Postgres, bytes in Google Drive.
 * Listing always comes from DB — never from Drive files.list (except connector root setup).
 */
import fs from 'fs'
import { prisma } from '../lib/prisma'
import {
    PROJECT_DRIVE_FOLDER_TEMPLATE,
    type DriveFolderTemplateNode,
} from '../config/projectDriveFolderTemplate'
import {
    createDriveFolder,
    deleteDriveItem,
    downloadDriveFile,
    ensurePlatformRootFolderId,
    getDrive,
    getDriveConnector,
    isDriveConfigured,
    moveDriveItem,
    renameDriveItem,
    uploadDriveFile,
} from './googleDriveClient'
import * as notificationService from './notificationService'
import type { drive_v3 } from 'googleapis'

function isOwnerOrHr(role: string) {
    return role === 'owner' || role === 'hr'
}

export function canManageDrive(role: string) {
    return isOwnerOrHr(role)
}

function assertCanManage(role: string) {
    if (!isOwnerOrHr(role)) throw { status: 403, message: 'Only Owner or HR can manage Drive' }
}

function parseJsonArray(raw: unknown): string[] {
    if (Array.isArray(raw)) return raw.map(String)
    if (typeof raw === 'string') {
        try {
            const parsed = JSON.parse(raw)
            return Array.isArray(parsed) ? parsed.map(String) : []
        } catch {
            return []
        }
    }
    return []
}

type AclFields = {
    visibility: string
    visibleToUserIds: unknown
    visibleToRoles: unknown
}

function canAccessAcl(subject: AclFields, userId: string, role: string): boolean {
    if (isOwnerOrHr(role)) return true
    if (subject.visibility === 'everyone') return true
    const userIds = parseJsonArray(subject.visibleToUserIds)
    const roles = parseJsonArray(subject.visibleToRoles)
    if (userIds.includes(userId)) return true
    if (roles.includes(role)) return true
    return false
}

function canViewFileDirect(
    file: AclFields & { uploadedById: string },
    userId: string,
    role: string,
): boolean {
    if (isOwnerOrHr(role)) return true
    if (file.uploadedById === userId) return true
    return canAccessAcl(file, userId, role)
}

function canViewFolderDirect(
    folder: AclFields & { createdById: string },
    userId: string,
    role: string,
): boolean {
    if (isOwnerOrHr(role)) return true
    if (folder.createdById === userId) return true
    return canAccessAcl(folder, userId, role)
}

function addAncestors(folderId: string | null, parentById: Map<string, string | null>, into: Set<string>) {
    let cursor: string | null = folderId
    const guard = new Set<string>()
    while (cursor && !guard.has(cursor)) {
        guard.add(cursor)
        into.add(cursor)
        cursor = parentById.get(cursor) ?? null
    }
}

function addDescendants(folderId: string, childrenByParent: Map<string, string[]>, into: Set<string>) {
    const stack = [folderId]
    while (stack.length) {
        const id = stack.pop()!
        for (const childId of childrenByParent.get(id) ?? []) {
            if (into.has(childId)) continue
            into.add(childId)
            stack.push(childId)
        }
    }
}

/**
 * Browse/access context for non-managers.
 * Folder share covers that folder and everything inside (subfolders + files, including later uploads).
 * Managers get null browsable = all folders.
 */
async function getDriveAccessContext(
    userId: string,
    role: string,
): Promise<{
    browsable: Set<string> | null
    contentFolderIds: Set<string> | null
    canViewFile: (file: AclFields & { uploadedById: string; folderId: string | null }) => boolean
}> {
    if (isOwnerOrHr(role)) {
        return {
            browsable: null,
            contentFolderIds: null,
            canViewFile: () => true,
        }
    }

    const [allFolders, allFiles] = await Promise.all([
        prisma.driveFolder.findMany({
            select: {
                id: true,
                parentId: true,
                createdById: true,
                visibility: true,
                visibleToUserIds: true,
                visibleToRoles: true,
            },
        }),
        prisma.driveFile.findMany({
            select: {
                folderId: true,
                visibility: true,
                visibleToUserIds: true,
                visibleToRoles: true,
                uploadedById: true,
            },
        }),
    ])

    const parentById = new Map(allFolders.map((f) => [f.id, f.parentId]))
    const childrenByParent = new Map<string, string[]>()
    for (const f of allFolders) {
        if (!f.parentId) continue
        const arr = childrenByParent.get(f.parentId) ?? []
        arr.push(f.id)
        childrenByParent.set(f.parentId, arr)
    }

    // Folders granted directly (or created by user), plus all descendants → contents visible
    const contentFolderIds = new Set<string>()
    for (const folder of allFolders) {
        if (!canViewFolderDirect(folder, userId, role)) continue
        contentFolderIds.add(folder.id)
        addDescendants(folder.id, childrenByParent, contentFolderIds)
    }

    const browsable = new Set<string>(contentFolderIds)
    for (const id of contentFolderIds) {
        addAncestors(parentById.get(id) ?? null, parentById, browsable)
    }

    for (const file of allFiles) {
        if (!canViewFileDirect(file, userId, role)) continue
        addAncestors(file.folderId, parentById, browsable)
    }

    return {
        browsable,
        contentFolderIds,
        canViewFile: (file) => {
            if (canViewFileDirect(file, userId, role)) return true
            if (file.folderId && contentFolderIds.has(file.folderId)) return true
            return false
        },
    }
}

async function userCanViewFile(
    file: AclFields & { uploadedById: string; folderId: string | null },
    userId: string,
    role: string,
): Promise<boolean> {
    if (canViewFileDirect(file, userId, role)) return true
    if (!file.folderId) return false

    const folders = await prisma.driveFolder.findMany({
        select: {
            id: true,
            parentId: true,
            createdById: true,
            visibility: true,
            visibleToUserIds: true,
            visibleToRoles: true,
        },
    })
    const parentById = new Map(folders.map((f) => [f.id, f.parentId]))
    const byId = new Map(folders.map((f) => [f.id, f]))

    let cursor: string | null = file.folderId
    const guard = new Set<string>()
    while (cursor && !guard.has(cursor)) {
        guard.add(cursor)
        const folder = byId.get(cursor)
        if (!folder) break
        if (canViewFolderDirect(folder, userId, role)) return true
        cursor = parentById.get(cursor) ?? null
    }
    return false
}

async function resolveParentGoogleId(parentId: string | null): Promise<{ dbParentId: string | null; googleParentId: string }> {
    if (!parentId) {
        const rootId = await ensurePlatformRootFolderId()
        return { dbParentId: null, googleParentId: rootId }
    }
    const parent = await prisma.driveFolder.findUnique({ where: { id: parentId } })
    if (!parent) throw { status: 404, message: 'Parent folder not found' }
    return { dbParentId: parent.id, googleParentId: parent.driveFolderId }
}

export async function listContents(userId: string, role: string, parentId: string | null) {
    const connector = await getDriveConnector()
    if (!connector?.googleDriveRootFolderId) {
        throw { status: 400, message: 'Google Drive is not set up yet. An Owner or HR must connect Drive first.' }
    }

    const access = await getDriveAccessContext(userId, role)
    if (parentId && access.browsable && !access.browsable.has(parentId)) {
        throw { status: 403, message: 'Forbidden' }
    }

    const folders = await prisma.driveFolder.findMany({
        where: { parentId: parentId ?? null },
        orderBy: { name: 'asc' },
        include: {
            _count: { select: { children: true, files: true } },
            job: { select: { id: true, title: true } },
            createdBy: { select: { id: true, firstName: true, lastName: true } },
            files: { select: { sizeBytes: true } },
        },
    })

    const files = await prisma.driveFile.findMany({
        where: { folderId: parentId ?? null },
        orderBy: { name: 'asc' },
        include: {
            uploadedBy: { select: { id: true, firstName: true, lastName: true } },
        },
    })

    // Inside a shared folder tree, show all child folders; at root / path-only folders, filter by browsable.
    const parentGrantsContents =
        parentId != null && (access.contentFolderIds == null || access.contentFolderIds.has(parentId))
    const visibleFolders =
        access.browsable == null
            ? folders
            : parentGrantsContents
              ? folders
              : folders.filter((f) => access.browsable!.has(f.id))
    const visibleFiles = files.filter((f) => access.canViewFile(f))
    const manager = isOwnerOrHr(role)

    return {
        canManage: manager,
        folders: visibleFolders.map((f) => ({
            id: f.id,
            name: f.name,
            parentId: f.parentId,
            jobId: f.jobId,
            isProjectRoot: f.isProjectRoot,
            jobTitle: f.job?.title ?? null,
            subfolderCount: f._count.children,
            fileCount: f._count.files,
            sizeBytes: f.files.reduce((sum, file) => sum + (file.sizeBytes || 0), 0),
            visibility: f.visibility,
            visibleToUserIds: parseJsonArray(f.visibleToUserIds),
            visibleToRoles: parseJsonArray(f.visibleToRoles),
            createdAt: f.createdAt,
            createdBy: `${f.createdBy.firstName} ${f.createdBy.lastName}`.trim(),
            createdById: f.createdBy.id,
        })),
        files: visibleFiles.map((f) => ({
            id: f.id,
            name: f.name,
            folderId: f.folderId,
            mimeType: f.mimeType,
            sizeBytes: f.sizeBytes,
            visibility: f.visibility,
            visibleToUserIds: parseJsonArray(f.visibleToUserIds),
            visibleToRoles: parseJsonArray(f.visibleToRoles),
            uploadedBy: `${f.uploadedBy.firstName} ${f.uploadedBy.lastName}`.trim(),
            uploadedById: f.uploadedById,
            createdAt: f.createdAt,
        })),
    }
}

export async function getFolderPath(userId: string, role: string, folderId: string) {
    const access = await getDriveAccessContext(userId, role)
    if (access.browsable && !access.browsable.has(folderId)) {
        throw { status: 403, message: 'Forbidden' }
    }

    const path: { id: string; name: string }[] = []
    let currentId: string | null = folderId
    const guard = new Set<string>()
    while (currentId) {
        if (guard.has(currentId)) break
        guard.add(currentId)
        const node: { id: string; name: string; parentId: string | null } | null = await prisma.driveFolder.findUnique({
            where: { id: currentId },
            select: { id: true, name: true, parentId: true },
        })
        if (!node) break
        path.unshift({ id: node.id, name: node.name })
        currentId = node.parentId
    }
    return path
}

export async function createFolder(userId: string, role: string, name: string, parentId: string | null) {
    assertCanManage(role)
    const trimmed = name.trim()
    if (!trimmed) throw { status: 400, message: 'Folder name is required' }

    const sibling = await prisma.driveFolder.findFirst({
        where: { parentId: parentId ?? null, name: trimmed },
    })
    if (sibling) throw { status: 400, message: 'A folder with this name already exists here' }

    const { dbParentId, googleParentId } = await resolveParentGoogleId(parentId)
    const driveFolderId = await createDriveFolder(trimmed, googleParentId)

    return prisma.driveFolder.create({
        data: {
            name: trimmed,
            parentId: dbParentId,
            driveFolderId,
            createdById: userId,
        },
    })
}

export async function renameFolder(userId: string, role: string, folderId: string, name: string) {
    assertCanManage(role)
    const trimmed = name.trim()
    if (!trimmed) throw { status: 400, message: 'Folder name is required' }

    const folder = await prisma.driveFolder.findUnique({ where: { id: folderId } })
    if (!folder) throw { status: 404, message: 'Folder not found' }

    const sibling = await prisma.driveFolder.findFirst({
        where: { parentId: folder.parentId, name: trimmed, NOT: { id: folderId } },
    })
    if (sibling) throw { status: 400, message: 'A folder with this name already exists here' }

    await renameDriveItem(folder.driveFolderId, trimmed)
    return prisma.driveFolder.update({ where: { id: folderId }, data: { name: trimmed } })
}

export async function deleteFolder(userId: string, role: string, folderId: string) {
    assertCanManage(role)
    const folder = await prisma.driveFolder.findUnique({
        where: { id: folderId },
        include: { _count: { select: { children: true, files: true } } },
    })
    if (!folder) throw { status: 404, message: 'Folder not found' }
    if (folder._count.children > 0 || folder._count.files > 0) {
        throw { status: 400, message: 'Folder must be empty before it can be deleted' }
    }
    // Fail the whole operation if Drive trash/delete fails — do not orphan Google items
    await deleteDriveItem(folder.driveFolderId)
    await prisma.driveFolder.delete({ where: { id: folderId } })
    return { ok: true }
}

export async function listAllFolders(role: string) {
    assertCanManage(role)
    return prisma.driveFolder.findMany({
        orderBy: { name: 'asc' },
        select: { id: true, name: true, parentId: true, isProjectRoot: true },
    })
}

export async function moveFolder(userId: string, role: string, folderId: string, targetParentId: string | null) {
    assertCanManage(role)
    const folder = await prisma.driveFolder.findUnique({ where: { id: folderId } })
    if (!folder) throw { status: 404, message: 'Folder not found' }

    const normalizedTarget = targetParentId || null
    if (normalizedTarget === folderId) {
        throw { status: 400, message: 'Cannot move a folder into itself' }
    }
    if ((folder.parentId ?? null) === normalizedTarget) {
        return folder
    }

    // Prevent moving a folder into one of its own descendants
    if (normalizedTarget) {
        let cursor: string | null = normalizedTarget
        const guard = new Set<string>()
        while (cursor && !guard.has(cursor)) {
            if (cursor === folderId) {
                throw { status: 400, message: 'Cannot move a folder into one of its own subfolders' }
            }
            guard.add(cursor)
            const node: { parentId: string | null } | null = await prisma.driveFolder.findUnique({
                where: { id: cursor },
                select: { parentId: true },
            })
            cursor = node?.parentId ?? null
        }
    }

    const sibling = await prisma.driveFolder.findFirst({
        where: { parentId: normalizedTarget, name: folder.name, NOT: { id: folderId } },
    })
    if (sibling) {
        throw { status: 400, message: `A folder named "${folder.name}" already exists in the destination` }
    }

    const { dbParentId, googleParentId } = await resolveParentGoogleId(normalizedTarget)
    await moveDriveItem(folder.driveFolderId, googleParentId)
    return prisma.driveFolder.update({
        where: { id: folderId },
        data: { parentId: dbParentId },
    })
}

export async function moveFile(userId: string, role: string, fileId: string, targetFolderId: string | null) {
    assertCanManage(role)
    const file = await prisma.driveFile.findUnique({ where: { id: fileId } })
    if (!file) throw { status: 404, message: 'File not found' }

    const normalizedTarget = targetFolderId || null
    if ((file.folderId ?? null) === normalizedTarget) {
        return file
    }

    const { dbParentId, googleParentId } = await resolveParentGoogleId(normalizedTarget)
    await moveDriveItem(file.driveFileId, googleParentId)
    return prisma.driveFile.update({
        where: { id: fileId },
        data: { folderId: dbParentId },
    })
}

const SEED_CONCURRENCY = 4

async function mapPool<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = new Array(items.length)
    let next = 0
    async function worker() {
        while (next < items.length) {
            const i = next++
            results[i] = await fn(items[i])
        }
    }
    const workers = Array.from({ length: Math.min(concurrency, items.length) || 1 }, () => worker())
    await Promise.all(workers)
    return results
}

/**
 * Seed / resume Maxim template under a project root.
 * Skips folders that already exist by name (safe after a timed-out create).
 */
async function seedTemplateTree(
    nodes: DriveFolderTemplateNode[],
    parentDbId: string,
    parentDriveId: string,
    userId: string,
    drive: drive_v3.Drive,
) {
    const existingChildren = await prisma.driveFolder.findMany({
        where: { parentId: parentDbId },
        select: { id: true, name: true, driveFolderId: true },
    })
    const byName = new Map(existingChildren.map((c) => [c.name, c]))

    const createdOrExisting = await mapPool(nodes, SEED_CONCURRENCY, async (node) => {
        const found = byName.get(node.name)
        if (found) return { node, dbId: found.id, driveId: found.driveFolderId }
        const driveFolderId = await createDriveFolder(node.name, parentDriveId, drive)
        const created = await prisma.driveFolder.create({
            data: {
                name: node.name,
                parentId: parentDbId,
                driveFolderId,
                createdById: userId,
            },
        })
        return { node, dbId: created.id, driveId: driveFolderId }
    })

    for (const row of createdOrExisting) {
        if (row.node.children?.length) {
            await seedTemplateTree(row.node.children, row.dbId, row.driveId, userId, drive)
        }
    }
}

/** Create project directory from job (1 job → 1 root). Seeds Maxim folder template. */
export async function createProjectDirectory(userId: string, role: string, jobId: string, parentId: string | null = null) {
    assertCanManage(role)

    const drive = await getDrive()
    const existing = await prisma.driveFolder.findUnique({ where: { jobId } })
    if (existing) {
        // Resume seeding if a previous attempt timed out mid-template
        await seedTemplateTree(PROJECT_DRIVE_FOLDER_TEMPLATE, existing.id, existing.driveFolderId, userId, drive)
        return existing
    }

    const job = await prisma.job.findUnique({
        where: { id: jobId },
        select: { id: true, title: true },
    })
    if (!job) throw { status: 404, message: 'Job not found' }

    const { dbParentId, googleParentId } = await resolveParentGoogleId(parentId)
    const rootName = job.title.trim() || 'Untitled Project'
    const driveFolderId = await createDriveFolder(rootName, googleParentId, drive)

    const root = await prisma.driveFolder.create({
        data: {
            name: rootName,
            parentId: dbParentId,
            driveFolderId,
            jobId: job.id,
            isProjectRoot: true,
            createdById: userId,
        },
    })

    await seedTemplateTree(PROJECT_DRIVE_FOLDER_TEMPLATE, root.id, driveFolderId, userId, drive)

    return root
}

export async function listJobsForDrive(role: string) {
    assertCanManage(role)
    const jobs = await prisma.job.findMany({
        orderBy: [{ status: 'asc' }, { title: 'asc' }],
        select: {
            id: true,
            title: true,
            status: true,
            site: { select: { name: true } },
            driveRootFolder: { select: { id: true } },
        },
    })
    return jobs.map((j) => ({
        id: j.id,
        title: j.title,
        status: j.status,
        siteName: j.site?.name ?? '',
        hasDriveRoot: Boolean(j.driveRootFolder),
        driveRootFolderId: j.driveRootFolder?.id ?? null,
    }))
}

export async function uploadFile(
    userId: string,
    role: string,
    opts: { name: string; folderId: string | null; filePath: string; mimeType: string; originalName: string; sizeBytes: number },
) {
    assertCanManage(role)
    const displayName = (opts.name || opts.originalName || 'Untitled').trim()
    const { dbParentId, googleParentId } = await resolveParentGoogleId(opts.folderId)

    const stream = fs.createReadStream(opts.filePath)
    const uploaded = await uploadDriveFile({
        name: displayName,
        parentDriveId: googleParentId,
        mimeType: opts.mimeType || 'application/octet-stream',
        body: stream,
    })

    const sizeBytes = uploaded.size ? parseInt(uploaded.size, 10) : opts.sizeBytes

    return prisma.driveFile.create({
        data: {
            name: displayName,
            folderId: dbParentId,
            driveFileId: uploaded.id,
            mimeType: opts.mimeType || null,
            sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : opts.sizeBytes,
            uploadedById: userId,
            visibility: 'restricted',
        },
    })
}

export async function getFileForDownload(userId: string, role: string, fileId: string) {
    const file = await prisma.driveFile.findUnique({ where: { id: fileId } })
    if (!file) throw { status: 404, message: 'File not found' }
    if (!(await userCanViewFile(file, userId, role))) throw { status: 403, message: 'Forbidden' }
    const { stream, mimeType } = await downloadDriveFile(file.driveFileId)
    return { file, stream, mimeType: mimeType || file.mimeType || 'application/octet-stream' }
}

export async function deleteFile(userId: string, role: string, fileId: string) {
    assertCanManage(role)
    const file = await prisma.driveFile.findUnique({ where: { id: fileId } })
    if (!file) throw { status: 404, message: 'File not found' }
    // Fail the whole operation if Drive trash/delete fails — do not orphan Google items
    await deleteDriveItem(file.driveFileId)
    await prisma.driveFile.delete({ where: { id: fileId } })
    return { ok: true }
}

export async function renameFile(userId: string, role: string, fileId: string, name: string) {
    assertCanManage(role)
    const trimmed = name.trim()
    if (!trimmed) throw { status: 400, message: 'File name is required' }

    const file = await prisma.driveFile.findUnique({ where: { id: fileId } })
    if (!file) throw { status: 404, message: 'File not found' }

    await renameDriveItem(file.driveFileId, trimmed)
    const updated = await prisma.driveFile.update({
        where: { id: fileId },
        data: { name: trimmed },
        include: {
            uploadedBy: { select: { id: true, firstName: true, lastName: true } },
        },
    })

    return {
        id: updated.id,
        name: updated.name,
        folderId: updated.folderId,
        mimeType: updated.mimeType,
        sizeBytes: updated.sizeBytes,
        visibility: updated.visibility,
        visibleToUserIds: parseJsonArray(updated.visibleToUserIds),
        visibleToRoles: parseJsonArray(updated.visibleToRoles),
        uploadedBy: `${updated.uploadedBy.firstName} ${updated.uploadedBy.lastName}`.trim(),
        uploadedById: updated.uploadedById,
        createdAt: updated.createdAt,
    }
}

async function resolveShareRecipientIds(opts: {
    visibility: string
    visibleToUserIds: string[]
    visibleToRoles: string[]
    excludeUserId: string
}): Promise<string[]> {
    const ids = new Set<string>()

    if (opts.visibility === 'everyone') {
        const users = await prisma.user.findMany({
            where: {
                isActive: true,
                role: { in: ['supervisor', 'labourer', 'user'] },
                NOT: { id: opts.excludeUserId },
            },
            select: { id: true },
        })
        for (const u of users) ids.add(u.id)
        return [...ids]
    }

    for (const id of opts.visibleToUserIds) {
        if (id && id !== opts.excludeUserId) ids.add(id)
    }

    const roles = opts.visibleToRoles.filter((r) => r && r !== 'owner' && r !== 'hr')
    if (roles.length > 0) {
        const byRole = await prisma.user.findMany({
            where: {
                isActive: true,
                role: { in: roles },
                NOT: { id: opts.excludeUserId },
            },
            select: { id: true },
        })
        for (const u of byRole) ids.add(u.id)
    }

    return [...ids]
}

async function notifyShareRecipients(opts: {
    userId: string
    itemName: string
    itemKind: 'file' | 'folder'
    previousVisibility: string
    previousUserIds: Set<string>
    previousRoles: Set<string>
    visibility: string
    visibleToUserIds: string[]
    visibleToRoles: string[]
}) {
    const sharer = await prisma.user.findUnique({
        where: { id: opts.userId },
        select: { firstName: true, lastName: true },
    })
    const sharerName = sharer ? `${sharer.firstName} ${sharer.lastName}`.trim() : 'Someone'

    let notifyIds: string[] = []
    if (opts.visibility === 'everyone') {
        if (opts.previousVisibility !== 'everyone') {
            notifyIds = await resolveShareRecipientIds({
                visibility: opts.visibility,
                visibleToUserIds: opts.visibleToUserIds,
                visibleToRoles: opts.visibleToRoles,
                excludeUserId: opts.userId,
            })
        }
    } else {
        const newlyAddedUserIds = opts.visibleToUserIds.filter((id) => !opts.previousUserIds.has(id))
        const newlyAddedRoles = opts.visibleToRoles.filter((r) => !opts.previousRoles.has(r))
        const fromUsers = newlyAddedUserIds.filter((id) => id !== opts.userId)
        let fromRoles: string[] = []
        if (newlyAddedRoles.length > 0) {
            fromRoles = await resolveShareRecipientIds({
                visibility: 'restricted',
                visibleToUserIds: [],
                visibleToRoles: newlyAddedRoles,
                excludeUserId: opts.userId,
            })
        }
        notifyIds = [...new Set([...fromUsers, ...fromRoles])]
    }

    const title =
        opts.itemKind === 'folder' ? 'Drive folder shared with you' : 'Drive file shared with you'
    const bodyExtra =
        opts.itemKind === 'folder' ? ' (including files and subfolders inside)' : ''

    await Promise.all(
        notifyIds.map((recipientId) =>
            notificationService
                .createNotification({
                    userId: recipientId,
                    title,
                    body: `${sharerName} shared “${opts.itemName}” with you in Drive${bodyExtra}.`,
                    type: 'info',
                    linkTo: '/drive',
                    emailPreferenceKey: 'announcements',
                })
                .catch(() => {}),
        ),
    )
}

export async function shareFile(
    userId: string,
    role: string,
    fileId: string,
    opts: { visibility?: string; visibleToUserIds?: string[]; visibleToRoles?: string[] },
) {
    assertCanManage(role)
    const file = await prisma.driveFile.findUnique({ where: { id: fileId } })
    if (!file) throw { status: 404, message: 'File not found' }

    const previousVisibility = file.visibility
    const previousUserIds = new Set(parseJsonArray(file.visibleToUserIds))
    const previousRoles = new Set(parseJsonArray(file.visibleToRoles))

    const visibility = opts.visibility ?? file.visibility
    if (visibility !== 'restricted' && visibility !== 'everyone') {
        throw { status: 400, message: 'visibility must be restricted or everyone' }
    }

    const visibleToUserIds =
        opts.visibleToUserIds !== undefined ? opts.visibleToUserIds.map(String) : parseJsonArray(file.visibleToUserIds)
    const visibleToRoles =
        opts.visibleToRoles !== undefined ? opts.visibleToRoles.map(String) : parseJsonArray(file.visibleToRoles)

    const updated = await prisma.driveFile.update({
        where: { id: fileId },
        data: {
            visibility,
            visibleToUserIds,
            visibleToRoles,
        },
        include: {
            uploadedBy: { select: { id: true, firstName: true, lastName: true } },
        },
    })

    await notifyShareRecipients({
        userId,
        itemName: updated.name,
        itemKind: 'file',
        previousVisibility,
        previousUserIds,
        previousRoles,
        visibility,
        visibleToUserIds,
        visibleToRoles,
    })

    return {
        id: updated.id,
        name: updated.name,
        folderId: updated.folderId,
        mimeType: updated.mimeType,
        sizeBytes: updated.sizeBytes,
        visibility: updated.visibility,
        visibleToUserIds: parseJsonArray(updated.visibleToUserIds),
        visibleToRoles: parseJsonArray(updated.visibleToRoles),
        uploadedBy: `${updated.uploadedBy.firstName} ${updated.uploadedBy.lastName}`.trim(),
        uploadedById: updated.uploadedById,
        createdAt: updated.createdAt,
    }
}

export async function shareFolder(
    userId: string,
    role: string,
    folderId: string,
    opts: { visibility?: string; visibleToUserIds?: string[]; visibleToRoles?: string[] },
) {
    assertCanManage(role)
    const folder = await prisma.driveFolder.findUnique({ where: { id: folderId } })
    if (!folder) throw { status: 404, message: 'Folder not found' }

    const previousVisibility = folder.visibility
    const previousUserIds = new Set(parseJsonArray(folder.visibleToUserIds))
    const previousRoles = new Set(parseJsonArray(folder.visibleToRoles))

    const visibility = opts.visibility ?? folder.visibility
    if (visibility !== 'restricted' && visibility !== 'everyone') {
        throw { status: 400, message: 'visibility must be restricted or everyone' }
    }

    const visibleToUserIds =
        opts.visibleToUserIds !== undefined
            ? opts.visibleToUserIds.map(String)
            : parseJsonArray(folder.visibleToUserIds)
    const visibleToRoles =
        opts.visibleToRoles !== undefined
            ? opts.visibleToRoles.map(String)
            : parseJsonArray(folder.visibleToRoles)

    const updated = await prisma.driveFolder.update({
        where: { id: folderId },
        data: {
            visibility,
            visibleToUserIds,
            visibleToRoles,
        },
        include: {
            createdBy: { select: { id: true, firstName: true, lastName: true } },
            _count: { select: { children: true, files: true } },
            job: { select: { id: true, title: true } },
            files: { select: { sizeBytes: true } },
        },
    })

    await notifyShareRecipients({
        userId,
        itemName: updated.name,
        itemKind: 'folder',
        previousVisibility,
        previousUserIds,
        previousRoles,
        visibility,
        visibleToUserIds,
        visibleToRoles,
    })

    return {
        id: updated.id,
        name: updated.name,
        parentId: updated.parentId,
        jobId: updated.jobId,
        isProjectRoot: updated.isProjectRoot,
        jobTitle: updated.job?.title ?? null,
        subfolderCount: updated._count.children,
        fileCount: updated._count.files,
        sizeBytes: updated.files.reduce((sum, file) => sum + (file.sizeBytes || 0), 0),
        visibility: updated.visibility,
        visibleToUserIds: parseJsonArray(updated.visibleToUserIds),
        visibleToRoles: parseJsonArray(updated.visibleToRoles),
        createdAt: updated.createdAt,
        createdBy: `${updated.createdBy.firstName} ${updated.createdBy.lastName}`.trim(),
        createdById: updated.createdBy.id,
    }
}

export async function getConnectionSummary() {
    return {
        configured: isDriveConfigured(),
        connector: await getDriveConnector().then((c) =>
            c
                ? {
                      id: c.id,
                      email: c.email,
                      name: `${c.firstName} ${c.lastName}`.trim(),
                      connectedAt: c.googleDriveConnectedAt,
                      hasRoot: Boolean(c.googleDriveRootFolderId),
                      sharedDriveId: c.googleDriveSharedDriveId,
                      sharedDriveName: c.googleDriveSharedDriveName,
                  }
                : null,
        ),
    }
}
