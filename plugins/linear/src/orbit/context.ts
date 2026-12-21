import { isIssueKey, isRecord, isUuid, parseDescription, parseExactIssueMatch, parseProjectBrief } from '../data/parse'
import { issueFields, LinearReadError, loadProject, type Reader } from '../data/reader'

const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
function bounded(value: string, limit = 30000) {
  return value.length > limit ? value.slice(0,limit) + '\n[truncated]' : value
}

async function optional<T>(load: () => Promise<T>) {
  try { return await load() }
  catch (error) {
    if (!(error instanceof LinearReadError) || !['missing','transient'].includes(error.kind)) throw error
    return null
  }
}

export async function projectContext(reader: Reader, projectId: string, signal: AbortSignal) {
  const read = (includeMilestones: boolean) => reader.read({operation:'get_project', args:{query:projectId, includeMilestones}}, signal)
  const raw = await optional(() => read(true)) ?? await read(false)
  const brief = parseProjectBrief(raw, projectId, reader.identity)
  const title = brief.project.key + ' · ' + brief.project.name
  const milestones = isRecord(raw) && Array.isArray(raw.milestones) ? raw.milestones.filter(isRecord).map(m =>
    [text(m.name), text(m.targetDate), text(m.progress)].filter(Boolean).join(' · ')) : ['Unavailable']
  const tree = await loadProject(reader, projectId, signal)
  const issues = [...tree.byId.values()].map(({issue}) =>
    [issue.key, issue.title, issue.status, issue.parent && 'Parent ' + issue.parent].filter(Boolean).join(' · '))
  const context = ['Linear project', title, brief.status, brief.url, bounded(brief.description,12000),
    'Milestones', ...milestones, 'Issues', ...issues].filter(Boolean).join('\n')
  return {title:bounded(title,480), context:bounded(context), primary:null, directProjectId:projectId}
}

export async function issueContext(reader: Reader, projectId: string, id: string, signal: AbortSignal) {
  const fields = [...issueFields, 'description', 'project', 'relations', 'attachments']
  const raw = await reader.read({operation:'get_issue', args:{id,fields}}, signal)
  const issue = parseExactIssueMatch(raw,id,reader.identity)
  if (!issue || !isRecord(raw) || issue.projectId !== projectId) throw new Error('The issue moved or is unavailable. Refresh the Linear tab.')
  const title = issue.key + ' · ' + issue.title
  const lines = ['Linear issue', title, issue.status, issue.url, text(raw.project), bounded(parseDescription(raw),12000)]
  const visited = new Set([issue.id, issue.key])
  let parent = raw.parentId
  for (let depth = 0; parent && depth < 10; depth++) {
    if (!(isUuid(parent) || isIssueKey(parent)) || visited.has(parent)) break
    const args = {id:parent,fields:[...issueFields,'description']}
    const row = await optional(() => reader.read({operation:'get_issue',args}, signal))
    if (!row || !isRecord(row)) { lines.push('Parent unavailable'); break }
    const item = parseExactIssueMatch(row,parent,reader.identity)
    if (!item || visited.has(item.id)) break
    visited.add(item.id)
    visited.add(item.key)
    lines.push('Parent ' + item.key + ' · ' + item.title)
    if (!depth) lines.push(bounded(parseDescription(row),3000))
    parent = row.parentId
  }
  const blockers = isRecord(raw.relations) && Array.isArray(raw.relations.blockedBy)
    ? raw.relations.blockedBy
    : Array.isArray(raw.relations) ? raw.relations.flatMap(relation =>
      isRecord(relation) && relation.type === 'blockedBy' && isRecord(relation.relatedIssue)
        ? [{ id: relation.relatedIssue.identifier, title: relation.relatedIssue.title }] : []) : null
  if (!blockers) lines.push('Blocker information unavailable.')
  else for (const row of blockers.filter(isRecord)) {
    if (isIssueKey(row.id)) lines.push('Blocked by ' + row.id + ' · ' + text(row.title))
  }
  if (Array.isArray(raw.attachments)) {
    for (const item of raw.attachments.filter(isRecord)) {
      const url = text(item.url)
      if (/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+\/?$/.test(url)) lines.push(url)
    }
  }
  const page = await optional(() => reader.read({operation:'list_comments', args:{issueId:id, orderBy:'createdAt', limit:6}}, signal))
  if (isRecord(page) && Array.isArray(page.comments)) {
    const comments = page.comments.filter(isRecord).filter(row => Number.isFinite(Date.parse(text(row.createdAt))))
      .sort((a,b) => Date.parse(text(b.createdAt)) - Date.parse(text(a.createdAt)))
    for (const row of comments.slice(0,5)) {
      const author = isRecord(row.author) ? row.author.name : row.author
      lines.push([text(row.createdAt), text(author), bounded(text(row.body),1800)].join(' · '))
    }
    if (comments.length > 5 || page.hasNextPage) lines.push('Older comments omitted.')
  } else lines.push('Comments unavailable.')
  return {title:bounded(title,480), context:bounded(lines.filter(Boolean).join('\n')), primary:id, directProjectId:null}
}
