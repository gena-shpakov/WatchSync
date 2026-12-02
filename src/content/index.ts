
import { youtubeAdapter } from './adapters/youtube'
import { ashdiAdapter } from './adapters/ashdi'
import { uakinoAdapter } from './adapters/uakino'

// Отримання інформації про фільм або серіал
if (uakinoAdapter.matches()) {
  const metadata = uakinoAdapter.getMetadata()

  if (metadata.contentId) {
    chrome.runtime.sendMessage({
      type: 'WATCHSYNC_METADATA',
      payload: metadata,
    })

    console.log('WatchSync: UAKino metadata sent', metadata)
  }
}

// Визначення відеоплеєра
const adapters = [
  youtubeAdapter,
  ashdiAdapter,
]

const adapter = adapters.find((item) => item.matches())

if (adapter) {
  const video = adapter.getVideo()
  const contentId = adapter.getContentId()
  const site = window.location.hostname

  console.log('WatchSync: adapter initialized')
  console.log('Site:', site)
  console.log('Content ID:', contentId)
  console.log('Video element found:', Boolean(video))

  if (video) {
    let lastSent = 0
    let restoreStarted = false
    let restoreCompleted = false

    const reportProgress = (force = false) => {
      if (!restoreCompleted) return

      const now = Date.now()

      if (!force && now - lastSent < 2000) {
        return
      }

      if (!Number.isFinite(video.duration) || video.duration <= 0) {
        return
      }

      lastSent = now

      chrome.runtime.sendMessage({
        type: 'WATCHSYNC_PROGRESS',
        payload: {
          contentId,
          currentTime: video.currentTime,
          duration: video.duration,
          paused: video.paused,
          site,
        },
      })
    }

    const restoreProgress = () => {
      if (restoreStarted) return
      if (!Number.isFinite(video.duration) || video.duration <= 0) return

      restoreStarted = true

      chrome.runtime.sendMessage(
        {
          type: 'WATCHSYNC_GET_PROGRESS',
          payload: {
            contentId,
            site,
          },
        },
        (response) => {
          if (chrome.runtime.lastError) {
            console.error(
              'WatchSync restore error:',
              chrome.runtime.lastError.message,
            )
            restoreCompleted = true
            reportProgress(true)
            return
          }

          const savedProgress = response?.progress

          if (
            savedProgress &&
            Number.isFinite(savedProgress.currentTime) &&
            savedProgress.currentTime > 0 &&
            savedProgress.duration > 0
          ) {
            // Не відновлюємо завершене відео
            const isCompleted =
              savedProgress.currentTime / savedProgress.duration >= 0.95

            if (!isCompleted) {
              const targetTime = Math.min(
                savedProgress.currentTime,
                Math.max(0, video.duration - 1),
              )

              video.currentTime = targetTime

              console.log(
                'WatchSync: progress restored',
                targetTime,
              )
            }
          }

          restoreCompleted = true
          reportProgress(true)
        },
      )
    }

    video.addEventListener('loadedmetadata', restoreProgress)
    video.addEventListener('durationchange', restoreProgress)

    video.addEventListener('timeupdate', () => reportProgress())
    video.addEventListener('pause', () => reportProgress(true))
    video.addEventListener('play', () => reportProgress(true))
    video.addEventListener('seeked', () => reportProgress(true))

    // Якщо метадані вже завантажені
    restoreProgress()
  }
}
