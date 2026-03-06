function toWsBase(httpBase) {
  if (httpBase.startsWith('https://')) return httpBase.replace('https://', 'wss://')
  if (httpBase.startsWith('http://')) return httpBase.replace('http://', 'ws://')
  return httpBase
}

export function getReceiverHttpBase() {
  return (
    import.meta.env.VITE_RECEIVER_HTTP_BASE ||
    // default for local dev
    'http://localhost:8000'
  )
}

export function getReceiverWsBase() {
  const explicit = import.meta.env.VITE_RECEIVER_WS_BASE
  if (explicit) return explicit
  return toWsBase(getReceiverHttpBase())
}

export async function listBeds({ signal } = {}) {
  const base = getReceiverHttpBase()
  const res = await fetch(`${base}/list-beds`, { signal })
  if (!res.ok) {
    throw new Error(`Failed to list beds (${res.status})`)
  }
  const data = await res.json()
  if (!Array.isArray(data)) return []
  return data
}

