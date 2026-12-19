import type { Page } from '@playwright/test'
import { test, expect } from './offline'

async function sample(page: Page, name: string) {
  await page.getByRole('button', { name: 'Sample data' }).click()
  await page.getByRole('group', { name: 'Sample controls' }).getByRole('button', { name, exact: true }).click()
}

for (const width of [430, 700]) {
  test('status, keyboard navigation and full width at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 820 })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible()
    const project = page.getByRole('region', { name: 'Reporting infrastructure' })
    const card = project.getByText('Review endpoint changes', { exact:true })
    await expect(card).toHaveCount(1)
    await expect(project.getByText('ENG-10', {exact:true})).toHaveCount(1)
    for (const [key, status] of [['ENG-8', 'In progress'], ['ENG-10', 'Ready for review']] as const) {
      const chip = project.getByRole('button', { name: 'Open in Linear · ' + key, exact:true })
      await chip.hover()
      await expect(project.getByRole('tooltip')).toHaveText(status)
      await page.mouse.move(2, 2)
      await chip.focus()
      await expect(project.getByRole('tooltip')).toHaveText(status)
      await page.keyboard.press('Tab')
    }
    await project.getByText('DATAINFRASTRUCTURE-1048576', { exact:true }).locator('..').focus()
    await expect(project.getByRole('tooltip')).toContainText('DATAINFRASTRUCTURE-1048576')
    await expect(project.getByRole('button', { name:/Open in Linear.*DATAINFRASTRUCTURE/ })).toHaveCount(0)
    await project.getByRole('button', {name: 'Migrate endpoints', exact: true}).click()
    await expect(project.getByRole('heading', {name: 'Rollout'})).toBeVisible()
    await expect(project.getByRole('table')).toBeVisible()
    await project.getByRole('button', {name: 'Migrate endpoints', exact: true}).click()
    for (let index=0; index<2; index++) {
      await expect(page.getByText('Auto', {exact:true})).toHaveCount(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      expect(await project.evaluate(node => node.scrollWidth <= node.clientWidth+1)).toBe(true)
      await page.getByRole('button', { name:/Use (dark|light) theme/ }).click()
    }
    await expect(card).toBeVisible()
  })
}

test('moving the waiting conversation keeps it available once through a failed page and retry', async ({ page }) => {
  await page.goto('/')
  const waiting = page.getByText('Review endpoint changes', {exact:true})
  const target = page.getByRole('region', { name:'Developer experience' })
  await expect(waiting).toHaveCount(1)
  await sample(page, 'Move ENG-10 and fail its page')
  await expect(target.getByRole('button', {name:'Retry'})).toBeVisible()
  await expect(waiting).toHaveCount(1)
  await expect(target.getByText('Review endpoint changes', {exact:true})).toBeVisible()
  await target.getByRole('button', {name:'Retry'}).click()
  await expect(target.getByRole('button', {name:'Migrate endpoints',exact:true})).toBeVisible()
  await expect(waiting).toHaveCount(1)
  await expect(target.getByRole('button', {name:'Retry'})).toHaveCount(0)
})

test('an unpinned project follows working and waiting activity, and pinning keeps a quiet project', async ({ page, context }) => {
  await page.goto('/')
  const mobile = page.getByRole('region', {name:'Mobile onboarding'})
  await expect(mobile.getByText('1 working')).toBeVisible()
  const other = await context.newPage()
  await other.bringToFront()
  await sample(page, 'Needs you')
  await expect(mobile.getByText('1 needs you')).toBeVisible()
  await sample(page, 'Idle')
  await expect(mobile).toHaveCount(0)
  await sample(page, 'Working')
  await mobile.getByRole('button', {name: 'Pin Mobile onboarding'}).click()
  await sample(page, 'Idle')
  await expect(mobile).toHaveCount(1)
  await expect(mobile.getByText('Auto')).toHaveCount(0)
  await other.close()
})
