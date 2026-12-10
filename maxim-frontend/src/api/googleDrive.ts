import { api } from '@/api'

export type DriveStatus = {
  connected: boolean
  configured: boolean
  needsTargetSelection: boolean
  isConnector?: boolean
  connectedBy?: { id: string; email: string; name: string; maximEmail?: string }
  target?: {
    sharedDriveId: string | null
    sharedDriveName: string | null
    rootFolderId: string | null
    label: string
  }
}

export type SharedDriveOption = {
  id: string
  name: string
}

export type DriveFolder = {
  id: string
  name: string
  parentId: string | null
  jobId: string | null
  isProjectRoot: boolean
  jobTitle: string | null
  subfolderCount: number
  fileCount: number
  sizeBytes: number
  visibility?: string
  visibleToUserIds?: string[]
  visibleToRoles?: string[]
  createdAt: string
  createdBy: string
  createdById: string
}

export type DriveFile = {
  id: string
  name: string
  folderId: string | null
  mimeType: string | null
  sizeBytes: number | null
  visibility: string
  visibleToUserIds?: string[]
  visibleToRoles?: string[]
  uploadedBy: string
  uploadedById: string
  createdAt: string
}

export type DriveContents = {
  canManage: boolean
  folders: DriveFolder[]
  files: DriveFile[]
}

export type DriveJobOption = {
  id: string
  title: string
  status: string
  siteName: string
  hasDriveRoot: boolean
  driveRootFolderId: string | null
}

export type DrivePathItem = { id: string; name: string }

export type DriveFolderOption = {
  id: string
  name: string
  parentId: string | null
  isProjectRoot: boolean
}

export async function fetchDriveStatus(): Promise<DriveStatus> {
  const { data } = await api.get<DriveStatus>('/google-drive/status')
  return data
}

export async function fetchDriveAuthUrl(): Promise<string> {
  const { data } = await api.get<{ url: string }>('/google-drive/auth-url')
  return data.url
}

export async function disconnectDrive(): Promise<void> {
  await api.post('/google-drive/disconnect')
}

export async function fetchSharedDrives(): Promise<SharedDriveOption[]> {
  const { data } = await api.get<SharedDriveOption[]>('/google-drive/shared-drives')
  return data
}

export async function selectDriveTarget(opts: {
  sharedDriveId: string | null
  sharedDriveName?: string | null
}): Promise<{ rootFolderId: string; sharedDriveId: string | null; sharedDriveName: string | null }> {
  const { data } = await api.post('/google-drive/select-target', opts, { timeout: 120_000 })
  return data
}

export async function fetchDriveContents(folderId: string | null): Promise<DriveContents> {
  const { data } = await api.get<DriveContents>('/google-drive/contents', {
    params: { folderId: folderId ?? 'root' },
  })
  return data
}

export async function fetchDriveFolderPath(folderId: string): Promise<DrivePathItem[]> {
  const { data } = await api.get<DrivePathItem[]>(`/google-drive/folders/${folderId}/path`)
  return data
}

export async function createDriveFolder(name: string, parentId: string | null): Promise<DriveFolder> {
  const { data } = await api.post('/google-drive/folders', { name, parentId })
  return data
}

export async function renameDriveFolder(folderId: string, name: string): Promise<DriveFolder> {
  const { data } = await api.patch(`/google-drive/folders/${folderId}`, { name })
  return data
}

export async function renameDriveFile(fileId: string, name: string): Promise<DriveFile> {
  const { data } = await api.patch(`/google-drive/files/${fileId}`, { name })
  return data
}

export async function deleteDriveFolder(folderId: string): Promise<void> {
  await api.delete(`/google-drive/folders/${folderId}`)
}

export async function fetchDriveJobs(): Promise<DriveJobOption[]> {
  const { data } = await api.get<DriveJobOption[]>('/google-drive/jobs')
  return data
}

export async function createProjectDirectory(
  jobId: string,
  parentId: string | null = null,
): Promise<DriveFolder> {
  // Template seeds ~50 Google folders; allow well beyond the default 25s axios timeout.
  const { data } = await api.post(
    '/google-drive/project-directory',
    { jobId, parentId },
    { timeout: 180_000 },
  )
  return data
}

export async function uploadDriveFile(
  file: File,
  opts: {
    name?: string
    folderId: string | null
    onUploadProgress?: (percent: number) => void
  },
): Promise<DriveFile> {
  const form = new FormData()
  form.append('file', file)
  if (opts.name) form.append('name', opts.name)
  form.append('folderId', opts.folderId ?? 'root')
  const { data } = await api.post('/google-drive/files', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 180_000,
    onUploadProgress: (event) => {
      if (!opts.onUploadProgress) return
      const total = event.total || file.size || 0
      if (!total) {
        opts.onUploadProgress(0)
        return
      }
      const percent = Math.min(100, Math.round((event.loaded / total) * 100))
      opts.onUploadProgress(percent)
    },
  })
  return data
}

export async function fetchDriveFileBlob(
  fileId: string,
  opts?: { download?: boolean },
): Promise<Blob> {
  const { data } = await api.get(`/google-drive/files/${fileId}/download`, {
    params: opts?.download ? { download: '1' } : undefined,
    responseType: 'blob',
  })
  return data as Blob
}

export async function deleteDriveFile(fileId: string): Promise<void> {
  await api.delete(`/google-drive/files/${fileId}`)
}

export async function shareDriveFile(
  fileId: string,
  payload: { visibility?: string; visibleToUserIds?: string[]; visibleToRoles?: string[] },
): Promise<DriveFile> {
  const { data } = await api.patch(`/google-drive/files/${fileId}/share`, payload)
  return data
}

export async function shareDriveFolder(
  folderId: string,
  payload: { visibility?: string; visibleToUserIds?: string[]; visibleToRoles?: string[] },
): Promise<DriveFolder> {
  const { data } = await api.patch(`/google-drive/folders/${folderId}/share`, payload)
  return data
}

export async function fetchAllDriveFolders(): Promise<DriveFolderOption[]> {
  const { data } = await api.get<DriveFolderOption[]>('/google-drive/folders/all')
  return data
}

export async function moveDriveFolder(folderId: string, parentId: string | null): Promise<DriveFolder> {
  const { data } = await api.post(`/google-drive/folders/${folderId}/move`, { parentId })
  return data
}

export async function moveDriveFile(fileId: string, folderId: string | null): Promise<DriveFile> {
  const { data } = await api.post(`/google-drive/files/${fileId}/move`, { folderId })
  return data
}
