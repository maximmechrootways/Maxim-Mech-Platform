import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import 'file-icon-vectors/dist/file-icon-square-o.min.css'
import { Button } from '@/components/ui/Button'
import {
  createDriveFolder,
  createProjectDirectory,
  deleteDriveFile,
  deleteDriveFolder,
  disconnectDrive,
  fetchAllDriveFolders,
  fetchDriveAuthUrl,
  fetchDriveContents,
  fetchDriveFileBlob,
  fetchDriveFolderPath,
  fetchDriveJobs,
  fetchDriveStatus,
  fetchSharedDrives,
  moveDriveFile,
  moveDriveFolder,
  renameDriveFile,
  renameDriveFolder,
  selectDriveTarget,
  shareDriveFile,
  shareDriveFolder,
  uploadDriveFile,
  type DriveFile,
  type DriveFolder,
  type DriveFolderOption,
  type DriveJobOption,
  type DrivePathItem,
  type DriveStatus,
  type SharedDriveOption,
} from '@/api/googleDrive'
import { fetchUsersAdmin } from '@/api/users'
import { useUser } from '@/contexts/UserContext'
import type { DocumentVisibility, UserRole } from '@/types'
import { downloadBlob, quickViewBlob } from '@/utils/fileActions'

const SHARE_ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: 'owner', label: 'Owner' },
  { value: 'hr', label: 'HR' },
  { value: 'supervisor', label: 'Supervisor' },
  { value: 'labourer', label: 'Labourer' },
]

function errMessage(err: unknown, fallback: string) {
  return (
    (err as { response?: { data?: { error?: string; message?: string } } })?.response?.data?.error ??
    (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
    (err as { message?: string })?.message ??
    fallback
  )
}

function isDriveReconnectError(message: string) {
  return /reconnect|connection expired|invalid_grant|revoked/i.test(message)
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let n = bytes
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i += 1
  }
  const digits = i === 0 ? 0 : n >= 10 ? 0 : 1
  return `${n.toFixed(digits)} ${units[i]}`
}

function formatCreatedAt(iso: string | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function fileTypeLabel(mimeType: string | null | undefined, name: string): string {
  if (mimeType?.includes('pdf') || /\.pdf$/i.test(name)) return 'PDF'
  if (mimeType?.includes('word') || /\.docx?$/i.test(name)) return 'Word'
  if (mimeType?.includes('csv') || /\.csv$/i.test(name)) return 'CSV'
  if (mimeType?.includes('sheet') || mimeType?.includes('excel') || /\.xlsx?$/i.test(name)) return 'Excel'
  if (mimeType?.includes('presentation') || /\.pptx?$/i.test(name)) return 'PowerPoint'
  if (mimeType?.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(name)) return 'Image'
  if (mimeType?.includes('zip') || /\.zip$/i.test(name)) return 'ZIP'
  if (mimeType?.startsWith('text/') || /\.txt$/i.test(name)) return 'Text'
  const ext = name.includes('.') ? name.split('.').pop()?.toUpperCase() : null
  return ext || 'File'
}

/** Extension key for file-icon-vectors (same idea as PHP getFileIcon). */
function getFileIcon(filename: string): string {
  const lastDot = filename.lastIndexOf('.')
  const ext = lastDot >= 0 ? filename.slice(lastDot + 1).toLowerCase() : ''
  if (!ext) return 'blank'
  if (ext === 'eml' || ext === 'msg') return 'pst'
  return ext
}

function FolderIcon() {
  return <span aria-hidden className="fiv-sqo fiv-icon-folder shrink-0 text-[1.25rem] leading-none" />
}

function FileTypeIcon({ name }: { name: string }) {
  const icon = getFileIcon(name)
  return (
    <span
      aria-hidden
      title={icon === 'blank' ? 'File' : icon.toUpperCase()}
      className={`fiv-sqo fiv-icon-${icon} shrink-0 text-[1.25rem] leading-none`}
    />
  )
}

/** Listing label: restricted + shares = Shared, not a scary "restricted". */
function sharingLabel(item: {
  visibility?: string
  visibleToRoles?: string[]
  visibleToUserIds?: string[]
}): { text: string; title: string } | null {
  if (item.visibility === 'everyone') {
    return { text: 'Everyone', title: 'Visible to everyone with Drive access' }
  }
  const roles = item.visibleToRoles ?? []
  const users = item.visibleToUserIds ?? []
  if (roles.length > 0 || users.length > 0) {
    const parts: string[] = []
    if (roles.length) parts.push(`${roles.length} role${roles.length === 1 ? '' : 's'}`)
    if (users.length) parts.push(`${users.length} person${users.length === 1 ? '' : 's'}`)
    return {
      text: 'Shared',
      title: `Shared with ${parts.join(' and ')} (plus Owner/HR)`,
    }
  }
  if (item.visibility === undefined) return null
  return { text: 'Private', title: 'Owner/HR only — not shared yet' }
}

const DRIVE_ACCEPT =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip,.png,.jpg,.jpeg,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/csv,text/plain,application/zip,image/png,image/jpeg'

type UploadItem = {
  id: string
  name: string
  sizeBytes: number
  progress: number
  status: 'queued' | 'uploading' | 'done' | 'error'
  error?: string
}

export function DrivePage() {
  const { user } = useUser()
  const [searchParams, setSearchParams] = useSearchParams()
  const [status, setStatus] = useState<DriveStatus | null>(null)
  const [statusLoading, setStatusLoading] = useState(true)
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null)
  const [folders, setFolders] = useState<DriveFolder[]>([])
  const [files, setFiles] = useState<DriveFile[]>([])
  const [canManage, setCanManage] = useState(false)
  const [breadcrumb, setBreadcrumb] = useState<DrivePathItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [banner, setBanner] = useState<string | null>(null)

  const [showNewFolder, setShowNewFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [creatingFolder, setCreatingFolder] = useState(false)

  const [showProjectDir, setShowProjectDir] = useState(false)
  const [jobs, setJobs] = useState<DriveJobOption[]>([])
  const [selectedJobId, setSelectedJobId] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)
  const [jobsLoading, setJobsLoading] = useState(false)

  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null)
  const [renamingFileId, setRenamingFileId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renaming, setRenaming] = useState(false)

  const [uploads, setUploads] = useState<UploadItem[]>([])
  const [dragActive, setDragActive] = useState(false)
  const [fileActionId, setFileActionId] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragDepthRef = useRef(0)
  const uploadBusy = uploads.some((u) => u.status === 'queued' || u.status === 'uploading')

  const [sharedDrives, setSharedDrives] = useState<SharedDriveOption[]>([])
  const [sharedDrivesLoading, setSharedDrivesLoading] = useState(false)
  const [selectedTargetId, setSelectedTargetId] = useState<string>('my-drive')
  const [savingTarget, setSavingTarget] = useState(false)

  const [shareTarget, setShareTarget] = useState<
    { kind: 'file'; item: DriveFile } | { kind: 'folder'; item: DriveFolder } | null
  >(null)
  const [shareVisibility, setShareVisibility] = useState<DocumentVisibility>('restricted')
  const [shareRoles, setShareRoles] = useState<UserRole[]>(['owner', 'hr'])
  const [shareUserIds, setShareUserIds] = useState<string[]>([])
  const [shareUsers, setShareUsers] = useState<{ id: string; name: string }[]>([])
  const [shareSaving, setShareSaving] = useState(false)

  const [moveTarget, setMoveTarget] = useState<
    { kind: 'folder'; item: DriveFolder } | { kind: 'file'; item: DriveFile } | null
  >(null)
  const [moveFolders, setMoveFolders] = useState<DriveFolderOption[]>([])
  const [moveFoldersLoading, setMoveFoldersLoading] = useState(false)
  const [moveDestId, setMoveDestId] = useState<string>('root')
  const [moveSaving, setMoveSaving] = useState(false)

  const roleCanManage = user?.role === 'owner' || user?.role === 'hr'
  const manage = canManage || roleCanManage

  const loadStatus = useCallback(async () => {
    setStatusLoading(true)
    try {
      const s = await fetchDriveStatus()
      setStatus(s)
    } catch (err) {
      setStatus({ connected: false, configured: false, needsTargetSelection: false })
      setError(errMessage(err, 'Failed to load Drive status'))
    } finally {
      setStatusLoading(false)
    }
  }, [])

  const alertDriveError = useCallback(async (err: unknown, fallback: string) => {
    const message = errMessage(err, fallback)
    alert(message)
    if (isDriveReconnectError(message)) {
      window.location.reload()
    }
  }, [])

  const loadSharedDriveOptions = useCallback(async () => {
    setSharedDrivesLoading(true)
    setError(null)
    try {
      const list = await fetchSharedDrives()
      setSharedDrives(list)
      if (list.length > 0) setSelectedTargetId(list[0].id)
      else setSelectedTargetId('my-drive')
    } catch (err) {
      setSharedDrives([])
      setSelectedTargetId('my-drive')
      setError(errMessage(err, 'Could not list Shared Drives'))
    } finally {
      setSharedDrivesLoading(false)
    }
  }, [])

  const loadContents = useCallback(async () => {
    if (!status?.connected || status.needsTargetSelection) return
    setLoading(true)
    setError(null)
    try {
      const [contents, path] = await Promise.all([
        fetchDriveContents(currentFolderId),
        currentFolderId ? fetchDriveFolderPath(currentFolderId) : Promise.resolve([]),
      ])
      setFolders(contents.folders || [])
      setFiles(contents.files || [])
      setCanManage(Boolean(contents.canManage))
      setBreadcrumb(path || [])
    } catch (err) {
      setError(errMessage(err, 'Failed to load Drive contents'))
      setFolders([])
      setFiles([])
      setBreadcrumb([])
    } finally {
      setLoading(false)
    }
  }, [currentFolderId, status?.connected, status?.needsTargetSelection])

  useEffect(() => {
    loadStatus()
  }, [loadStatus])

  useEffect(() => {
    const flag = searchParams.get('drive')
    if (!flag) return
    if (flag === 'connected') setBanner('Google account connected. Choose where Maxim should store files.')
    if (flag === 'error') setBanner('Google Drive connection failed. Check redirect URI and Drive API access.')
    setSearchParams({}, { replace: true })
    loadStatus()
  }, [searchParams, setSearchParams, loadStatus])

  useEffect(() => {
    if (status?.connected && status.needsTargetSelection) {
      loadSharedDriveOptions()
    }
  }, [status?.connected, status?.needsTargetSelection, loadSharedDriveOptions])

  useEffect(() => {
    loadContents()
  }, [loadContents])

  const handleSelectTarget = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingTarget(true)
    try {
      const isMyDrive = selectedTargetId === 'my-drive'
      const match = sharedDrives.find((d) => d.id === selectedTargetId)
      await selectDriveTarget({
        sharedDriveId: isMyDrive ? null : selectedTargetId,
        sharedDriveName: isMyDrive ? null : match?.name ?? null,
      })
      setBanner(
        isMyDrive
          ? 'Using My Drive. Maxim Platform folder is ready.'
          : `Using Shared Drive “${match?.name || selectedTargetId}”. Maxim Platform folder is ready.`,
      )
      await loadStatus()
    } catch (err) {
      alert(errMessage(err, 'Failed to set Drive target'))
    } finally {
      setSavingTarget(false)
    }
  }

  const handleConnect = async () => {
    try {
      const url = await fetchDriveAuthUrl()
      window.location.href = url
    } catch (err) {
      alert(errMessage(err, 'Could not start Google Drive connect'))
    }
  }

  const handleDisconnect = async () => {
    if (!window.confirm('Disconnect Google Drive? Uploads will stop working until someone reconnects.')) return
    try {
      await disconnectDrive()
      setBanner('Google Drive disconnected.')
      setFolders([])
      setFiles([])
      await loadStatus()
    } catch (err) {
      alert(errMessage(err, 'Disconnect failed'))
    }
  }

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault()
    const name = newFolderName.trim()
    if (!name) return
    setCreatingFolder(true)
    try {
      await createDriveFolder(name, currentFolderId)
      setNewFolderName('')
      setShowNewFolder(false)
      await loadContents()
    } catch (err) {
      alert(errMessage(err, 'Failed to create folder'))
    } finally {
      setCreatingFolder(false)
    }
  }

  const openProjectDirModal = async () => {
    setShowProjectDir(true)
    setJobsLoading(true)
    try {
      const list = await fetchDriveJobs()
      setJobs(list)
      const firstAvailable = list.find((j) => !j.hasDriveRoot)
      setSelectedJobId(firstAvailable?.id || list[0]?.id || '')
    } catch (err) {
      alert(errMessage(err, 'Failed to load projects'))
      setShowProjectDir(false)
    } finally {
      setJobsLoading(false)
    }
  }

  const handleCreateProjectDir = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedJobId) return
    const selected = jobs.find((j) => j.id === selectedJobId)
    setCreatingProject(true)
    try {
      // Always call API: creates new root, or resumes seeding if a prior run timed out mid-template.
      const root = await createProjectDirectory(selectedJobId, currentFolderId)
      setShowProjectDir(false)
      setBanner(
        selected?.hasDriveRoot
          ? `Opened “${root.name}” and finished any missing template folders.`
          : `Created project directory: ${root.name}`,
      )
      setCurrentFolderId(root.id)
    } catch (err: unknown) {
      alert(errMessage(err, 'Failed to create project directory'))
    } finally {
      setCreatingProject(false)
    }
  }

  const submitRenameFolder = async () => {
    if (!renamingFolderId) return
    const name = renameValue.trim()
    if (!name) return
    setRenaming(true)
    try {
      await renameDriveFolder(renamingFolderId, name)
      setRenamingFolderId(null)
      setRenameValue('')
      await loadContents()
    } catch (err) {
      await alertDriveError(err, 'Failed to rename folder')
    } finally {
      setRenaming(false)
    }
  }

  const submitRenameFile = async () => {
    if (!renamingFileId) return
    const name = renameValue.trim()
    if (!name) return
    setRenaming(true)
    try {
      await renameDriveFile(renamingFileId, name)
      setRenamingFileId(null)
      setRenameValue('')
      await loadContents()
    } catch (err) {
      await alertDriveError(err, 'Failed to rename file')
    } finally {
      setRenaming(false)
    }
  }

  const handleDeleteFolder = async (folder: DriveFolder) => {
    if (folder.fileCount > 0 || folder.subfolderCount > 0) {
      alert('This folder must be empty before it can be deleted.')
      return
    }
    if (!window.confirm(`Delete folder "${folder.name}"?`)) return
    try {
      await deleteDriveFolder(folder.id)
      await loadContents()
    } catch (err) {
      alert(errMessage(err, 'Failed to delete folder'))
    }
  }

  const updateUpload = useCallback((id: string, patch: Partial<UploadItem>) => {
    setUploads((prev) => prev.map((u) => (u.id === id ? { ...u, ...patch } : u)))
  }, [])

  const uploadFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList).filter((f) => f && f.size >= 0)
      if (!incoming.length) return

      const batch: UploadItem[] = incoming.map((file, index) => ({
        id: `${Date.now()}-${index}-${file.name}`,
        name: file.name,
        sizeBytes: file.size,
        progress: 0,
        status: 'queued' as const,
      }))
      setUploads((prev) => [...batch, ...prev].slice(0, 40))

      for (let i = 0; i < incoming.length; i++) {
        const file = incoming[i]
        const item = batch[i]
        updateUpload(item.id, { status: 'uploading', progress: 0 })
        try {
          await uploadDriveFile(file, {
            folderId: currentFolderId,
            name: file.name,
            onUploadProgress: (percent) => updateUpload(item.id, { progress: percent }),
          })
          updateUpload(item.id, { status: 'done', progress: 100 })
        } catch (err) {
          const message = errMessage(err, 'Upload failed')
          updateUpload(item.id, {
            status: 'error',
            error: message,
          })
          if (isDriveReconnectError(message)) {
            alert(message)
            window.location.reload()
            break
          }
        }
      }
      await loadContents()
    },
    [currentFolderId, loadContents, updateUpload],
  )

  const handleUploadInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files
    if (!list?.length) return
    await uploadFiles(list)
    e.target.value = ''
  }

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!manage || !e.dataTransfer.types.includes('Files')) return
    dragDepthRef.current += 1
    setDragActive(true)
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!manage) return
    if (e.dataTransfer.types.includes('Files')) e.dataTransfer.dropEffect = 'copy'
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setDragActive(false)
  }

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current = 0
    setDragActive(false)
    if (!manage || uploadBusy) return
    const list = e.dataTransfer.files
    if (!list?.length) return
    await uploadFiles(list)
  }

  const clearFinishedUploads = () => {
    setUploads((prev) => prev.filter((u) => u.status === 'queued' || u.status === 'uploading'))
  }

  // Auto-dismiss the uploads panel once everything has finished (done/error).
  useEffect(() => {
    if (uploads.length === 0) return
    const busy = uploads.some((u) => u.status === 'queued' || u.status === 'uploading')
    if (busy) return

    const timer = window.setTimeout(() => {
      setUploads((prev) => prev.filter((u) => u.status === 'queued' || u.status === 'uploading'))
    }, 30_000)

    return () => window.clearTimeout(timer)
  }, [uploads])

  const handleView = async (file: DriveFile) => {
    setFileActionId(file.id)
    try {
      const blob = await fetchDriveFileBlob(file.id)
      quickViewBlob(blob)
    } catch (err) {
      await alertDriveError(err, 'Failed to open file')
    } finally {
      setFileActionId(null)
    }
  }

  const handleDownload = async (file: DriveFile) => {
    setFileActionId(file.id)
    try {
      const blob = await fetchDriveFileBlob(file.id, { download: true })
      downloadBlob(blob, file.name)
    } catch (err) {
      await alertDriveError(err, 'Failed to download file')
    } finally {
      setFileActionId(null)
    }
  }

  const handleDeleteFile = async (file: DriveFile) => {
    if (!window.confirm(`Delete "${file.name}"? This cannot be undone.`)) return
    setFileActionId(file.id)
    try {
      await deleteDriveFile(file.id)
      await loadContents()
    } catch (err) {
      alert(errMessage(err, 'Failed to delete file'))
    } finally {
      setFileActionId(null)
    }
  }

  const openShareDialog = async (
    target: { kind: 'file'; item: DriveFile } | { kind: 'folder'; item: DriveFolder },
  ) => {
    setShareTarget(target)
    setShareVisibility((target.item.visibility as DocumentVisibility) || 'restricted')
    setShareRoles(
      (target.item.visibleToRoles as UserRole[])?.length
        ? (target.item.visibleToRoles as UserRole[])
        : ['owner', 'hr'],
    )
    setShareUserIds(target.item.visibleToUserIds || [])
    try {
      const list = await fetchUsersAdmin()
      setShareUsers(
        Array.isArray(list)
          ? list.map((u) => ({
              id: u.id,
              name: u.name || [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email,
            }))
          : [],
      )
    } catch {
      setShareUsers([])
    }
  }

  const toggleShareRole = (role: UserRole) => {
    setShareRoles((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]))
  }

  const toggleShareUser = (userId: string) => {
    setShareUserIds((prev) => (prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]))
  }

  const submitShare = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!shareTarget) return
    if (shareVisibility === 'restricted' && shareRoles.length === 0 && shareUserIds.length === 0) {
      // Managers-only is valid (Owner/HR always see items)
    }
    setShareSaving(true)
    const payload = {
      visibility: shareVisibility,
      visibleToRoles: shareVisibility === 'restricted' ? shareRoles : [],
      visibleToUserIds: shareVisibility === 'restricted' ? shareUserIds : [],
    }
    try {
      if (shareTarget.kind === 'folder') {
        await shareDriveFolder(shareTarget.item.id, payload)
      } else {
        await shareDriveFile(shareTarget.item.id, payload)
      }
      setShareTarget(null)
      setBanner(
        shareTarget.kind === 'folder'
          ? `Sharing updated for folder “${shareTarget.item.name}” (includes contents inside).`
          : `Sharing updated for “${shareTarget.item.name}”.`,
      )
      await loadContents()
    } catch (err) {
      alert(errMessage(err, 'Failed to update sharing'))
    } finally {
      setShareSaving(false)
    }
  }

  const openMoveDialog = async (
    target: { kind: 'folder'; item: DriveFolder } | { kind: 'file'; item: DriveFile },
  ) => {
    setMoveTarget(target)
    const currentParent = target.kind === 'folder' ? target.item.parentId : target.item.folderId
    setMoveDestId(currentParent ?? 'root')
    setMoveFoldersLoading(true)
    try {
      const list = await fetchAllDriveFolders()
      setMoveFolders(list)
    } catch (err) {
      alert(errMessage(err, 'Failed to load folders'))
      setMoveTarget(null)
    } finally {
      setMoveFoldersLoading(false)
    }
  }

  const submitMove = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!moveTarget) return
    const destId = moveDestId === 'root' ? null : moveDestId
    setMoveSaving(true)
    try {
      if (moveTarget.kind === 'folder') {
        await moveDriveFolder(moveTarget.item.id, destId)
      } else {
        await moveDriveFile(moveTarget.item.id, destId)
      }
      const destName = destId ? moveFolders.find((f) => f.id === destId)?.name || 'folder' : 'Drive root'
      setBanner(`Moved “${moveTarget.item.name}” to ${destName}.`)
      setMoveTarget(null)
      await loadContents()
    } catch (err) {
      await alertDriveError(err, 'Failed to move item')
    } finally {
      setMoveSaving(false)
    }
  }

  const isEmpty = !loading && folders.length === 0 && files.length === 0

  return (
    <div className="w-full space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-white">Drive</h1>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            {manage
              ? 'Company documents stored in Google Drive, shared and opened through Maxim. Upload here; use Share on files or folders to grant Maxim users or roles access. Folder share includes everything inside.'
              : 'Files shared with you through Maxim. Open and download here — Google Drive stays behind the scenes.'}
          </p>
        </div>
      </div>

      {banner && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          {banner}
          <button type="button" className="ml-2 underline" onClick={() => setBanner(null)}>
            Dismiss
          </button>
        </div>
      )}

      {statusLoading ? (
        <p className="text-sm text-neutral-500">Checking Drive connection…</p>
      ) : !status?.configured ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
          <p className="font-medium">Google Drive is not configured on the server.</p>
          <p className="mt-2">
            Set <code className="text-xs">GOOGLE_CLIENT_ID</code>, <code className="text-xs">GOOGLE_CLIENT_SECRET</code>
            , and <code className="text-xs">GOOGLE_DRIVE_REDIRECT_URI</code>, enable the Drive API in Google Cloud, and
            add the redirect URI to your OAuth client. Then restart the backend.
          </p>
        </div>
      ) : !status.connected ? (
        <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-6 text-sm dark:border-neutral-700 dark:bg-neutral-900">
          {manage ? (
            <>
              <p className="text-neutral-700 dark:text-neutral-300">
                Connect a Google Workspace account (recommended) or personal Gmail. After connecting you will choose a{' '}
                <strong>Shared Drive</strong> or <strong>My Drive</strong>. Maxim creates a{' '}
                <strong>Maxim Platform</strong> folder there and only lists files uploaded from this app.
              </p>
              <Button type="button" className="mt-4" onClick={handleConnect}>
                Connect Google Drive
              </Button>
            </>
          ) : (
            <p className="text-neutral-700 dark:text-neutral-300">
              Google Drive is not connected yet. Ask an Owner or HR to connect it. Once files are shared with you, they
              will appear here.
            </p>
          )}
        </div>
      ) : status.needsTargetSelection ? (
        manage ? (
        <form
          onSubmit={handleSelectTarget}
          className="rounded-lg border border-neutral-200 bg-neutral-50 p-6 dark:border-neutral-700 dark:bg-neutral-900"
        >
          <h2 className="text-base font-semibold text-neutral-900 dark:text-white">Choose storage location</h2>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            Pick a Shared Drive from your Workspace account, or use My Drive. No Drive ID is needed in{' '}
            <code className="text-xs">.env</code>.
          </p>
          {error && (
            <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              {error}
              <button
                type="button"
                className="ml-2 underline"
                onClick={() => {
                  setError(null)
                  loadSharedDriveOptions()
                }}
              >
                Retry
              </button>
            </div>
          )}
          {sharedDrivesLoading ? (
            <p className="mt-4 text-sm text-neutral-500">Loading Shared Drives…</p>
          ) : (
            <label className="mt-4 block text-sm">
              <span className="text-neutral-600 dark:text-neutral-400">Location</span>
              <select
                className="mt-1 block w-full max-w-md rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-neutral-600 dark:bg-neutral-950"
                value={selectedTargetId}
                onChange={(e) => setSelectedTargetId(e.target.value)}
              >
                <option value="my-drive">My Drive</option>
                {sharedDrives.map((d) => (
                  <option key={d.id} value={d.id}>
                    Shared Drive: {d.name}
                  </option>
                ))}
              </select>
              {!error && sharedDrives.length === 0 && (
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                  No Shared Drives returned yet. If Drive API was just enabled, click Retry. Otherwise use My Drive, or
                  reconnect with a Workspace user that is a member of the Shared Drive.
                </p>
              )}
            </label>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={savingTarget || sharedDrivesLoading || !!error}>
              {savingTarget ? 'Setting up…' : 'Continue'}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={handleDisconnect}>
              Disconnect
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={sharedDrivesLoading}
              onClick={() => loadSharedDriveOptions()}
            >
              Refresh list
            </Button>
          </div>
        </form>
        ) : (
          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-6 text-sm dark:border-neutral-700 dark:bg-neutral-900">
            <p className="text-neutral-700 dark:text-neutral-300">
              Drive is connected but storage location is not set yet. Ask an Owner or HR to finish setup.
            </p>
          </div>
        )
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <nav className="flex flex-wrap items-center gap-1 text-sm text-neutral-600 dark:text-neutral-400">
              <button
                type="button"
                onClick={() => setCurrentFolderId(null)}
                className={`hover:underline ${currentFolderId === null ? 'font-semibold text-neutral-900 dark:text-white' : ''}`}
              >
                Drive
              </button>
              {breadcrumb.map((crumb) => (
                <span key={crumb.id} className="flex items-center gap-1">
                  <span className="text-neutral-400">/</span>
                  <button
                    type="button"
                    onClick={() => setCurrentFolderId(crumb.id)}
                    className={`hover:underline ${
                      crumb.id === currentFolderId ? 'font-semibold text-neutral-900 dark:text-white' : ''
                    }`}
                  >
                    {crumb.name}
                  </button>
                </span>
              ))}
            </nav>
            {currentFolderId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const parent = breadcrumb.length > 1 ? breadcrumb[breadcrumb.length - 2]?.id ?? null : null
                  setCurrentFolderId(parent)
                }}
              >
                ← Back
              </Button>
            )}
          </div>

          {manage && (
          <div className="mb-4 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setShowNewFolder((v) => !v)}>
              New folder
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={openProjectDirModal}>
              Create project directory structure
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={uploadBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploadBusy ? 'Uploading…' : 'Upload files'}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              multiple
              accept={DRIVE_ACCEPT}
              onChange={handleUploadInput}
            />
          </div>
          )}

          {uploads.length > 0 && (
            <div className="mb-4 rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-neutral-200 dark:border-neutral-700">
                <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">Uploads</p>
                <button
                  type="button"
                  className="text-xs text-neutral-500 hover:underline disabled:opacity-40"
                  disabled={uploadBusy}
                  onClick={clearFinishedUploads}
                >
                  Clear finished
                </button>
              </div>
              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-56 overflow-y-auto">
                {uploads.map((u) => (
                  <li key={u.id} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-neutral-900 dark:text-white truncate">{u.name}</p>
                        <p className="text-xs text-neutral-500">
                          {formatBytes(u.sizeBytes)}
                          {u.status === 'queued' && ' · queued'}
                          {u.status === 'uploading' && ` · ${u.progress}%`}
                          {u.status === 'done' && ' · uploaded'}
                          {u.status === 'error' && ` · ${u.error || 'failed'}`}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 text-xs font-medium ${
                          u.status === 'done'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : u.status === 'error'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-neutral-500'
                        }`}
                      >
                        {u.status === 'done' ? 'Done' : u.status === 'error' ? 'Error' : u.status === 'uploading' ? `${u.progress}%` : 'Queued'}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-[width] duration-150 ${
                          u.status === 'error'
                            ? 'bg-red-500'
                            : u.status === 'done'
                              ? 'bg-emerald-500'
                              : 'bg-brand-500'
                        }`}
                        style={{
                          width: `${u.status === 'queued' ? 0 : u.status === 'error' ? Math.max(u.progress, 8) : u.progress}%`,
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {manage && showNewFolder && (
            <form onSubmit={handleCreateFolder} className="mb-4 flex flex-wrap items-end gap-2">
              <label className="block text-sm">
                <span className="text-neutral-600 dark:text-neutral-400">Folder name</span>
                <input
                  className="mt-1 block w-64 rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-neutral-600 dark:bg-neutral-900"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  autoFocus
                />
              </label>
              <Button type="submit" size="sm" disabled={creatingFolder || !newFolderName.trim()}>
                {creatingFolder ? 'Creating…' : 'Create'}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setShowNewFolder(false)}>
                Cancel
              </Button>
            </form>
          )}

          {manage && showProjectDir && (
            <form
              onSubmit={handleCreateProjectDir}
              className="mb-4 rounded-lg border border-neutral-200 p-4 dark:border-neutral-700"
            >
              <p className="mb-2 text-sm font-medium text-neutral-900 dark:text-white">
                Create project directory
              </p>
              <p className="mb-3 text-xs text-neutral-500">
                Seeds the Maxim Mechanical folder template. Each project can have only one Drive root.
              </p>
              {jobsLoading ? (
                <p className="text-sm text-neutral-500">Loading projects…</p>
              ) : (
                <label className="block text-sm">
                  <span className="text-neutral-600 dark:text-neutral-400">Project</span>
                  <select
                    className="mt-1 block w-full max-w-md rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-neutral-600 dark:bg-neutral-900"
                    value={selectedJobId}
                    onChange={(e) => setSelectedJobId(e.target.value)}
                  >
                    {jobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.title}
                        {j.siteName ? ` — ${j.siteName}` : ''}
                        {j.hasDriveRoot ? ' (already linked)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="mt-3 flex gap-2">
                <Button type="submit" size="sm" disabled={creatingProject || !selectedJobId || jobsLoading}>
                  {creatingProject
                    ? 'Creating folders (can take a minute)…'
                    : jobs.find((j) => j.id === selectedJobId)?.hasDriveRoot
                      ? 'Open / finish seeding'
                      : 'Create directory'}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setShowProjectDir(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {error && <p className="mb-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

          <div
            className={`relative rounded-2xl transition-shadow ${
              dragActive ? 'ring-2 ring-brand-500 ring-offset-2 dark:ring-offset-neutral-950' : ''
            }`}
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {dragActive && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-brand-500/10 backdrop-blur-[1px]">
                <div className="rounded-xl border-2 border-dashed border-brand-500 bg-white/90 dark:bg-neutral-950/90 px-6 py-4 text-center shadow-lg">
                  <p className="text-sm font-semibold text-brand-700 dark:text-brand-300">Drop files to upload</p>
                  <p className="mt-1 text-xs text-neutral-500">Release to add them to this folder</p>
                </div>
              </div>
            )}

          {loading ? (
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 p-10 text-center text-sm text-neutral-500">
              Loading…
            </div>
          ) : isEmpty ? (
            <div className="rounded-2xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900/40 p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
              <p>{manage ? 'This folder is empty.' : 'No shared files here.'}</p>
              {manage ? (
                <p className="mt-1">Drop files here, or use Upload files.</p>
              ) : (
                <p className="mt-1">Files shared with you by Owner or HR will show up in this catalog.</p>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 shadow-sm">
              <table className="w-full min-w-[880px] text-sm">
                <thead className="bg-neutral-50 dark:bg-neutral-900/80 border-b border-neutral-200 dark:border-neutral-700">
                  <tr className="text-left text-neutral-600 dark:text-neutral-400">
                    <th className="px-4 py-3 font-medium">Name</th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">Date created</th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">Created by</th>
                    <th className="px-3 py-3 font-medium">Type</th>
                    <th className="px-3 py-3 font-medium text-right whitespace-nowrap">Size</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {folders.map((folder) => {
                    const itemCount = folder.subfolderCount + folder.fileCount
                    return (
                      <tr
                        key={folder.id}
                        className="hover:bg-neutral-50/80 dark:hover:bg-neutral-900/50 transition-colors"
                      >
                        <td className="px-4 py-3">
                          {renamingFolderId === folder.id ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-neutral-600 dark:bg-neutral-900 min-w-[200px]"
                                value={renameValue}
                                onChange={(e) => setRenameValue(e.target.value)}
                                autoFocus
                              />
                              <Button type="button" size="sm" disabled={renaming} onClick={submitRenameFolder}>
                                Save
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setRenamingFolderId(null)
                                  setRenameValue('')
                                }}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="inline-flex items-center gap-2 font-medium text-neutral-900 hover:underline dark:text-white text-left"
                              onClick={() => setCurrentFolderId(folder.id)}
                            >
                              <FolderIcon />
                              <span>
                                {folder.name}
                                {folder.isProjectRoot ? (
                                  <span className="ml-2 rounded-full bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 text-[11px] font-normal text-neutral-500">
                                    project
                                  </span>
                                ) : null}
                              </span>
                            </button>
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-neutral-600 dark:text-neutral-400">
                          {formatCreatedAt(folder.createdAt)}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-neutral-600 dark:text-neutral-400">
                          {folder.createdBy || '—'}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-neutral-600 dark:text-neutral-400">
                          Folder
                          {itemCount > 0 ? (
                            <span className="text-neutral-400 dark:text-neutral-500">
                              {' '}
                              · {itemCount} item{itemCount === 1 ? '' : 's'}
                            </span>
                          ) : null}
                          {(() => {
                            const share = sharingLabel(folder)
                            if (!share) return null
                            return (
                              <span className="text-neutral-400" title={share.title}>
                                {' '}
                                · {share.text}
                              </span>
                            )
                          })()}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap text-neutral-600 dark:text-neutral-400">
                          {folder.sizeBytes > 0 ? formatBytes(folder.sizeBytes) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {manage ? (
                            <>
                              <button
                                type="button"
                                className="mr-3 text-xs font-medium text-neutral-600 hover:underline dark:text-neutral-400"
                                onClick={() => openMoveDialog({ kind: 'folder', item: folder })}
                              >
                                Move
                              </button>
                              <button
                                type="button"
                                className="mr-3 text-xs font-medium text-neutral-600 hover:underline dark:text-neutral-400"
                                onClick={() => {
                                  setRenamingFileId(null)
                                  setRenamingFolderId(folder.id)
                                  setRenameValue(folder.name)
                                }}
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                className="mr-3 text-xs font-medium text-neutral-600 hover:underline dark:text-neutral-400"
                                onClick={() => openShareDialog({ kind: 'folder', item: folder })}
                              >
                                Share
                              </button>
                              <button
                                type="button"
                                className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                                onClick={() => handleDeleteFolder(folder)}
                              >
                                Delete
                              </button>
                            </>
                          ) : (
                            <span className="text-xs text-neutral-400">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  {files.map((file) => (
                    <tr
                      key={file.id}
                      className="hover:bg-neutral-50/80 dark:hover:bg-neutral-900/50 transition-colors"
                    >
                      <td className="px-4 py-3">
                        {renamingFileId === file.id ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <FileTypeIcon name={renameValue || file.name} />
                            <input
                              className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-neutral-600 dark:bg-neutral-900 min-w-[200px]"
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              autoFocus
                            />
                            <Button type="button" size="sm" disabled={renaming} onClick={submitRenameFile}>
                              Save
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setRenamingFileId(null)
                                setRenameValue('')
                              }}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-2 font-medium text-neutral-900 dark:text-white">
                            <FileTypeIcon name={file.name} />
                            {file.name}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-neutral-600 dark:text-neutral-400">
                        {formatCreatedAt(file.createdAt)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-neutral-600 dark:text-neutral-400">
                        {file.uploadedBy || '—'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-neutral-600 dark:text-neutral-400">
                        {fileTypeLabel(file.mimeType, file.name)}
                        {(() => {
                          const share = sharingLabel(file)
                          if (!share) return null
                          return (
                            <span className="text-neutral-400" title={share.title}>
                              {' '}
                              · {share.text}
                            </span>
                          )
                        })()}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap text-neutral-600 dark:text-neutral-400">
                        {formatBytes(file.sizeBytes)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          className="mr-3 text-xs font-medium text-neutral-600 hover:underline dark:text-neutral-400"
                          disabled={fileActionId === file.id || renamingFileId === file.id}
                          onClick={() => handleView(file)}
                        >
                          View
                        </button>
                        <button
                          type="button"
                          className="mr-3 text-xs font-medium text-neutral-600 hover:underline dark:text-neutral-400"
                          disabled={fileActionId === file.id || renamingFileId === file.id}
                          onClick={() => handleDownload(file)}
                        >
                          Download
                        </button>
                        {manage && (
                          <>
                            <button
                              type="button"
                              className="mr-3 text-xs font-medium text-neutral-600 hover:underline dark:text-neutral-400"
                              disabled={fileActionId === file.id || renamingFileId === file.id}
                              onClick={() => {
                                setRenamingFolderId(null)
                                setRenamingFileId(file.id)
                                setRenameValue(file.name)
                              }}
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              className="mr-3 text-xs font-medium text-neutral-600 hover:underline dark:text-neutral-400"
                              disabled={fileActionId === file.id || renamingFileId === file.id}
                              onClick={() => openMoveDialog({ kind: 'file', item: file })}
                            >
                              Move
                            </button>
                            <button
                              type="button"
                              className="mr-3 text-xs font-medium text-neutral-600 hover:underline dark:text-neutral-400"
                              disabled={fileActionId === file.id || renamingFileId === file.id}
                              onClick={() => openShareDialog({ kind: 'file', item: file })}
                            >
                              Share
                            </button>
                            <button
                              type="button"
                              className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                              disabled={fileActionId === file.id}
                              onClick={() => handleDeleteFile(file)}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          </div>

          {shareTarget && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
              onClick={() => !shareSaving && setShareTarget(null)}
              role="presentation"
            >
              <form
                onSubmit={submitShare}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg rounded-2xl border border-neutral-200 bg-white p-5 shadow-xl dark:border-neutral-700 dark:bg-neutral-950"
              >
                <h2 className="text-base font-semibold text-neutral-900 dark:text-white">
                  Share {shareTarget.kind === 'folder' ? 'folder' : 'file'}
                </h2>
                <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400 truncate">
                  {shareTarget.item.name}
                </p>
                <p className="mt-2 text-xs text-neutral-500">
                  Sharing is controlled in Maxim (same pattern as Library). Google Drive stays private storage —
                  people open files through this app after ACL checks.
                  {shareTarget.kind === 'folder'
                    ? ' Folder access includes all files and subfolders inside, including items added later.'
                    : ''}
                </p>
                <div className="mt-4">
                  <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                    Who can view
                  </label>
                  <select
                    value={shareVisibility}
                    onChange={(e) => setShareVisibility(e.target.value as DocumentVisibility)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-white"
                  >
                    <option value="everyone">Everyone with Drive access</option>
                    <option value="restricted">Restricted (Owner/HR + selected roles/people)</option>
                  </select>
                </div>
                {shareVisibility === 'restricted' && (
                  <>
                    <div className="mt-4">
                      <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                        Roles that can view
                      </p>
                      <div className="flex flex-wrap gap-3">
                        {SHARE_ROLE_OPTIONS.map((r) => (
                          <label key={r.value} className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={shareRoles.includes(r.value)}
                              onChange={() => toggleShareRole(r.value)}
                              className="rounded border-neutral-300 text-brand-600"
                            />
                            <span className="text-sm">{r.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                    <div className="mt-4">
                      <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                        Specific people who can view
                      </p>
                      <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto">
                        {shareUsers.length === 0 ? (
                          <p className="text-xs text-neutral-500">No users loaded.</p>
                        ) : (
                          shareUsers.map((u) => (
                            <label key={u.id} className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={shareUserIds.includes(u.id)}
                                onChange={() => toggleShareUser(u.id)}
                                className="rounded border-neutral-300 text-brand-600"
                              />
                              <span className="text-sm">{u.name}</span>
                            </label>
                          ))
                        )}
                      </div>
                    </div>
                  </>
                )}
                <div className="mt-5 flex flex-wrap gap-2">
                  <Button type="submit" size="sm" disabled={shareSaving}>
                    {shareSaving ? 'Saving…' : 'Save'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={shareSaving}
                    onClick={() => setShareTarget(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </div>
          )}

          {moveTarget && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
              onClick={() => !moveSaving && setMoveTarget(null)}
              role="presentation"
            >
              <form
                onSubmit={submitMove}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg rounded-2xl border border-neutral-200 bg-white p-5 shadow-xl dark:border-neutral-700 dark:bg-neutral-950"
              >
                <h2 className="text-base font-semibold text-neutral-900 dark:text-white">
                  Move {moveTarget.kind === 'folder' ? 'folder' : 'file'}
                </h2>
                <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400 truncate">
                  {moveTarget.item.name}
                </p>
                {moveFoldersLoading ? (
                  <p className="mt-4 text-sm text-neutral-500">Loading folders…</p>
                ) : (
                  <div className="mt-4">
                    <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                      Destination folder
                    </label>
                    <select
                      value={moveDestId}
                      onChange={(e) => setMoveDestId(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-white"
                    >
                      {(() => {
                        const currentParent =
                          moveTarget.kind === 'folder' ? moveTarget.item.parentId : moveTarget.item.folderId
                        const blocked = new Set<string>()
                        if (moveTarget.kind === 'folder') {
                          const childrenByParent = new Map<string, string[]>()
                          for (const f of moveFolders) {
                            if (f.parentId) {
                              const arr = childrenByParent.get(f.parentId) ?? []
                              arr.push(f.id)
                              childrenByParent.set(f.parentId, arr)
                            }
                          }
                          const stack = [moveTarget.item.id]
                          while (stack.length) {
                            const id = stack.pop()!
                            if (blocked.has(id)) continue
                            blocked.add(id)
                            for (const childId of childrenByParent.get(id) ?? []) stack.push(childId)
                          }
                        }

                        const byParent = new Map<string | null, DriveFolderOption[]>()
                        for (const f of moveFolders) {
                          const key = f.parentId ?? null
                          const arr = byParent.get(key) ?? []
                          arr.push(f)
                          byParent.set(key, arr)
                        }
                        const ordered: { id: string; label: string; disabled: boolean }[] = [
                          {
                            id: 'root',
                            label: currentParent === null ? 'Drive (current location)' : 'Drive (root)',
                            disabled: false,
                          },
                        ]
                        const walk = (parentId: string | null, depth: number) => {
                          const kids = (byParent.get(parentId) ?? []).sort((a, b) => a.name.localeCompare(b.name))
                          for (const k of kids) {
                            if (blocked.has(k.id)) continue
                            const isCurrent = k.id === currentParent
                            const prefix = depth > 0 ? `${'\u00A0\u00A0'.repeat(depth)}• ` : ''
                            ordered.push({
                              id: k.id,
                              label: `${prefix}${k.name}${isCurrent ? ' (current location)' : ''}`,
                              disabled: false,
                            })
                            walk(k.id, depth + 1)
                          }
                        }
                        walk(null, 1)
                        return ordered.map((opt) => (
                          <option key={opt.id} value={opt.id} disabled={opt.disabled}>
                            {opt.label}
                          </option>
                        ))
                      })()}
                    </select>
                  </div>
                )}
                <div className="mt-5 flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={
                      moveSaving ||
                      moveFoldersLoading ||
                      moveDestId ===
                        ((moveTarget.kind === 'folder' ? moveTarget.item.parentId : moveTarget.item.folderId) ?? 'root')
                    }
                  >
                    {moveSaving ? 'Moving…' : 'Move here'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={moveSaving}
                    onClick={() => setMoveTarget(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </div>
          )}
        </>
      )}
    </div>
  )
}
