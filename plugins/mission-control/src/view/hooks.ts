import { useSyncExternalStore } from 'react'

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

const subscribeMotion = (change: () => void) => {
  if (typeof matchMedia !== 'function') return () => {}
  const media = matchMedia(REDUCED_MOTION)
  media.addEventListener('change', change)
  return () => media.removeEventListener('change', change)
}

/** Whether the system asks for reduced motion, following it as it changes. */
export const useReducedMotion = (): boolean =>
  useSyncExternalStore(subscribeMotion, () => typeof matchMedia === 'function' && matchMedia(REDUCED_MOTION).matches)

const subscribeVisibility = (change: () => void) => {
  document.addEventListener('visibilitychange', change)
  return () => document.removeEventListener('visibilitychange', change)
}

/** Whether the view is showing (Orbit's window not hidden, and this tab the one in front). */
export const useDocumentVisible = (): boolean => useSyncExternalStore(subscribeVisibility, () => document.visibilityState !== 'hidden')
