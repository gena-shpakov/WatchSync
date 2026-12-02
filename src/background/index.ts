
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

interface WatchHistoryItem {
  key: string
  metadata: WatchSyncMetadata | null
  progress: WatchSyncProgress | null
  lastViewedAt: number
}

interface ActiveContentByTab {
  [tabId: string]: string
}

type WatchSyncMessage =
  | { type: 'WATCHSYNC_PING' }
  | {
      type: 'WATCHSYNC_GET_PROGRESS'
      payload: {
        contentId: string | null
        site: string
      }
    }
  | {
      type: 'WATCHSYNC_PROGRESS'
      payload: Omit<WatchSyncProgress, 'updatedAt'>
    }
  | {
      type: 'WATCHSYNC_METADATA'
      payload: WatchSyncMetadata
    }

chrome.runtime.onInstalled.addListener(() => {
  console.log('WatchSync installed')

  chrome.sidePanel.setPanelBehavior({
    openPanelOnActionClick: true,
  })
})

chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel.setPanelBehavior({
    openPanelOnActionClick: true,
  })
})

chrome.runtime.onMessage.addListener(
  (message: WatchSyncMessage, sender, sendResponse) => {
    if (message.type === 'WATCHSYNC_PING') {
      sendResponse({ success: true })
      return false
    }

    const tabId = sender.tab?.id

    if (message.type === 'WATCHSYNC_GET_PROGRESS') {
  const { contentId, site } = message.payload

  chrome.storage.local.get(
    ['watchHistory', 'activeContentByTab'],
    (result) => {
      const history = (
        result.watchHistory ?? {}
      ) as Record<string, WatchHistoryItem>

      const activeContentByTab = (
        result.activeContentByTab ?? {}
      ) as ActiveContentByTab

      let key: string | null = null

      // YouTube
      if (site === 'www.youtube.com' && contentId) {
        key = `youtube:${contentId}`
      }

      // UAKino через Ashdi iframe
      if (site === 'ashdi.vip' && tabId !== undefined) {
        key = activeContentByTab[String(tabId)] ?? null
      }

      const entry = key ? history[key] : null

      sendResponse({
        success: true,
        key,
        progress: entry?.progress ?? null,
      })
    },
  )

  return true
}

    if (message.type === 'WATCHSYNC_METADATA') {
      const metadata = message.payload

      if (!metadata.contentId) {
        sendResponse({ success: false })
        return false
      }

      const key = `uakino:${metadata.contentId}`

      chrome.storage.local.get(
        ['watchHistory', 'activeContentByTab'],
        (result) => {
          const history = (
            result.watchHistory ?? {}
          ) as Record<string, WatchHistoryItem>

          const activeContentByTab = (
            result.activeContentByTab ?? {}
          ) as ActiveContentByTab

          const previous = history[key]

          history[key] = {
            key,
            metadata,
            progress: previous?.progress ?? null,
            lastViewedAt: Date.now(),
          }

          if (tabId !== undefined) {
            activeContentByTab[String(tabId)] = key
          }

          chrome.storage.local.set({
            latestMetadata: metadata,
            watchHistory: history,
            activeContentByTab,
          }, () => {
            sendResponse({ success: true })
          })
        },
      )

      return true
    }

    if (message.type === 'WATCHSYNC_PROGRESS') {
      const progress: WatchSyncProgress = {
        ...message.payload,
        updatedAt: Date.now(),
      }

      chrome.storage.local.get(
        ['watchHistory', 'activeContentByTab'],
        (result) => {
          const history = (
            result.watchHistory ?? {}
          ) as Record<string, WatchHistoryItem>

          const activeContentByTab = (
            result.activeContentByTab ?? {}
          ) as ActiveContentByTab

          let key: string | null = null

          if (
            progress.site === 'ashdi.vip' &&
            tabId !== undefined
          ) {
            key = activeContentByTab[String(tabId)] ?? null
          } else if (
            progress.site === 'www.youtube.com' &&
            progress.contentId
          ) {
            key = `youtube:${progress.contentId}`
          }

          if (!key && progress.contentId) {
            key = `player:${progress.site}:${progress.contentId}`
          }

          if (key) {
            const previous = history[key]

            history[key] = {
              key,
              metadata: previous?.metadata ?? null,
              progress,
              lastViewedAt: Date.now(),
            }
          }

          chrome.storage.local.set({
            latestProgress: progress,
            watchHistory: history,
          }, () => {
            sendResponse({ success: true })
          })
        },
      )

      return true
    }

    return false
  },
)
