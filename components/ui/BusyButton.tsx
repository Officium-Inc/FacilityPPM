'use client'

import { forwardRef } from 'react'
import { cn } from '@/lib/utils'
import Spinner from './Spinner'

interface BusyButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** While true the button is disabled, shows a spinner and `busyLabel` (prevents double submissions). */
  busy?: boolean
  busyLabel?: React.ReactNode
}

/** A button that disables itself and shows a spinner while its action runs. */
const BusyButton = forwardRef<HTMLButtonElement, BusyButtonProps>(function BusyButton(
  { busy = false, busyLabel, disabled, className, children, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cn('inline-flex items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-60', className)}
      {...props}
    >
      {busy && <Spinner className="h-3.5 w-3.5" />}
      {busy && busyLabel ? busyLabel : children}
    </button>
  )
})

export default BusyButton
