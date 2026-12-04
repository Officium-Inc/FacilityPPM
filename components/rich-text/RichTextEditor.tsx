'use client'

import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { Bold, Heading2, Heading3, ImagePlus, Italic, Link2, List, ListOrdered, Redo2, Underline, Undo2 } from 'lucide-react'
import { isSafeHref, type RichTextDoc } from '@/lib/rich-text/schema'
import { cn } from '@/lib/utils'

/**
 * The announcement editor (Tiptap). Loaded only on the Admin Portal editor page, through next/dynamic. It
 * produces Tiptap JSON; the server keeps only what lib/rich-text/schema.ts allows.
 */

interface Props {
  value: RichTextDoc
  onChange: (doc: RichTextDoc) => void
  /** Uploads an image and resolves to its URL (or null when the upload failed). */
  onUploadImage?: (file: File) => Promise<string | null>
  disabled?: boolean
  placeholder?: string
  labelledBy?: string
}

function ToolbarButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        'rounded-md p-1.5 text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40',
        active && 'bg-green-50 text-green-700'
      )}
    >
      {children}
    </button>
  )
}

function Toolbar({ editor, onImage, uploading, disabled }: { editor: Editor; onImage?: () => void; uploading: boolean; disabled?: boolean }) {
  const [, setTick] = useState(0)
  // Re-render on selection changes so the active states follow the cursor
  useEffect(() => {
    const update = () => setTick((tick) => tick + 1)
    editor.on('selectionUpdate', update)
    editor.on('transaction', update)
    return () => {
      editor.off('selectionUpdate', update)
      editor.off('transaction', update)
    }
  }, [editor])

  function setLink() {
    const previous = editor.getAttributes('link').href as string | undefined
    const input = window.prompt('Link address (https://… or mailto:…). Leave empty to remove the link.', previous ?? 'https://')
    if (input === null) return
    const href = input.trim()
    if (!href) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      return
    }
    if (!isSafeHref(href)) {
      window.alert('Enter a web address starting with https:// or http://, or an email link starting with mailto:.')
      return
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
  }

  const off = disabled || !editor.isEditable
  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-gray-200 bg-gray-50 px-2 py-1.5" role="toolbar" aria-label="Formatting">
      <ToolbarButton label="Bold" active={editor.isActive('bold')} disabled={off} onClick={() => editor.chain().focus().toggleBold().run()}>
        <Bold className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Italic" active={editor.isActive('italic')} disabled={off} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Italic className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Underline" active={editor.isActive('underline')} disabled={off} onClick={() => editor.chain().focus().toggleUnderline().run()}>
        <Underline className="h-4 w-4" />
      </ToolbarButton>
      <span className="mx-1 h-5 w-px bg-gray-200" aria-hidden="true" />
      <ToolbarButton label="Heading" active={editor.isActive('heading', { level: 2 })} disabled={off} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
        <Heading2 className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Subheading" active={editor.isActive('heading', { level: 3 })} disabled={off} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>
        <Heading3 className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Bulleted list" active={editor.isActive('bulletList')} disabled={off} onClick={() => editor.chain().focus().toggleBulletList().run()}>
        <List className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Numbered list" active={editor.isActive('orderedList')} disabled={off} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
        <ListOrdered className="h-4 w-4" />
      </ToolbarButton>
      <span className="mx-1 h-5 w-px bg-gray-200" aria-hidden="true" />
      <ToolbarButton label="Link" active={editor.isActive('link')} disabled={off} onClick={setLink}>
        <Link2 className="h-4 w-4" />
      </ToolbarButton>
      {onImage && (
        <ToolbarButton label={uploading ? 'Uploading image…' : 'Image'} disabled={off || uploading} onClick={onImage}>
          <ImagePlus className="h-4 w-4" />
        </ToolbarButton>
      )}
      <span className="mx-1 h-5 w-px bg-gray-200" aria-hidden="true" />
      <ToolbarButton label="Undo" disabled={off || !editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}>
        <Undo2 className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Redo" disabled={off || !editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}>
        <Redo2 className="h-4 w-4" />
      </ToolbarButton>
    </div>
  )
}

export default function RichTextEditor({ value, onChange, onUploadImage, disabled, placeholder, labelledBy }: Props) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const editor = useEditor({
    immediatelyRender: false,
    editable: !disabled,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        blockquote: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'], defaultProtocol: 'https' },
      }),
      Image.configure({ inline: false, allowBase64: false }),
    ],
    content: value,
    editorProps: {
      attributes: {
        class: 'min-h-[14rem] px-4 py-3 text-sm leading-relaxed text-gray-800 focus:outline-none prose-editor',
        ...(labelledBy ? { 'aria-labelledby': labelledBy } : {}),
        role: 'textbox',
        'aria-multiline': 'true',
        ...(placeholder ? { 'data-placeholder': placeholder } : {}),
      },
    },
    onUpdate: ({ editor: current }) => onChangeRef.current(current.getJSON() as RichTextDoc),
  })

  useEffect(() => {
    editor?.setEditable(!disabled)
  }, [editor, disabled])

  async function insertImage(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !editor || !onUploadImage) return
    setUploading(true)
    const url = await onUploadImage(file)
    setUploading(false)
    if (url) editor.chain().focus().setImage({ src: url, alt: file.name.replace(/\.[^.]+$/, '') }).run()
  }

  return (
    <div className={cn('overflow-hidden rounded-lg border border-gray-300 bg-white focus-within:ring-2 focus-within:ring-green-500', disabled && 'opacity-70')}>
      {editor ? (
        <Toolbar editor={editor} onImage={onUploadImage ? () => fileInput.current?.click() : undefined} uploading={uploading} disabled={disabled} />
      ) : (
        <div className="h-10 border-b border-gray-200 bg-gray-50" aria-hidden="true" />
      )}
      <EditorContent editor={editor} className="rich-text-editor" />
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" className="hidden" onChange={insertImage} />
    </div>
  )
}
