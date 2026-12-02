
export interface UakinoMetadata {
  title: string
  year: number | null
  poster: string | null
  pageUrl: string
  contentId: string | null
}

export const uakinoAdapter = {
  matches(): boolean {
    return (
      window.location.hostname === 'uakino.best' &&
      window.location.pathname !== '/ua/'
    )
  },

  getMetadata(): UakinoMetadata {
    const title =
      document.querySelector('h1')?.textContent?.trim() ||
      document.title

    const yearMatch = document.title.match(/\b(19|20)\d{2}\b/)

    const poster =
      document.querySelector<HTMLMetaElement>(
        'meta[property="og:image"]',
      )?.content || null

    const canonicalUrl =
      document.querySelector<HTMLLinkElement>(
        'link[rel="canonical"]',
      )?.href || window.location.href

    const path = new URL(canonicalUrl).pathname
    const contentId = path.match(/\/(\d+)-[^/]+\.html/)?.[1] ?? null

    return {
      title,
      year: yearMatch ? Number(yearMatch[0]) : null,
      poster,
      pageUrl: canonicalUrl,
      contentId,
    }
  },
}
