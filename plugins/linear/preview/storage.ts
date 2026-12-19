import type { Identity } from '../src/data/types'

type StorageBackend = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const fields = ['preferences', 'anchor', 'links', 'titles', 'theme'] as const
type Field = typeof fields[number]

function local(): StorageBackend | undefined {
  try { return window.localStorage } catch { return undefined }
}

/** Only synthetic preview state can be written here. Reset never touches other origins or other keys. */
export function previewStorage(identity: Identity, backend: StorageBackend | undefined = local()) {
  const prefix = 'orbit-linear.sample.v1.' + identity.workspaceId + '.' + identity.userId + '.'
  const generationKey = prefix + 'generation'
  const generation = readGeneration()
  // Keep the original keys until the first reset. Each generation has its own
  // keys so a write racing a reset cannot overwrite a value in the new one.
  const fieldPrefix = generation ? prefix + generation + '.' : prefix
  const fallback = new Map<Field, string>()
  let retired = false

  function readGeneration() {
    try { return backend?.getItem(generationKey) ?? null } catch { return null }
  }

  function isCurrent() {
    return !retired && readGeneration() === generation
  }

  return {
    generation,
    isCurrent,
    subscribeReset(onReset: () => void) {
      function changed(event: StorageEvent) {
        if (event.storageArea === backend && (event.key === generationKey || event.key === null) && !isCurrent()) onReset()
      }
      window.addEventListener('storage', changed)
      if (!isCurrent()) onReset()
      return () => window.removeEventListener('storage', changed)
    },
    read(field: Field): unknown {
      if (!isCurrent()) return null
      let value = fallback.get(field) ?? null
      try { value ??= backend?.getItem(fieldPrefix + field) ?? null } catch { /* Private browsing */ }
      if (value === null) return null
      try { return JSON.parse(value) } catch { return null }
    },
    write(field: Field, data: unknown) {
      if (!isCurrent()) return false
      const encoded = JSON.stringify(data)
      try {
        if (backend) {
          backend.setItem(fieldPrefix + field, encoded)
          fallback.delete(field)
          return isCurrent()
        }
      } catch { /* Keep working for this visit when storage is unavailable. */ }
      fallback.set(field, encoded)
      return isCurrent()
    },
    reset() {
      if (!isCurrent()) return
      retired = true
      fallback.clear()
      try { backend?.setItem(generationKey, crypto.randomUUID()) } catch { /* This tab still resets. */ }
      for (const field of fields) {
        try { backend?.removeItem(fieldPrefix + field) } catch { /* Private browsing */ }
      }
    },
  }
}
