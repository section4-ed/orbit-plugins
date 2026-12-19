import type { Page } from '@playwright/test'
import { test, expect } from './offline'

async function sample(page: Page, name: string) {
  await page.getByRole('button', { name: 'Sample data' }).click()
  await page.getByRole('group', { name: 'Sample controls' }).getByRole('button', { name, exact: true }).click()
}

const dashboard = 'Sketch dashboard rollout notes'
const report = 'Reporting infrastructure'

test('Home shows the full title in its rename field and saves the sample title by account', async ({ page }) => {
  await page.goto('/#home')
  const label = 'ENG-10 — Review endpoint changes'
  await page.getByRole('button', { name: 'Rename · ' + label, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Rename sample session' })
  await expect(dialog.getByRole('textbox', { name: 'Session title' })).toHaveValue(label)
  await dialog.getByRole('textbox', { name: 'Session title' }).fill('Review the staged endpoint changes')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await page.reload()
  await expect(page.getByText('Review the staged endpoint changes', { exact: true })).toBeVisible()
  await sample(page, 'Switch account')
  await expect(page.getByText('Review the staged endpoint changes', { exact: true })).toHaveCount(0)
  await sample(page, 'Switch account')
  await expect(page.getByText('Review the staged endpoint changes', { exact: true })).toBeVisible()
})

test('Escape returns focus and Home respects account switch and access loss', async ({ page }) => {
  await page.goto('/#home')
  const action = page.getByRole('button', { name: 'Link to Linear · ' + dashboard, exact: true })
  const editor = page.getByRole('dialog', { name: 'Link to Linear' })
  await action.click()
  await editor.getByRole('option', { name: new RegExp(report) }).click()
  await page.keyboard.press('Escape')
  await expect(action).toBeFocused()

  await sample(page, 'Switch account')
  await expect(action).toHaveCount(0)
  await sample(page, 'Switch account')
  await action.click()
  await expect(editor.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await sample(page, 'Simulate access loss')
  await expect(page.getByRole('alert')).toHaveText('Linear access is unavailable.')
  await expect(action).toHaveCount(0)
})

test('a stale editor lets the user reopen the newest saved link without overwriting it', async ({ page, context }) => {
  const other = await context.newPage()
  for (const tab of [page, other]) {
    await tab.goto('/#home')
    await tab.getByRole('button', { name: 'Link to Linear · ' + dashboard, exact: true }).click()
  }
  const second = other.getByRole('dialog')
  await second.getByRole('option', { name: new RegExp(report) }).click()
  await second.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(second).toBeHidden()

  const editor = page.getByRole('dialog')
  await editor.getByRole('option', { name: /Empty project/ }).click()
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(editor.getByRole('alert')).toContainText('The links changed')
  await editor.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Link to Linear · ' + dashboard, exact: true }).click()
  await expect(editor.getByRole('button', { name: 'Unlink' })).toBeVisible()
  await expect(editor.locator('.link-row')).toContainText(report)
})

test('waiting child Back restores the same row and focus after a delayed insertion above it', async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 760 })
  await page.goto('/')
  const region = page.getByRole('region', { name: report })
  const session = region.getByRole('button', { name: /Review endpoint changes.*Open Verify export compatibility/ })
  await session.scrollIntoViewIfNeeded()
  const title = session.locator('.session-name')
  const before = (await title.boundingBox())!.y
  await session.click()
  await expect(page.getByRole('heading', { name: 'Verify export compatibility' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled()
  await sample(page, 'Insert a delayed issue')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(region.getByText('Check baseline export totals')).toBeAttached()
  await expect(session).toBeFocused()
  await expect.poll(async () => (await title.boundingBox())?.y).toBeCloseTo(before, 1)
})

test('issue, project and verified Linear actions show local sample destinations', async ({ page, context }) => {
  await page.goto('/')
  const region = page.getByRole('region', { name: report })
  const developer = page.getByRole('region', { name: 'Developer experience' })
  const main = page.getByRole('main')
  await region.getByRole('button', { name: 'Start session on ENG-10' }).click()
  await expect(main).toContainText(report + ' · ENG-10 · Migrate endpoints')
  await expect(main.getByRole('button', { name: 'Send' })).toBeDisabled()
  await main.getByRole('button', { name: 'Back' }).click()
  await developer.getByRole('button', { name: 'New session in Developer experience' }).click()
  await expect(main.getByText('Developer experience', { exact: true })).toBeVisible()
  await expect(main.getByRole('button', { name: 'Send' })).toBeDisabled()
  await main.getByRole('button', { name: 'Back' }).click()

  const created = region.getByRole('article').filter({ hasText: 'Review endpoint changes' })
  await created.getByRole('button', { name: 'Open in Linear · ENG-42', exact: true }).click()
  await expect(main.getByRole('heading', { name: 'Open in Linear' })).toBeVisible()
  await expect(main).toContainText('https://linear.app/orbit-sample/issue/ENG-42')
  expect(context.pages()).toHaveLength(1)
  await expect(page).toHaveURL('/')
})


test('Home and Projects show the same session title first with separate primary and created chips', async ({ page }) => {
  await page.goto('/')
  const project = page.getByRole('region', { name: report })
  const card = project.getByRole('article').filter({ hasText: 'Review endpoint changes' })
  await expect(card.locator('.session-name')).toHaveText('Review endpoint changes')
  await expect(project.getByRole('button', { name: 'Open in Linear · ENG-10', exact: true })).toHaveCount(1)
  await page.getByRole('navigation').getByRole('button', { name: 'Home' }).click()
  const homeCard = page.getByRole('article').filter({ hasText: 'Review endpoint changes' })
  await expect(homeCard.locator('.session-name')).toHaveText('Review endpoint changes')
  await expect(homeCard.getByRole('button', { name: 'Open in Linear · ENG-10', exact: true })).toHaveCount(1)
  await expect(homeCard.getByRole('button', { name: 'Open in Linear · ENG-42', exact: true })).toHaveCount(1)
  await homeCard.getByRole('button', { name: 'Open in Linear · ENG-10', exact: true }).click()
  await expect(page.getByRole('main')).toContainText('https://linear.app/orbit-sample/issue/ENG-10')
})

test('reset closes an editor in another tab and clears the saved link there', async ({ page, context }) => {
  const other = await context.newPage()
  const edit = (tab: Page) => tab.getByRole('button', { name: 'Link to Linear · ' + dashboard, exact: true })
  const card = (tab: Page) => tab.getByRole('article').filter({ hasText: dashboard })
  await page.goto('/#home')
  await edit(page).click()
  const first = page.getByRole('dialog', { name: 'Link to Linear' })
  await first.getByRole('option', { name: new RegExp(report) }).click()
  await first.getByRole('button', { name: 'Save' }).click()
  await expect(card(page)).toContainText(report)

  await other.goto('/#home')
  await edit(other).click()
  const stale = other.getByRole('dialog', { name: 'Link to Linear' })
  await stale.getByRole('option', { name: /Empty project/ }).click()
  await expect(stale.getByRole('button', { name: 'Save' })).toBeEnabled()

  await sample(page, 'Reset sample data')
  await expect(stale).toBeHidden()
  await expect(card(other)).not.toContainText(report)
  await edit(other).click()
  await expect(stale.getByRole('button', { name: 'Unlink' })).toHaveCount(0)
})

test('a save from before reset is discarded even when a new link has the same revision', async ({ page, context }) => {
  const other = await context.newPage()
  const edit = (tab: Page) => tab.getByRole('button', { name: 'Link to Linear · ' + dashboard, exact: true })
  const card = (tab: Page) => tab.getByRole('article').filter({ hasText: dashboard })
  await page.goto('/#home')

  async function saveProject(name: RegExp, label: string) {
    await edit(page).click()
    const dialog = page.getByRole('dialog', { name: 'Link to Linear' })
    await dialog.getByRole('option', { name }).click()
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(card(page)).toContainText(label)
  }

  await saveProject(/Reporting infrastructure/, report)
  await other.goto('/#home')
  // Hold the notification to exercise the save that reaches storage before the UI hears about reset.
  await other.evaluate(() => window.addEventListener('storage', event => event.stopImmediatePropagation(), true))
  await edit(other).click()
  const stale = other.getByRole('dialog', { name: 'Link to Linear' })
  await stale.getByRole('option', { name: /Empty project/ }).click()

  await sample(page, 'Reset sample data')
  await saveProject(/Developer experience/, 'Developer experience')
  await stale.getByRole('button', { name: 'Save' }).click()
  await expect(stale.getByRole('alert')).toContainText('The links changed')
  await page.reload()
  await edit(page).click()
  await expect(page.getByRole('dialog').locator('.link-row')).toHaveText('Developer experience')

  await other.evaluate(() => { window.location.hash = 'projects' })
  await expect(other.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible()
  await other.getByRole('navigation').getByRole('button', { name: 'Home' }).click()
  await edit(other).click()
  await expect(stale.locator('.link-row')).toHaveText('Developer experience')
})
