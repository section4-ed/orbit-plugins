/** Position relative to the usable viewport below a sticky project header. */
export type Anchor = { projectId: string, issueId?: string | undefined, ref?: string | undefined, related?: true, insideIssue?: true, offset: number, top: number }

export function readAnchor(raw: unknown): Anchor | null {
  if (!raw || typeof raw !== 'object') return null
  const { projectId, issueId, ref, related, insideIssue, offset, top } = raw as Record<string, unknown>
  if (typeof projectId !== 'string' || !projectId || typeof offset !== 'number' || !Number.isFinite(offset)
    || typeof top !== 'number' || !Number.isFinite(top) || top < 0) return null
  return { projectId, offset, top, ...(typeof issueId === 'string' && { issueId }),
    ...(typeof ref === 'string' && { ref }), ...(related === true && { related }), ...(insideIssue === true && { insideIssue }) }
}

export const sessionNavigationSelector = '[data-session-ref]'

function sessionCard(element: HTMLElement) {
  return element.closest<HTMLElement>('[data-card-ref]') ?? element
}

export function findSessionNavigation(root: HTMLElement, anchor: Anchor): HTMLElement | undefined {
  if (!anchor.ref) return
  const actions = Array.from(root.querySelectorAll<HTMLElement>(sessionNavigationSelector))
    .filter(node => node.dataset.sessionRef === anchor.ref && node.hasAttribute('data-related-reference') === !!anchor.related)
  return actions.find(node => node.closest<HTMLElement>('[data-project-id]')?.dataset.projectId === anchor.projectId
    && node.closest<HTMLElement>('[data-issue-id]')?.dataset.issueId === anchor.issueId)
    ?? (!anchor.related && actions.length === 1 ? actions[0] : undefined)
}

function headerHeight(section: Element) {
  return section.querySelector('[data-project-heading]')?.getBoundingClientRect().height ?? 0
}

export function captureAnchor(root: HTMLElement, selected?: HTMLElement): Anchor | null {
  const viewport = root.getBoundingClientRect()
  const start = viewport.top + root.clientTop
  const project = selected?.closest<HTMLElement>('[data-project-id]') ??
    Array.from(root.querySelectorAll<HTMLElement>('[data-project-id]')).find(node => node.getBoundingClientRect().bottom > start)
  if (!project) return null
  const projectId = project.dataset.projectId!
  const top = root.scrollTop
  const y = project.getBoundingClientRect().top
  const line = start + headerHeight(project)
  const row = selected ?? (y < start && Array.from(project.querySelectorAll<HTMLElement>('[data-issue-row], ' + sessionNavigationSelector))
    .find(node => {
      const rect = sessionCard(node).getBoundingClientRect()
      return rect.height && rect.bottom > line && rect.top < viewport.bottom
    }))
  // A long description can fill the viewport after its title has scrolled away.
  if (!selected && y < start && (!row || sessionCard(row).getBoundingClientRect().top > line)) {
    const issue = Array.from(project.querySelectorAll<HTMLElement>('[data-issue-id]')).find(node => {
      const rect = node.getBoundingClientRect()
      return rect.top < line && rect.bottom > line
    })
    if (issue) return { projectId, top, issueId: issue.dataset.issueId, insideIssue: true,
      offset: line - issue.getBoundingClientRect().top }
  }
  if (!row) return { projectId, top, offset: start - y }
  return {
    projectId, top, ref: row.dataset.sessionRef,
    issueId: row.closest<HTMLElement>('[data-issue-id]')?.dataset.issueId,
    ...(row.hasAttribute('data-related-reference') && { related: true }),
    offset: line - sessionCard(row).getBoundingClientRect().top,
  }
}

/** Opaque session references never go into a selector. Returns whether the exact row is ready. */
export function restoreAnchor(root: HTMLElement, anchor: Anchor): boolean {
  const project = Array.from(root.querySelectorAll<HTMLElement>('[data-project-id]'))
    .find(node => node.dataset.projectId === anchor.projectId)
  const issueScope = anchor.related ? project : root
  const issue = anchor.issueId && Array.from(issueScope?.querySelectorAll<HTMLElement>('[data-issue-id]') ?? [])
    .find(node => node.dataset.issueId === anchor.issueId)
  const issueRow = issue && (anchor.insideIssue ? issue : issue.querySelector<HTMLElement>('[data-issue-row]'))
  const action = findSessionNavigation(root, anchor)
  const card = action && sessionCard(action)
  const row = card || issueRow
  const target = row || project
  if (!target) {
    root.scrollTop = anchor.top
    return false
  }
  const rect = target.getBoundingClientRect()
  const exact = anchor.ref ? !!card : anchor.issueId ? !!issueRow : !!project
  const section = row && row.closest('[data-project-id]')
  const sticky = section ? headerHeight(section) : 0
  const offset = exact ? Math.min(anchor.offset, Math.max(0, rect.height - 1)) : 0
  root.scrollTop = Math.max(0, root.scrollTop + rect.top - root.getBoundingClientRect().top - root.clientTop - sticky + offset)
  return exact
}
