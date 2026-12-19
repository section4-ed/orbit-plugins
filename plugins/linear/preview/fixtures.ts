import { parseCatalogProject, parseExactIssueMatch } from '../src/data/parse'
import type { Identity, IssueMatch, Project, StatusType } from '../src/data/types'

const uuid = (n: number) => `2c61bc36-76f2-4fa6-a665-${String(n).padStart(12, '0')}`

export const sampleIdentity: Identity = { workspaceId: uuid(1), userId: uuid(2), workspaceSlug: 'orbit-sample' }
export const switchedIdentity: Identity = { workspaceId: uuid(3), userId: uuid(4), workspaceSlug: 'orbit-sample-studio' }

export const sampleProjectIds = {
  reporting: uuid(101),
  developer: uuid(102),
  mobile: uuid(103),
  empty: uuid(104),
}
export const sampleIssueIds = {
  reportingPipeline: uuid(201),
  migrateEndpoints: uuid(202),
  followUp: uuid(203),
  longKey: uuid(204),
  otherTen: uuid(205),
  projectless: uuid(206),
  delayed: uuid(207),
  onboardingChecklist: uuid(208),
}

export type SampleProjectRow = {
  id: string
  uuid: string
  name: string
  lead: { id: string } | null
  members: readonly { id: string }[]
  status: { name: string }
  description: string
  url: string
}

export type SampleIssueRow = {
  id: string
  uuid: string
  title: string
  projectId: string | null
  parentId: string | null
  url: string | null
  status: string
  statusType: StatusType
  archivedAt: null
  description: string | null
  relations: unknown[]
  attachments: unknown[]
}

export type SampleAccount = {
  name: string
  identity: Identity
  projects: readonly SampleProjectRow[]
  issues: readonly SampleIssueRow[]
  assigned: readonly string[]
}

const project = (identity: Identity, id: string, position: number, name: string): SampleProjectRow => ({
  id: `P-SAMPLE-${position}`,
  uuid: id,
  name,
  lead: null,
  members: [],
  status: { name: 'In progress' },
  description: `Coordinate the work planned for ${name.toLowerCase()}.`,
  url: `https://linear.app/${identity.workspaceSlug}/project/${name.toLowerCase().replaceAll(' ', '-')}`,
})

function issue(
  identity: Identity, id: string, key: string, title: string, projectId: string | null,
  overrides: Partial<SampleIssueRow> = {},
): SampleIssueRow {
  return {
    uuid: id, id: key, title, projectId, parentId: null,
    url: `https://linear.app/${identity.workspaceSlug}/issue/${key}`,
    status: 'Todo', statusType: 'unstarted', archivedAt: null, description: null,
    relations: [], attachments: [],
    ...overrides,
  }
}

const reporting = sampleProjectIds.reporting
const developer = sampleProjectIds.developer
const mobile = sampleProjectIds.mobile

const primaryProjects = [
  { ...project(sampleIdentity, reporting, 1, 'Reporting infrastructure'), lead: { id: sampleIdentity.userId } },
  project(sampleIdentity, developer, 2, 'Developer experience'),
  project(sampleIdentity, mobile, 3, 'Mobile onboarding'),
  { ...project(sampleIdentity, sampleProjectIds.empty, 4, 'Empty project'), members: [{ id: sampleIdentity.userId }] },
] as const

const migrateDescription = `## Rollout

Move the reporting endpoints to the versioned API. Keep dashboard totals consistent during the migration.

- Compare daily and weekly aggregates against the existing endpoints.
- Run the compatibility checks for \`GET /v2/reports\`.
- Record the results in the review before changing the default.

## Acceptance criteria

| Check | Expected result |
| --- | --- |
| Daily summary | Totals reconcile with the existing API |
| Export jobs | Older clients can still download completed exports |

> Start with a single sample dashboard and verify its totals before broadening the test.`

const baseIssues = [
  issue(sampleIdentity, sampleIssueIds.reportingPipeline, 'ENG-8', 'Reporting pipeline', reporting, {
    status: 'In progress', statusType: 'started', description: 'Consolidate report scheduling, backfills and data quality checks.',
  }),
  issue(sampleIdentity, sampleIssueIds.migrateEndpoints, 'ENG-10', 'Migrate endpoints', reporting, {
    parentId: 'ENG-8', status: 'Ready for review', statusType: 'started', description: migrateDescription,
  }),
  issue(sampleIdentity, sampleIssueIds.followUp, 'ENG-42', 'Remove compatibility logging after migration', reporting),
  issue(sampleIdentity, sampleIssueIds.longKey, 'DATAINFRASTRUCTURE-1048576', 'Verify the regional export fallback', reporting, {
    parentId: sampleIssueIds.reportingPipeline, url: null,
  }),
  issue(sampleIdentity, sampleIssueIds.otherTen, 'DES-10', 'Review the preview environment setup', developer),
  issue(sampleIdentity, sampleIssueIds.projectless, 'ENG-73', 'Investigate intermittent export warnings', null),
  issue(sampleIdentity, sampleIssueIds.onboardingChecklist, 'MOB-12', 'Polish the first-run checklist', mobile, {
    status: 'In progress', statusType: 'started',
  }),
]

const reportingTitles = [
  'Inventory scheduled dashboard exports',
  'Set a timeout for warehouse retries',
  'Document the backfill procedure',
  'Track report freshness by region',
  'Review the retention policy for export bundles',
  'Queue incremental rebuilds',
  'Add error summaries to email exports',
  'Compare event and warehouse timestamps',
  'Update the dashboard rollup contract',
  'Retire the old nightly report job',
  'Validate timezone handling in the monthly digest',
  'Reconcile fields in the report schema',
  'Test the fallback for a paused data source',
  'Add export completion metrics',
  'Review read-replica capacity',
  'Improve the stalled-report alert',
  'Check retry behavior in the import service',
  'Publish the reporting maintenance calendar',
]
const developerTitles = [
  'Refresh the workstation setup guide',
  'Make local seeds reproducible',
  'Update the preview build cache',
  'Document the sample test accounts',
  'Show actionable errors in the local runner',
  'Pin the package manager in starter projects',
]

const reportingReliability = uuid(299)
const developerPreview = uuid(399)
const completed = { status: 'Done', statusType: 'completed' } as const

export const sampleDelayedIssue = issue(sampleIdentity, sampleIssueIds.delayed, 'ENG-9', 'Check baseline export totals', reporting, {
  parentId: sampleIssueIds.reportingPipeline,
})

export const sampleAccount: SampleAccount = {
  name: 'Sample workspace',
  identity: sampleIdentity,
  projects: primaryProjects,
  issues: [
    ...baseIssues,
    issue(sampleIdentity, reportingReliability, 'ENG-11', 'Improve reporting reliability', reporting),
    issue(sampleIdentity, developerPreview, 'DES-8', 'Standardize preview environments', developer),
    ...reportingTitles.map((title, i) => issue(sampleIdentity, uuid(300 + i), `ENG-${i + 12}`, title, reporting, {
      parentId: reportingReliability, ...(i % 3 === 0 && completed),
    })),
    ...developerTitles.map((title, i) => issue(sampleIdentity, uuid(400 + i), `DES-${i + 11}`, title, developer, {
      parentId: developerPreview, ...(i < 3 && completed),
    })),
  ],
  assigned: [sampleIssueIds.otherTen, sampleIssueIds.projectless],
}

const studioProjects = [
  { ...project(switchedIdentity, uuid(501), 11, 'Design system'), lead: { id: switchedIdentity.userId } },
  project(switchedIdentity, uuid(502), 12, 'Customer workshops'),
] as const

export const switchedAccount: SampleAccount = {
  name: 'Sample studio',
  identity: switchedIdentity,
  projects: studioProjects,
  issues: [
    issue(switchedIdentity, uuid(601), 'STUDIO-3', 'Audit typography tokens', studioProjects[0].uuid),
    issue(switchedIdentity, uuid(602), 'STUDIO-4', 'Prepare accessibility workshop materials', studioProjects[1].uuid),
  ],
  assigned: [],
}

function catalogProject(row: SampleProjectRow, account: SampleAccount): Project {
  const project = parseCatalogProject(row, account.identity.userId)
  const assigned = account.issues.some(issue => issue.projectId === row.uuid && account.assigned.includes(issue.uuid))
  return { ...project, mine: assigned || project.mine === true }
}

export const sampleProjects = [
  catalogProject(primaryProjects[0], sampleAccount),
  catalogProject(primaryProjects[1], sampleAccount),
  catalogProject(primaryProjects[2], sampleAccount),
  catalogProject(primaryProjects[3], sampleAccount),
] as const
export const switchedProjects = [
  catalogProject(studioProjects[0], switchedAccount),
  catalogProject(studioProjects[1], switchedAccount),
] as const
export const sampleIssues: readonly IssueMatch[] = sampleAccount.issues
  .map(row => parseExactIssueMatch(row, row.uuid, sampleIdentity))
  .filter(row => row !== null)
