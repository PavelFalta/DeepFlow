function toWsBase(httpBase) {
  if (httpBase.startsWith('https://')) return httpBase.replace('https://', 'wss://')
  if (httpBase.startsWith('http://')) return httpBase.replace('http://', 'ws://')
  return httpBase
}

function getReceiverProdHttpBase() {
  // Explicitly set production/remote backend base (e.g. Railway).
  const explicit = import.meta.env.VITE_RECEIVER_HTTP_BASE
  if (explicit) return explicit

  // Default: same-origin (best for deployment).
  if (typeof window !== 'undefined' && window.location?.origin) return window.location.origin

  // Fallback: relative.
  return ''
}

function getReceiverLocalHttpBases() {
  // Attempt local receiver first (useful when using the hosted frontend as a thin client).
  // Note: Browsers may block http://localhost from an https site (mixed content).
  const bases = []

  const isHttpsPage = typeof window !== 'undefined' && window.location?.protocol === 'https:'
  if (isHttpsPage) {
    bases.push('https://localhost:8000')
    bases.push('https://127.0.0.1:8000')
  }

  bases.push('http://localhost:8000')
  bases.push('http://127.0.0.1:8000')

  // Deduplicate while preserving order.
  return Array.from(new Set(bases))
}

let _cachedResolvedHttpBase = null
let _cachedResolvedAt = 0

async function probeHttpBase(base, { timeoutMs = 350 } = {}) {
  if (!base) return false
  const url = `${base}/health`
  const ac = new AbortController()
  const t = window.setTimeout(() => ac.abort(), timeoutMs)
  try {
    const res = await fetch(url, { method: 'GET', cache: 'no-store', signal: ac.signal })
    return !!res?.ok
  } catch {
    return false
  } finally {
    window.clearTimeout(t)
  }
}

export async function resolveReceiverHttpBase({ preferLocal = true, cacheTtlMs = 10_000 } = {}) {
  const now = Date.now()
  if (_cachedResolvedHttpBase && now - _cachedResolvedAt < cacheTtlMs) return _cachedResolvedHttpBase

  const prod = getReceiverProdHttpBase()
  const locals = getReceiverLocalHttpBases()

  const candidates = preferLocal ? [...locals, prod] : [prod, ...locals]
  for (const base of candidates) {
    if (!base) continue
    // eslint-disable-next-line no-await-in-loop
    const ok = await probeHttpBase(base)
    if (ok) {
      _cachedResolvedHttpBase = base
      _cachedResolvedAt = now
      return base
    }
  }

  // If nothing probes, fall back to prod (or relative) so the app still attempts something.
  _cachedResolvedHttpBase = prod
  _cachedResolvedAt = now
  return prod
}

export function getReceiverHttpBase() {
  // Synchronous "best guess" base. Network calls should still use fallback logic.
  // Prefer local first, then prod.
  return getReceiverLocalHttpBases()[0] || getReceiverProdHttpBase()
}

export function getReceiverWsBase() {
  const explicit = import.meta.env.VITE_RECEIVER_WS_BASE
  if (explicit) return explicit
  const httpBase = getReceiverHttpBase()
  if (httpBase) return toWsBase(httpBase)
  return toWsBase(getReceiverProdHttpBase())
}

export function getReceiverWsCandidates() {
  const explicit = import.meta.env.VITE_RECEIVER_WS_BASE
  if (explicit) return [explicit]
  const prod = toWsBase(getReceiverProdHttpBase())
  const locals = getReceiverLocalHttpBases().map(toWsBase)
  return Array.from(new Set([...locals, prod].filter(Boolean)))
}

async function fetchWithFallback(path, options = {}, { fallbackOnBadStatus = false } = {}) {
  const method = String(options?.method || 'GET').toUpperCase()
  const isIdempotent = method === 'GET' || method === 'HEAD'

  const prod = getReceiverProdHttpBase()
  const bases = [...getReceiverLocalHttpBases(), prod].filter(Boolean)
  const urlFor = (base) => (base ? `${base}${path}` : path)

  let lastError = null
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i]
    try {
      // eslint-disable-next-line no-await-in-loop
      const res = await fetch(urlFor(base), options)
      if (res.ok) return { res, base }
      if (isIdempotent && fallbackOnBadStatus && i < bases.length - 1) continue
      return { res, base }
    } catch (e) {
      lastError = e
      // Only retry on network errors (no response). Never retry non-idempotent methods after a response.
      if (!isIdempotent && method !== 'HEAD') {
        // For POST/PUT/etc, retry only if we have no response (we're in catch), but still allow fallback.
      }
      if (i < bases.length - 1) continue
      throw lastError
    }
  }

  // Should be unreachable.
  throw lastError || new Error('Request failed')
}

export async function listBeds({ signal } = {}) {
  const { res } = await fetchWithFallback('/list-beds', { signal }, { fallbackOnBadStatus: true })
  if (!res.ok) {
    throw new Error(`Failed to list beds (${res.status})`)
  }
  const data = await res.json()
  if (!Array.isArray(data)) return []
  return data
    .map((b) => {
      if (typeof b === 'string') return { id: b, name_en: b, name_cs: b }
      const id = b?.id != null ? String(b.id) : ''
      if (!id) return null
      return {
        id,
        name_en: String(b?.name_en || id),
        name_cs: String(b?.name_cs || id),
      }
    })
    .filter(Boolean)
}

export async function startImportHdf5({ file, signal } = {}) {
  if (!file) throw new Error('Missing file')
  const fd = new FormData()
  fd.append('file', file)
  const { res, base } = await fetchWithFallback(
    '/import-hdf5',
    { method: 'POST', body: fd, signal },
    { fallbackOnBadStatus: false }
  )
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Failed to import HDF5 (${res.status})${text ? `: ${text}` : ''}`)
  }
  const data = await res.json()
  if (!data?.job_id) throw new Error('Import response missing job_id')
  return { ...data, __base: base || '' }
}

