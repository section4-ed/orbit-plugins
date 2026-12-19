import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

// Descriptions are reference material. Only the separately verified chip can navigate.
export function IssueMarkdown({ body }: { body: string }) {
  return (
    <div className="issue-markdown">
      <Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
        a: ({ children }) => <span>{children}</span>,
        img: ({ alt }) => <span>{alt}</span>,
      }}>{body}</Markdown>
    </div>
  )
}
