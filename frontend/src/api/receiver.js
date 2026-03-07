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
  const base = getReceiverHttpBase()
  const fd = new FormData()
  fd.append('file', file)
  const res = await fetch(`${base}/import-hdf5`, { method: 'POST', body: fd, signal })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Failed to import HDF5 (${res.status})${text ? `: ${text}` : ''}`)
  }
  const data = await res.json()
  if (!data?.job_id) throw new Error('Import response missing job_id')
  return data
}

