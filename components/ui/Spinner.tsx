import { cn } from '@/lib/utils'

/** Small inline spinner for buttons and local loading states (decorative: pair it with a text label). */
export default function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none',
        className,
      )}
    />
  )
}
