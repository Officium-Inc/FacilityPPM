import { cn } from '@/lib/utils'

/** Determinate progress for one upload (fraction 0–1), with an accessible label. */
export default function UploadProgress({ fraction, label, className }: { fraction: number; label: string; className?: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, fraction)) * 100)
  return (
    <div className={cn('w-full', className)}>
      <div className="mb-1 flex items-center justify-between gap-2 text-xs text-gray-500">
        <span className="truncate">{label}</span>
        <span className="shrink-0 tabular-nums">{percent}%</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100"
      >
        <div className="h-full rounded-full bg-green-600 transition-[width] duration-200 ease-out" style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}
