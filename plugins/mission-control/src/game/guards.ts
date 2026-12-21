/** Whether `v` is a plain object: the first check on anything Orbit hands across the bridge. */
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
