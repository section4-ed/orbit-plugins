import { test as base, expect } from '@playwright/test'

// Keep this active across navigation and for new windows. The preview may only
// use local static assets. Every simulation is an in-memory interaction.
export const test = base.extend<{ localOnly: void }>({
  localOnly: [async ({ context, baseURL, page }, use) => {
    const allowed = new URL(baseURL!).origin
    const violations: string[] = []
    page.on('pageerror', error => violations.push(error.message))
    context.on('page', other => {
      other.on('pageerror', error => violations.push(error.message))
    })
    await context.route('**/*', route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== allowed || request.method() !== 'GET') {
        violations.push(request.method() + ' ' + url.origin + url.pathname)
        return route.abort()
      }
      return route.continue()
    })
    await context.routeWebSocket(/.*/, socket => {
      const url = new URL(socket.url())
      if (url.protocol === 'ws:' && url.host === new URL(allowed).host) {
        socket.connectToServer()
      } else {
        violations.push(url.origin)
        void socket.close()
      }
    })
    await use()
    expect(violations).toEqual([])
  }, { auto: true }],
})
export { expect }
