import { cn } from '@/lib/utils'

/** A grey placeholder block that pulses while content loads (decorative: hidden from screen readers). */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('animate-pulse rounded-md bg-gray-200/80 motion-reduce:animate-none', className)} />
}

/** Lines of text; the last one is shorter. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('space-y-2', className)}>
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} className={cn('h-3', index === lines - 1 && lines > 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  )
}

/** A card with a heading and a few lines, like the app's white `rounded-xl` cards. */
export function SkeletonCard({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('rounded-xl border border-gray-200 bg-white p-5', className)}>
      <Skeleton className="h-4 w-1/3" />
      <SkeletonText lines={lines} className="mt-4" />
    </div>
  )
}

/** Stat cards in a responsive grid. */
export function SkeletonStatGrid({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4', className)}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="rounded-xl border border-gray-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-8 rounded-lg" />
          </div>
          <Skeleton className="mt-4 h-7 w-16" />
        </div>
      ))}
    </div>
  )
}

/** A table inside a card: header row and `rows` body rows. */
export function SkeletonTable({ rows = 6, columns = 5, className }: { rows?: number; columns?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('overflow-hidden rounded-xl border border-gray-200 bg-white', className)}>
      <div className="flex gap-6 border-b border-gray-100 bg-gray-50 px-5 py-3">
        {Array.from({ length: columns }, (_, index) => (
          <Skeleton key={index} className="h-3 flex-1" />
        ))}
      </div>
      <div className="divide-y divide-gray-100">
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className="flex items-center gap-6 px-5 py-4">
            {Array.from({ length: columns }, (_, column) => (
              <Skeleton key={column} className={cn('h-3 flex-1', column === 0 && 'max-w-[8rem]')} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
