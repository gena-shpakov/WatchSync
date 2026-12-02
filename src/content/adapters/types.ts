export interface VideoAdapter {
  matches(): boolean
  getVideo(): HTMLVideoElement | null
  getContentId(): string | null
}