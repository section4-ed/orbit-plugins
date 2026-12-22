import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import { test, expect } from './offline'

async function openStack(page: Page, many = false) {
  const fixture = fileURLToPath(new URL('./viewport-fixture.tsx', import.meta.url))
  await page.route(url => url.pathname === '/viewport-fixture', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><div id="root"></div>
      <style>#root { height: 100vh; display: flex; } .projects-monitor { flex: 1; }</style>
      <script type="module">
        import RefreshRuntime from '/@react-refresh'
        RefreshRuntime.injectIntoGlobalHook(window)
        window.$RefreshReg$ = () => {}
        window.$RefreshSig$ = () => type => type
        window.__vite_plugin_react_preamble_installed__ = true
      </script>
      <script type="module" src="/@fs${fixture}"></script>`,
  }))
  await page.setViewportSize({ width: 700, height: 720 })
  await page.goto(many ? '/viewport-fixture?many' : '/viewport-fixture')
  await expect(page.locator('[data-issue-id]').first()).toBeVisible()
}

for (const many of [true, false]) {
  test(`bounds the mounted stack for ${many ? '100 projects of 100 issues' : 'one project of 10,000 issues'}`, async ({ page }) => {
    await openStack(page, many)
    const stack = page.locator('.stack-scroll')
    const rows = stack.locator('[data-issue-id]')
    const projects = stack.locator('[data-project-id]')
    const expectBounded = async () => {
      expect(await rows.count()).toBeLessThan(65)
      expect(await projects.count()).toBeLessThan(5)
    }
    await expectBounded()
    await stack.evaluate(el => { el.scrollTop = el.scrollHeight / 2 })
    const middle = many ? 'p-50-i-0' : 'p-0-i-5000'
    await expect(stack.locator(`[data-issue-id="${middle}"]`)).toBeAttached()
    await expect(stack.locator('[data-issue-id="p-0-i-0"]')).toHaveCount(0)
    await expectBounded()

    await page.getByRole('button', { name: 'Jump far' }).click()
    const id = many ? 'p-89-i-79' : 'p-0-i-9000'
    const target = stack.locator(`[data-issue-id="${id}"]`)
    await expect(target).toHaveAttribute('data-highlight', 'true')
    await expect(target.locator('[data-issue-row]')).toBeInViewport()
    await expectBounded()

    if (many) {
      const search = page.getByRole('searchbox')
      await search.fill('Special needle')
      await expect(rows).toHaveCount(1)
      await expect(projects).toHaveCount(1)
      await search.clear()
      await expect(target.locator('[data-issue-row]')).toBeInViewport()
    }
  })
}

test('keeps a deep anchor through insertions and keeps open issue details through windowing', async ({ page }) => {
  await openStack(page)
  await page.getByRole('button', { name: 'Jump far' }).click()
  const row = page.locator('[data-issue-id="p-0-i-9000"]')
  const title = row.getByRole('button', { name: 'Ticket 0/9000' })
  await expect(title).toBeInViewport()
  const offset = () => row.locator('[data-issue-row]').evaluate(node =>
    node.getBoundingClientRect().top - node.closest('[data-project-id]')!.querySelector('[data-project-heading]')!.getBoundingClientRect().bottom)
  await expect.poll(offset).toBeCloseTo(4, 0)
  await page.getByRole('button', { name: 'Insert above' }).click()
  await expect.poll(offset).toBeCloseTo(4, 0)
  await title.click()
  await expect(row.getByText('Description paragraph 64')).toBeAttached()
  const stack = page.locator('.stack-scroll')
  const paragraph = row.getByText('Description paragraph 30', { exact: true })
  await paragraph.evaluate(node => node.scrollIntoView({ block: 'center' }))
  await expect(paragraph).toBeInViewport()
  const paragraphTop = (await paragraph.boundingBox())!.y
  await page.getByRole('button', { name: 'Insert above' }).click()
  await expect.poll(async () => (await paragraph.boundingBox())?.y).toBeCloseTo(paragraphTop, 0)
  // Moving focus to the toolbar allows the detail row to leave the DOM.
  await page.getByRole('searchbox').focus()
  await stack.evaluate(el => { el.scrollTop = 0 })
  await expect(row).toHaveCount(0)
  await page.getByRole('button', { name: 'Jump far' }).click()
  await expect(title).toHaveAttribute('aria-expanded', 'true')
  await expect(row.getByText('Description paragraph 64')).toBeAttached()
  await stack.evaluate(el => { el.scrollTop = 0 })
  await expect(row).toHaveCount(0)
  await page.getByRole('button', { name: 'Replace loader' }).click()
  await page.getByRole('button', { name: 'Jump far' }).click()
  await expect(row.getByText('Updated description')).toBeVisible()
})

test('Tab crosses an unmounted row and retains focus when the viewport moves away', async ({ page }) => {
  await openStack(page)
  const rows = page.locator('[data-issue-id]')
  const row = rows.last()
  const id = (await row.getAttribute('data-issue-id'))!
  const next = 'p-0-i-' + (Number(id.split('-').at(-1)) + 1)
  const end = page.locator(`[data-issue-id="${id}"] .plus`)
  await end.evaluate(node => (node as HTMLElement).focus({ preventScroll: true }))
  await expect(page.locator(`[data-issue-id="${next}"]`)).toHaveCount(0)
  await page.keyboard.press('Tab')
  const nextTitle = page.locator(`[data-issue-id="${next}"] .issue-title`)
  await expect(nextTitle).toBeFocused()
  await page.locator('.stack-scroll').evaluate(el => { el.scrollTop = el.scrollHeight / 2 })
  await expect(nextTitle).toBeFocused()
  expect(await rows.count()).toBeLessThan(65)
})
