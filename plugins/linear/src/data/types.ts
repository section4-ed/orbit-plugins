/** The workspace and account are verified together. A verified workspace may have no usable URL. */
export type Identity = {
  workspaceId: string
  userId: string
  workspaceSlug: string | null
}

export type Page<T> = { rows: T[]; nextCursor: string | null }

type Fields = { fields: readonly string[] }
type Listed = Fields & { includeArchived: false; cursor?: string }

export type ReadRequest =
  | { operation: 'get_workspace'; args: Record<string, never> }
  | { operation: 'get_user'; args: { query: 'me' } }
  | { operation: 'list_projects'; args: Listed & { query?: string } }
  | { operation: 'get_project'; args: { query: string; includeMilestones: boolean } }
  | { operation: 'list_issues'; args: Listed & ({ project: string } | { assignee: 'me'; limit: 250 } | { query: string }) }
  | { operation: 'get_issue'; args: Fields & { id: string } }
  | { operation: 'list_comments'; args: { issueId: string; orderBy: 'createdAt'; limit: 6; cursor?: string } }

/** IDs are stable UUIDs. Keys are the identifiers Linear displays. */
export type Project = { id: string; key: string; name: string; mine?: boolean }

export type Catalog = { identity: Identity; projects: Project[]; assignmentsAvailable?: boolean }

export type StatusType = 'triage' | 'backlog' | 'unstarted' | 'started' | 'completed' | 'canceled'

export type Issue = {
  id: string
  key: string
  title: string
  projectId: string
  /** Linear may return the parent as a display key or a UUID. */
  parent: string | null
  url?: string
  status: string
  statusType: StatusType | null
}

export type IssueMatch = Pick<Issue, 'id' | 'key' | 'title' | 'url' | 'statusType'> & {
  projectId: string | null
  status?: string
}
