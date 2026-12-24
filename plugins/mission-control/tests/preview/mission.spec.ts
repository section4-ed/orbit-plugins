import { expect, test } from '@playwright/test'

// Under reduced motion the satellites stand still, so a click can land on one.
test.use({ viewport: { width: 1400, height: 820 }, reducedMotion: 'reduce' })

test('lists what is in flight, most urgent first, and answers a wait from its satellite for a save', async ({ page }) => {
  await page.goto('/?reset')
  const list = page.getByRole('region', { name: 'In flight' })
  const titles = list.getByRole('listitem').getByRole('button')
  await expect(titles.first()).toHaveText('Which branch should the hotfix go on?')
  await expect(titles.last()).toHaveText('Tidy the onboarding guide')
  await expect(list).toContainText('2 waiting')

  await page.getByRole('button', { name: /^Add the audit log migration, Needs you: Approval, answer now for a save/ }).click()
  await expect(list).toContainText('1 waiting')
  await expect(page.getByRole('group', { name: 'Today' })).toContainText(/\d+/)
  await expect(page.getByRole('group', { name: 'Today' })).toContainText('1 save')
})

test('moves through the list with j, k and w, and opens with Enter', async ({ page }) => {
  await page.goto('/?reset')
  const opened: string[] = []
  page.on('console', (m) => m.text().startsWith('[preview] open') && opened.push(m.text()))
  await expect(page.getByRole('region', { name: 'In flight' })).toBeVisible()
  await page.keyboard.press('j')
  await expect(page.getByRole('button', { name: 'Which branch should the hotfix go on?', exact: true })).toBeFocused()
  await page.keyboard.press('j')
  await expect(page.getByRole('button', { name: 'Add the audit log migration', exact: true })).toBeFocused()
  await page.keyboard.press('w')
  await expect(page.getByRole('button', { name: 'Which branch should the hotfix go on?', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(() => opened).toEqual(['[preview] open branch'])
})

test('keeps the daily goal and sound across a visit', async ({ page }) => {
  await page.goto('/?reset')
  await page.getByRole('button', { name: /^Daily goal 250/ }).click()
  const goal = page.getByRole('spinbutton', { name: 'Daily goal' })
  await goal.fill('120')
  await goal.press('Enter')
  await page.getByRole('button', { name: 'Sound' }).click()
  await expect(page.getByRole('slider', { name: 'Sound volume' })).toBeVisible()
  // Hiding the view saves at once, as switching tabs in Orbit does.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.goto('/')
  await expect(page.getByRole('button', { name: /^Daily goal 120/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sound' })).toHaveAttribute('aria-pressed', 'true')
})

test('shows Home’s action as the session Mission Control sees', async ({ page }) => {
  await page.goto('/?reset&kind=action')
  await expect(page.getByRole('heading', { name: 'Speed up the search index' })).toBeVisible()
  await expect(page.getByText('2 side sessions, 1 waiting on you: Check the flaky test')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open session' })).toBeVisible()
})
