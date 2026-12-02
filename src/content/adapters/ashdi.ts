
import type { VideoAdapter } from './types'

export const ashdiAdapter: VideoAdapter = {
  matches() {
    return window.location.hostname === 'ashdi.vip'
  },

  getVideo() {
    return document.querySelector<HTMLVideoElement>('video')
  },

  getContentId() {
    const url = new URL(window.location.href)

    if (url.pathname.startsWith('/vod/')) {
      return url.pathname.split('/')[2] ?? null
    }

    return null
  },
}
