import { api } from '@/api'
import type { NotificationItem } from '@/types'

export type NotificationListParams = {
  unreadOnly?: string
  limit?: number
  offset?: number
  createdAfter?: string
}

export type NotificationListResponse = {
  items: NotificationItem[]
  hasMore: boolean
  offset: number
  limit: number
}

export async function fetchNotifications(params?: NotificationListParams): Promise<NotificationListResponse> {
  const { data } = await api.get('/notifications', { params: params ?? {} })
  if (Array.isArray(data)) {
    return {
      items: data,
      hasMore: false,
      offset: params?.offset ?? 0,
      limit: params?.limit ?? data.length,
    }
  }
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    hasMore: Boolean(data?.hasMore),
    offset: typeof data?.offset === 'number' ? data.offset : params?.offset ?? 0,
    limit: typeof data?.limit === 'number' ? data.limit : params?.limit ?? 50,
  }
}

export async function markNotificationRead(id: string) {
  const { data } = await api.post(`/notifications/${id}/read`)
  return data
}

export async function markAllNotificationsRead() {
  await api.post('/notifications/read-all')
}

export async function postTestFormsDigest() {
  const { data } = await api.post<{
    enqueued: boolean
    itemCount: number
    digestDateLabel: string
  }>('/notifications/test-forms-digest', {})
  return data
}
