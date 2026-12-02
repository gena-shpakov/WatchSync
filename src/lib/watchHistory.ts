
import { supabase } from './supabase'

export interface WatchHistoryRecord {
  content_key: string
  site: string
  content_id: string | null

  title: string | null
  year: number | null
  poster: string | null
  page_url: string | null

  position_seconds: number
  duration_seconds: number
  is_paused: boolean
  is_completed: boolean
  updated_at: string
}

export async function saveWatchProgress(
  record: WatchHistoryRecord,
) {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser()

  if (userError) {
    throw userError
  }

  if (!user) {
    throw new Error('Користувач не авторизований')
  }

  const { error } = await supabase
    .from('watch_history')
    .upsert(
      {
        ...record,
        user_id: user.id,
      },
      {
        onConflict: 'user_id,content_key',
      },
    )

  if (error) {
    throw error
  }
}

export async function getWatchHistory() {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser()

  if (userError) {
    throw userError
  }

  if (!user) {
    throw new Error('Користувач не авторизований')
  }

  const { data, error } = await supabase
    .from('watch_history')
    .select('*')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false })

  if (error) {
    throw error
  }

  return data
}
