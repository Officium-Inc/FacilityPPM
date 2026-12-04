import { Fragment } from 'react'
import { isSafeHref, type RichTextBlock, type RichTextDoc, type RichTextInline, type RichTextList } from '@/lib/rich-text/schema'
import { cn } from '@/lib/utils'

/**
 * Renders announcement rich text (lib/rich-text/schema.ts) with React elements only — no HTML strings, so
 * nothing in the content can run as markup. Links open in a new tab; images come through the file route.
 */

function Inline({ content }: { content?: RichTextInline[] }) {
  return (
    <>
      {(content ?? []).map((node, index) => {
        if (node.type === 'hardBreak') return <br key={index} />
        let element: React.ReactNode = node.text
        for (const mark of node.marks ?? []) {
          if (mark.type === 'bold') element = <strong>{element}</strong>
          else if (mark.type === 'italic') element = <em>{element}</em>
          else if (mark.type === 'underline') element = <u>{element}</u>
          else if (mark.type === 'link' && isSafeHref(mark.attrs?.href)) {
            element = (
              <a href={mark.attrs?.href} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-green-700 underline underline-offset-2 hover:text-green-800">
                {element}
              </a>
            )
          }
        }
        return <Fragment key={index}>{element}</Fragment>
      })}
    </>
  )
}

function List({ list }: { list: RichTextList }) {
  const items = list.content.map((item, index) => (
    <li key={index} className="pl-1">
      {item.content.map((child, childIndex) =>
        child.type === 'paragraph' ? (
          <p key={childIndex}>
            <Inline content={child.content} />
          </p>
        ) : (
          <List key={childIndex} list={child} />
        )
      )}
    </li>
  ))
  return list.type === 'orderedList' ? (
    <ol start={list.attrs?.start} className="ml-5 list-decimal space-y-1">{items}</ol>
  ) : (
    <ul className="ml-5 list-disc space-y-1">{items}</ul>
  )
}

function Block({ block }: { block: RichTextBlock }) {
  switch (block.type) {
    case 'paragraph':
      return block.content?.length ? (
        <p>
          <Inline content={block.content} />
        </p>
      ) : (
        <p aria-hidden="true">&nbsp;</p>
      )
    case 'heading':
      return block.attrs.level === 2 ? (
        <h3 className="text-base font-semibold text-gray-900">
          <Inline content={block.content} />
        </h3>
      ) : (
        <h4 className="text-sm font-semibold text-gray-900">
          <Inline content={block.content} />
        </h4>
      )
    case 'bulletList':
    case 'orderedList':
      return <List list={block} />
    case 'image':
      // Images are private files served by /api/files; next/image cannot optimize them
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={block.attrs.src} alt={block.attrs.alt ?? ''} loading="lazy" className="max-h-[32rem] w-auto max-w-full rounded-lg border border-gray-100" />
  }
}

export default function RichTextView({ doc, className }: { doc: RichTextDoc; className?: string }) {
  return (
    <div className={cn('space-y-3 break-words text-sm leading-relaxed text-gray-800', className)}>
      {doc.content.map((block, index) => (
        <Block key={index} block={block} />
      ))}
    </div>
  )
}
