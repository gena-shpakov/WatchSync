import type { VideoAdapter } from './types'

export const youtubeAdapter: VideoAdapter = {
  matches() {
    return window.location.hostname === 'www.youtube.com'
  },

  getVideo() {
    return document.querySelector<HTMLVideoElement>('video')
  },

  getContentId() {
    const url = new URL(window.location.href)

    if (url.pathname === '/watch') {
      return url.searchParams.get('v')
    }

    if (url.pathname.startsWith('/shorts/')) {
      return url.pathname.split('/')[2] ?? null
    }

    return null
  },
}