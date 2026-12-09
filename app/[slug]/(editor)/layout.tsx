/**
 * Full-screen workspaces of the Admin Portal (no sidebar or top bar), such as the document form editor. Each page
 * guards itself with requirePage(); this layout only gives them the whole window.
 */
export default function EditorLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex h-dvh flex-col overflow-hidden bg-gray-100">{children}</div>
}
