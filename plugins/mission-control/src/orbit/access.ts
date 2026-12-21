/** Whether a failed call says Orbit ended this view's access (denied, revoked, or another account now selected). */
export const isAccessEnded = (error: unknown): boolean => /\b(?:denied|revoked|accountChanged)\b/i.test(String(error))
