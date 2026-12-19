// Preserve saved names. Only the one visible ticket can stand in for its prefix.
const key = '[A-Z][A-Z0-9]*-[0-9]+'
const prefix = new RegExp(String.raw`^\s*(?:\[(${key})\]|(${key}))(?:\s*[:–—-]\s*|\s+)([\s\S]+)$`)
const multiple = new RegExp(String.raw`\b${key}\b`)

export function displayTitle(raw: string, visibleKey?: string | null): string {
  if (!visibleKey) return raw
  const match = prefix.exec(raw)
  if (!match || (match[1] ?? match[2]) !== visibleKey) return raw
  const title = match[3]!.trim()
  return /[\p{L}\p{N}]/u.test(title) && !multiple.test(title) ? title : raw
}
