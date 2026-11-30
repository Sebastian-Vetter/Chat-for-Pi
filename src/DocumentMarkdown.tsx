import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
export default function DocumentMarkdown({ content }: { content: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      components={{
        img: ({ alt }) => <span>[Image: {alt || 'image'} — external images are not loaded]</span>,
        a: ({ children, ...props }) => (
          <a {...props} target="_blank" rel="noreferrer">
            {children}
          </a>
        ),
      }}
    >
      {content}
    </Markdown>
  );
}
