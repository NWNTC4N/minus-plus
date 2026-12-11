import { createClient } from '@supabase/supabase-js'
import { SUPABASE_URL, SUPABASE_KEY } from './config'

// Giriş token'ı 1 saat geçerli. supabase-js yenileme zamanını bilgisayarın saatine bakarak hesaplar;
// bilgisayarın saati yanlışsa (ör. birkaç saat geride) token'ı yenilemez ama sunucu "JWT expired" der.
// Bu yüzden sunucu süresi dolmuş derse token'ı burada yeniler ve isteği bir kez tekrarlarız.
let refreshing: Promise<string | null> | null = null

function refreshToken(): Promise<string | null> {
  if (!refreshing) {
    refreshing = supabase.auth.refreshSession()
      .then(({ data }) => data.session?.access_token ?? null)
      .catch(() => null)
      .finally(() => { refreshing = null })
  }
  return refreshing
}

async function fetchWithRefresh(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init)
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (res.status !== 401 || url.includes('/auth/v1/')) return res
  const body = await res.clone().text().catch(() => '')
  if (!/jwt expired/i.test(body)) return res
  const token = await refreshToken()
  if (!token) return res
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  headers.set('Authorization', `Bearer ${token}`)
  return fetch(input, { ...init, headers })
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,      // uygulama kapanıp açılınca tekrar giriş istemesin
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'eksi-auth'
  },
  global: { fetch: fetchWithRefresh }
})

/** Supabase hata mesajlarını kullanıcıya gösterilecek Türkçe metne çevirir. */
export function errText(e: unknown): string {
  const msg = (e as { message?: string })?.message || String(e)
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'İnternet bağlantısı yok ya da sunucuya ulaşılamıyor.'
  if (/function .* does not exist|Could not find the function/i.test(msg)) {
    return 'Sunucuda v2 veritabanı kurulu değil (schema_v2.sql çalıştırılmalı).'
  }
  if (/jwt expired/i.test(msg)) {
    return 'Oturumun süresi doldu ve yenilenemedi. Bilgisayarın saatinin doğru olduğundan emin ol, sonra çıkış yapıp tekrar gir.'
  }
  if (/Token has expired|invalid/i.test(msg) && /otp|token/i.test(msg)) return 'Kod yanlış ya da süresi dolmuş.'
  return msg
}
