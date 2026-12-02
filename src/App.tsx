import { useEffect, useState } from 'react'
import './App.css'

import Auth from './components/Auth'
import { supabase } from './lib/supabase'
import type { User } from '@supabase/supabase-js'

import { saveWatchProgress, getWatchHistory } from './lib/watchHistory'
import type { WatchHistoryRecord } from './lib/watchHistory'

interface WatchSyncProgress {
  contentId: string | null
  currentTime: number
  duration: number
  paused: boolean
  site: string
  updatedAt: number
}

interface WatchSyncMetadata {
  title: string
  year: number | null
  poster: string | null
  pageUrl: string
  contentId: string | null
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00'
  }

  const totalSeconds = Math.floor(seconds)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const remainingSeconds = totalSeconds % 60

  const pad = (value: number) => String(value).padStart(2, '0')

  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(remainingSeconds)}`
  }

  return `${pad(minutes)}:${pad(remainingSeconds)}`
}

function App() {
  const [progress, setProgress] = useState<WatchSyncProgress | null>(null)
  const [metadata, setMetadata] = useState<WatchSyncMetadata | null>(null)

  const [user, setUser] = useState<User | null>(null)
  const [authLoading, setAuthLoading] = useState(true)

  // Перевірка авторизації
  useEffect(() => {
    let mounted = true

    const loadSession = async () => {
      const { data, error } = await supabase.auth.getSession()

      if (error) {
        console.error('WatchSync auth error:', error)
      }

      if (mounted) {
        setUser(data.session?.user ?? null)
        setAuthLoading(false)
      }
    }

    loadSession()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) {
        setUser(session?.user ?? null)
        setAuthLoading(false)
      }
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

// Початкова синхронізація та відстеження змін
useEffect(() => {
  if (!user) return

  let cancelled = false
  let listenerAttached = false

  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const remoteUpdates = new Set<string>()

  let realtimeChannel: ReturnType<typeof supabase.channel> | null = null

  type HistoryEntry = {
    metadata?: {
      contentId?: string | null
      title?: string | null
      year?: number | null
      poster?: string | null
      pageUrl?: string | null
    }
    progress?: {
      currentTime: number
      duration: number
      paused: boolean
      updatedAt: number | string
      site?: string
      contentId?: string | null
    }
    lastViewedAt?: number
  }

  const getTimestamp = (value: number | string | undefined) => {
    if (typeof value === 'number') return value
    if (typeof value === 'string') return Date.parse(value)
    return 0
  }

  const createCloudRecord = (
    key: string,
    entry: HistoryEntry,
  ) => {
    const progress = entry.progress
    const metadata = entry.metadata

    if (!progress || progress.duration <= 0) return null

    const timestamp = getTimestamp(progress.updatedAt)

    if (!Number.isFinite(timestamp) || timestamp <= 0) return null

    return {
      content_key: key,
      site: key.startsWith('uakino:')
        ? 'uakino'
        : progress.site ?? 'unknown',
      content_id: metadata?.contentId ?? progress.contentId ?? null,
      title: metadata?.title ?? null,
      year: metadata?.year ?? null,
      poster: metadata?.poster ?? null,
      page_url: metadata?.pageUrl ?? null,
      position_seconds: progress.currentTime,
      duration_seconds: progress.duration,
      is_paused: progress.paused,
      is_completed: progress.currentTime / progress.duration >= 0.95,
      updated_at: new Date(timestamp).toISOString(),
    }
  }

  const handleHistoryChange = (
    changes: { [key: string]: chrome.storage.StorageChange },
    areaName: string,
  ) => {
    if (areaName !== 'local' || !changes.watchHistory) return

    const newHistory = (changes.watchHistory.newValue ?? {}) as Record<
      string,
      HistoryEntry
    >

    const oldHistory = (changes.watchHistory.oldValue ?? {}) as Record<
      string,
      HistoryEntry
    >

    for (const [key, entry] of Object.entries(newHistory)) {
      if (
        JSON.stringify(oldHistory[key]) === JSON.stringify(entry)
      ) {
        continue
      }

      // Не відправляємо назад зміни, отримані з Supabase
      if (remoteUpdates.has(key)) {
          remoteUpdates.delete(key)
          continue
      }

      const record = createCloudRecord(key, entry)

      if (!record) continue

      // Відкладаємо збереження, щоб об'єднати часті оновлення
      const existingTimer = timers.get(key)

      if (existingTimer) {
        clearTimeout(existingTimer)
      }

      const timer = setTimeout(() => {
        timers.delete(key)

        if (cancelled) return

        saveWatchProgress(record).catch((error) => {
          console.error(
            'WatchSync cloud sync error:',
            error,
          )
        })
      }, 1500)

      timers.set(key, timer)
    }
  }

  const syncInitialHistory = async () => {
    try {
      console.log('WatchSync: початок початкової синхронізації')

      // 1. Отримуємо локальну історію
      const stored = await chrome.storage.local.get('watchHistory')

      const localHistory = (stored.watchHistory ?? {}) as Record<
        string,
        HistoryEntry
      >

      // 2. Отримуємо хмарну історію
      const cloudHistory = await getWatchHistory()

      if (cancelled) return

      const mergedHistory = { ...localHistory }

      const cloudByKey = new Map(
        cloudHistory.map((record) => [
          record.content_key,
          record,
        ]),
      )

      // 3. Порівнюємо локальні та хмарні записи
      for (const cloudRecord of cloudHistory) {
        const key = cloudRecord.content_key
        const localEntry = localHistory[key]

        const localTime = localEntry?.progress
          ? getTimestamp(localEntry.progress.updatedAt)
          : 0

        const cloudTime = Date.parse(cloudRecord.updated_at)

        // Хмарний запис відсутній локально або він новіший
        if (
          !localEntry ||
          (Number.isFinite(cloudTime) && cloudTime > localTime)
        ) {
          mergedHistory[key] = {
            metadata: {
              contentId: cloudRecord.content_id,
              title: cloudRecord.title,
              year: cloudRecord.year,
              poster: cloudRecord.poster,
              pageUrl: cloudRecord.page_url,
            },
            progress: {
              currentTime: cloudRecord.position_seconds,
              duration: cloudRecord.duration_seconds,
              paused: cloudRecord.is_paused,
              updatedAt: cloudTime,
              site: cloudRecord.site,
              contentId: cloudRecord.content_id,
            },
            lastViewedAt: cloudTime,
          }
        }
      }

      // 4. Відправляємо локальні записи, які новіші за хмарні
      for (const [key, entry] of Object.entries(localHistory)) {
        const localRecord = createCloudRecord(key, entry)

        if (!localRecord) continue

        const cloudRecord = cloudByKey.get(key)

        const localTime = getTimestamp(
          entry.progress?.updatedAt,
        )

        const cloudTime = cloudRecord
          ? Date.parse(cloudRecord.updated_at)
          : 0

        if (!cloudRecord || localTime > cloudTime) {
          await saveWatchProgress(localRecord)
        }
      }

      if (cancelled) return

      // 5. Зберігаємо об'єднану історію локально
      await chrome.storage.local.set({
        watchHistory: mergedHistory,
      })

      if (cancelled) return

      // 6. Лише після початкової синхронізації
      // починаємо слухати нові локальні зміни
      chrome.storage.onChanged.addListener(handleHistoryChange)
      listenerAttached = true

      console.log('WatchSync: початкову синхронізацію завершено')

// Підписка на зміни історії з інших пристроїв
realtimeChannel = supabase
  .channel(`watch-history-${user.id}`)
  .on(
    'postgres_changes',
    {
      event: '*',
      schema: 'public',
      table: 'watch_history',
      filter: `user_id=eq.${user.id}`,
    },
    async (payload) => {
      if (payload.eventType === 'DELETE') return

      const cloudRecord = payload.new as WatchHistoryRecord
      const key = cloudRecord.content_key

      if (!key) return

      try {
        const stored = await chrome.storage.local.get('watchHistory')

        const history = (stored.watchHistory ?? {}) as Record<
          string,
          HistoryEntry
        >

        const localEntry = history[key]

        const localTime = localEntry?.progress
          ? getTimestamp(localEntry.progress.updatedAt)
          : 0

        const cloudTime = Date.parse(cloudRecord.updated_at)

        // Не замінюємо новіший локальний прогрес старішим
        if (
          !Number.isFinite(cloudTime) ||
          cloudTime <= localTime
        ) {
          return
        }

        remoteUpdates.add(key)

        await chrome.storage.local.set({
          watchHistory: {
            ...history,
            [key]: {
              metadata: {
                contentId: cloudRecord.content_id,
                title: cloudRecord.title,
                year: cloudRecord.year,
                poster: cloudRecord.poster,
                pageUrl: cloudRecord.page_url,
              },
              progress: {
                currentTime: cloudRecord.position_seconds,
                duration: cloudRecord.duration_seconds,
                paused: cloudRecord.is_paused,
                updatedAt: cloudTime,
                site: cloudRecord.site,
                contentId: cloudRecord.content_id,
              },
              lastViewedAt: cloudTime,
            },
          },
        })

        console.log('WatchSync: отримано оновлення з хмари', key)
      } catch (error) {
        console.error('WatchSync Realtime error:', error)
      }
    },
  )
  .subscribe((status) => {
    console.log('WatchSync Realtime status:', status)
  })

      console.log(
        'Локальна історія:',
        Object.keys(mergedHistory).length,
      )
      console.log('Хмарна історія:', cloudHistory.length)

    } catch (error) {
      console.error(
        'WatchSync: помилка синхронізації:',
        error,
      )
    }
  }

  syncInitialHistory()

  return () => {
  cancelled = true

  if (listenerAttached) {
    chrome.storage.onChanged.removeListener(handleHistoryChange)
  }

  if (realtimeChannel) {
    void supabase.removeChannel(realtimeChannel)
    realtimeChannel = null
  }

  for (const timer of timers.values()) {
    clearTimeout(timer)
  }

  timers.clear()
}

}, [user])
  // Отримання локальної історії перегляду
  useEffect(() => {
    const loadProgress = () => {
      chrome.storage.local.get(
        ['latestProgress', 'latestMetadata'],
        (result) => {
          setProgress(
            (result.latestProgress as WatchSyncProgress | undefined) ?? null
          )

          setMetadata(
            (result.latestMetadata as WatchSyncMetadata | undefined) ?? null
          )
        }
      )
    }

    loadProgress()

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string,
    ) => {
      if (areaName === 'local' && changes.latestProgress) {
        setProgress(
          (changes.latestProgress.newValue as WatchSyncProgress | undefined) ?? null
        )
      }

      if (areaName === 'local' && changes.latestMetadata) {
        setMetadata(
          (changes.latestMetadata.newValue as WatchSyncMetadata | undefined) ?? null
        )
      }
    }

    chrome.storage.onChanged.addListener(handleStorageChange)

    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange)
    }
  }, [])

  // Стан завантаження
  if (authLoading) {
    return (
      <main className="watchsync">
        <p>Завантаження WatchSync...</p>
      </main>
    )
  }

  // Якщо користувач не авторизований
  if (!user) {
    return <Auth />
  }

  const percentage =
    progress && progress.duration > 0
      ? Math.min(100, (progress.currentTime / progress.duration) * 100)
      : 0

  const siteName = progress?.site.includes('ashdi.vip')
    ? 'UAKino'
    : progress?.site ?? 'Невідомий сайт'

  const isRecent = progress
    ? Date.now() - progress.updatedAt < 30000
    : false

  return (
    <main className="watchsync">
      <header className="header">
        <div className="brand">
          <div className="brand-icon">▶</div>
          <div>
            <h1>WatchSync</h1>
            <p>Синхронізація перегляду</p>
          </div>
        </div>

        <span className={`status ${isRecent ? 'connected' : ''}`}>
          <span className="status-dot" />
          {isRecent ? 'Активний' : 'Неактивний'}
        </span>
      </header>

      <div className="account-info">
        <span>{user.email}</span>

        <button
          className="logout-button"
          onClick={async () => {
            const { error } = await supabase.auth.signOut()

            if (error) {
              console.error('WatchSync logout error:', error)
            }
          }}
        >
          Вийти
        </button>
      </div>

      <section className="content">
        <div className="section-label">ПОТОЧНИЙ ПЕРЕГЛЯД</div>

        {progress ? (
          <>
            <div className="video-info">
              {metadata?.poster && (
                <img
                  src={metadata.poster}
                  alt={metadata.title}
                  style={{
                    width: '100%',
                    maxHeight: '150px',
                    objectFit: 'cover',
                    borderRadius: '10px',
                    marginBottom: '12px',
                  }}
                />
              )}

              <h2>{metadata?.title ?? `Відео на ${siteName}`}</h2>

              {metadata?.year && <p>Рік: {metadata.year}</p>}

              <p>
                {metadata?.contentId
                  ? `ID контенту: ${metadata.contentId}`
                  : `ID плеєра: ${progress.contentId ?? 'Невідомий'}`}
              </p>

              {metadata?.pageUrl && (
                <a href={metadata.pageUrl} target="_blank" rel="noreferrer">
                  Відкрити сторінку
                </a>
              )}
            </div>

            <div className="time-info">
              <div>
                <span className="time-current">
                  {formatTime(progress.currentTime)}
                </span>
                <span className="time-total">
                  / {formatTime(progress.duration)}
                </span>
              </div>

              <span className="percentage">
                {percentage.toFixed(1)}%
              </span>
            </div>

            <div
              className="progress-track"
              role="progressbar"
              aria-valuenow={percentage}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="progress-fill"
                style={{ width: `${percentage}%` }}
              />
            </div>

            <div className="details">
              <div className="detail-row">
                <span>Стан плеєра</span>
                <strong>
                  {progress.paused ? 'На паузі' : 'Відтворюється'}
                </strong>
              </div>

              <div className="detail-row">
                <span>Сайт</span>
                <strong>{siteName}</strong>
              </div>

              <div className="detail-row">
                <span>Оновлено</span>
                <strong>
                  {new Date(progress.updatedAt).toLocaleTimeString('uk-UA')}
                </strong>
              </div>
            </div>
          </>
        ) : (
          <div className="empty-state">
            <div className="empty-icon">▶</div>
            <h2>Немає активного відео</h2>
            <p>
              Відкрий UAKino або YouTube та запусти відео.
              Тут з'явиться інформація про перегляд.
            </p>
          </div>
        )}
      </section>

      <footer className="footer">
        <span>WatchSync v0.1.0</span>
        <span>Локальний режим</span>
      </footer>
    </main>
  )
}

export default App
