import { cn } from '@/lib/utils'
import { Skeleton, SkeletonCard, SkeletonStatGrid, SkeletonTable, SkeletonText } from '@/components/ui/Skeleton'

/**
 * Page-level placeholders for `loading.tsx` files. They sit inside the layout (sidebar and top bar stay usable)
 * and mirror the shape of the page that is loading; the top progress bar is the main loading indicator.
 */

function PageStatus({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={cn('space-y-6', className)}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  )
}

function HeaderSkeleton({ action = false }: { action?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4" aria-hidden="true">
      <div className="space-y-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-3 w-64 max-w-full" />
      </div>
      {action && <Skeleton className="h-9 w-32 rounded-lg" />}
    </div>
  )
}

/** Dashboards: header, stat cards, a wide panel and a side column. */
export function DashboardSkeleton({ label = 'Loading dashboard…' }: { label?: string }) {
  return (
    <PageStatus label={label}>
      <HeaderSkeleton />
      <SkeletonStatGrid />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3" aria-hidden="true">
        <SkeletonTable rows={5} columns={4} className="xl:col-span-2" />
        <div className="space-y-6">
          <SkeletonCard lines={4} />
          <SkeletonCard lines={2} />
        </div>
      </div>
    </PageStatus>
  )
}

/** Lists: header with an action, a filter row and a table. */
export function ListSkeleton({ label = 'Loading…', columns = 6 }: { label?: string; columns?: number }) {
  return (
    <PageStatus label={label}>
      <HeaderSkeleton action />
      <div className="flex flex-wrap gap-3" aria-hidden="true">
        <Skeleton className="h-9 w-64 max-w-full rounded-lg" />
        <Skeleton className="h-9 w-28 rounded-lg" />
        <Skeleton className="h-9 w-28 rounded-lg" />
      </div>
      <SkeletonTable rows={8} columns={columns} />
    </PageStatus>
  )
}

/** One record: back link, title, main column and a side card. */
export function DetailSkeleton({ label = 'Loading details…' }: { label?: string }) {
  return (
    <PageStatus label={label}>
      <div className="space-y-3" aria-hidden="true">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-7 w-72 max-w-full" />
        <div className="flex gap-2">
          <Skeleton className="h-5 w-20 rounded-full" />
          <Skeleton className="h-5 w-24 rounded-full" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,47rem)_20rem]" aria-hidden="true">
        <div className="space-y-6">
          <SkeletonCard lines={5} />
          <SkeletonCard lines={3} />
        </div>
        <SkeletonCard lines={6} />
      </div>
    </PageStatus>
  )
}

/** Settings: centred header and a few sections. */
export function SettingsSkeleton({ label = 'Loading settings…' }: { label?: string }) {
  return (
    <PageStatus label={label} className="mx-auto max-w-4xl">
      <HeaderSkeleton />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white p-5">
            <Skeleton className="h-9 w-9 shrink-0 rounded-lg" />
            <div className="flex-1">
              <Skeleton className="h-4 w-1/2" />
              <SkeletonText lines={2} className="mt-3" />
            </div>
          </div>
        ))}
      </div>
    </PageStatus>
  )
}

/** Forms and editors: header and stacked fields. */
export function FormSkeleton({ label = 'Loading form…' }: { label?: string }) {
  return (
    <PageStatus label={label} className="mx-auto max-w-3xl">
      <HeaderSkeleton />
      <div className="space-y-5 rounded-xl border border-gray-200 bg-white p-6" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="space-y-2">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ))}
        <div className="flex justify-end">
          <Skeleton className="h-10 w-32 rounded-lg" />
        </div>
      </div>
    </PageStatus>
  )
}

/** A minimal full-page placeholder for pages outside the portals (sign-in, invitations, org portal entry). */
export function BlankPageSkeleton({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="min-h-dvh bg-gray-50">
      <span className="sr-only">{label}</span>
    </div>
  )
}

/** A full-screen editor (document forms): top bar, outline, the page, and the side panel. */
export function EditorSkeleton({ label = 'Loading the editor…' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="flex h-dvh flex-col bg-gray-100">
      <span className="sr-only">{label}</span>
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-4" aria-hidden="true">
        <Skeleton className="h-6 w-20" />
        <Skeleton className="h-5 w-48" />
        <div className="flex-1" />
        <Skeleton className="h-8 w-40 rounded-lg" />
        <div className="flex-1" />
        <Skeleton className="h-9 w-24 rounded-lg" />
      </div>
      <div className="flex min-h-0 flex-1" aria-hidden="true">
        <div className="hidden w-64 shrink-0 space-y-3 border-r border-gray-200 bg-white p-4 xl:block">
          <SkeletonText lines={6} />
        </div>
        <div className="flex flex-1 justify-center overflow-hidden px-8 py-8">
          <div className="w-full max-w-3xl space-y-4 rounded-sm bg-white p-14 shadow-md">
            <Skeleton className="mx-auto h-6 w-64" />
            <Skeleton className="mx-auto h-3 w-80 max-w-full" />
            <SkeletonText lines={8} className="pt-8" />
          </div>
        </div>
        <div className="hidden w-80 shrink-0 space-y-2 border-l border-gray-200 bg-white p-4 md:block">
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton key={index} className="h-9 w-full rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  )
}

/** The Tenant Portal Home: feed cards in the middle, overview cards on the right. */
export function FeedSkeleton({ label = 'Loading home…' }: { label?: string }) {
  return (
    <PageStatus label={label}>
      <HeaderSkeleton action />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[14rem_minmax(0,1fr)_20rem]" aria-hidden="true">
        <SkeletonCard lines={3} className="hidden xl:block" />
        <div className="space-y-4">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="rounded-xl border border-gray-200 bg-white p-5">
              <div className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3 w-40" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
              <Skeleton className="mt-4 h-4 w-2/3" />
              <SkeletonText lines={3} className="mt-3" />
            </div>
          ))}
        </div>
        <div className="space-y-4">
          <SkeletonCard lines={3} />
          <SkeletonCard lines={2} />
          <SkeletonCard lines={4} />
        </div>
      </div>
    </PageStatus>
  )
}
