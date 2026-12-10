import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/api/notifications'
import type { NotificationItem } from '@/types'

type DatePreset = 'all' | 'today' | 'last7' | 'last30'

const PAGE_SIZE = 100

const PRESET_OPTIONS: Array<{ value: DatePreset; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'today', label: 'Today' },
  { value: 'last7', label: 'Last 7 days' },
  { value: 'last30', label: 'Last 30 days' },
]

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function createdAfterForPreset(preset: DatePreset): string | undefined {
  if (preset === 'all') return undefined
  const now = new Date()
  if (preset === 'today') return startOfLocalDay(now).toISOString()
  const days = preset === 'last7' ? 7 : 30
  const from = startOfLocalDay(now)
  from.setDate(from.getDate() - (days - 1))
  return from.toISOString()
}

function formatNotificationTime(iso: string | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export function NotificationsViewAll() {
  const navigate = useNavigate()
  const [items, setItems] = useState<NotificationItem[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [datePreset, setDatePreset] = useState<DatePreset>('all')
  const [error, setError] = useState<string | null>(null)
  const loadMoreRef = useRef<HTMLDivElement | null>(null)
  const requestIdRef = useRef(0)

  const unreadCount = useMemo(() => items.filter((n) => !n.read).length, [items])

  const loadPage = useCallback(
    async (offset: number, append: boolean) => {
      const requestId = ++requestIdRef.current
      if (append) setLoadingMore(true)
      else {
        setLoading(true)
        setError(null)
      }
      try {
        const data = await fetchNotifications({
          limit: PAGE_SIZE,
          offset,
          unreadOnly: unreadOnly ? 'true' : undefined,
          createdAfter: createdAfterForPreset(datePreset),
        })
        if (requestId !== requestIdRef.current) return
        setItems((prev) => (append ? [...prev, ...data.items] : data.items))
        setHasMore(data.hasMore)
      } catch {
        if (requestId !== requestIdRef.current) return
        if (!append) {
          setItems([])
          setHasMore(false)
          setError('Failed to load notifications.')
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false)
          setLoadingMore(false)
        }
      }
    },
    [datePreset, unreadOnly]
  )

  useEffect(() => {
    setItems([])
    setHasMore(false)
    void loadPage(0, false)
  }, [loadPage])

  useEffect(() => {
    const node = loadMoreRef.current
    if (!node || !hasMore || loading || loadingMore) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadPage(items.length, true)
        }
      },
      { rootMargin: '200px' }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, items.length, loadPage, loading, loadingMore])

  const handleMarkRead = async (n: NotificationItem) => {
    setItems((prev) => prev.map((item) => (item.id === n.id ? { ...item, read: true } : item)))
    try {
      await markNotificationRead(n.id)
    } catch {
      // Keep optimistic UI; next refresh will reconcile.
    }
    if (n.linkTo) navigate(n.linkTo)
  }

  const handleMarkAllRead = async () => {
    setItems((prev) => prev.map((item) => ({ ...item, read: true })))
    try {
      await markAllNotificationsRead()
    } catch {
      void loadPage(0, false)
    }
  }

  return (
    <div className="space-y-6 animate-fade-in max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-display-xl text-neutral-900 dark:text-white tracking-tight">
            Notifications
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">
            All of your in-app notifications
          </p>
        </div>
        {unreadCount > 0 && (
          <Button size="sm" variant="secondary" onClick={() => void handleMarkAllRead()}>
            Mark all as read
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-300">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => setUnreadOnly(e.target.checked)}
            className="rounded border-neutral-300 dark:border-neutral-600 text-brand-600 focus:ring-brand-500"
          />
          Unread only
        </label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Date range">
          {PRESET_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setDatePreset(option.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                datePreset === option.value
                  ? 'bg-brand-600 text-white'
                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-neutral-500 dark:text-neutral-400 py-8">Loading notifications…</p>
      ) : error ? (
        <EmptyState title="Could not load notifications" description={error} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No notifications"
          description={
            unreadOnly || datePreset !== 'all'
              ? 'Try adjusting your filters.'
              : "You're all caught up."
          }
        />
      ) : (
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-700 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 overflow-hidden">
          {items.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => void handleMarkRead(n)}
                className={`w-full text-left px-4 py-4 hover:bg-neutral-50 dark:hover:bg-neutral-700/50 transition-colors ${
                  !n.read ? 'bg-brand-50/50 dark:bg-brand-950/30' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium text-neutral-900 dark:text-white">{n.title}</p>
                  <time
                    dateTime={n.createdAt}
                    className="shrink-0 text-xs text-neutral-500 dark:text-neutral-400"
                  >
                    {formatNotificationTime(n.createdAt)}
                  </time>
                </div>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">{n.body}</p>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div ref={loadMoreRef} className="h-8" aria-hidden />
      {loadingMore && (
        <p className="text-center text-sm text-neutral-500 dark:text-neutral-400 pb-4">
          Loading more…
        </p>
      )}
      {!loading && !loadingMore && items.length > 0 && !hasMore && (
        <p className="text-center text-xs text-neutral-400 dark:text-neutral-500 pb-4">
          End of notifications
        </p>
      )}
    </div>
  )
}
