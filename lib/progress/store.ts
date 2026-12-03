/**
 * State of the top progress bar (client-safe, no React).
 *
 * Navigations and operations register tasks. The bar shows while any task runs. Determinate tasks report a
 * fraction (0–1), and the bar shows their average while no indeterminate task runs. Every task ends on its own
 * after a safety timeout, so a missed `done()` cannot leave the bar stuck.
 */

export type ProgressKind = 'nav' | 'op'

export interface ProgressSnapshot {
  active: boolean
  /** 0–1 when every running task is determinate; null while any task is indeterminate (or nothing runs). */
  fraction: number | null
}

export interface ProgressTask {
  /** Reports progress (0–1) of a determinate task; ignored for indeterminate tasks. */
  set(fraction: number): void
  /** Ends the task. Safe to call more than once. */
  done(): void
}

export interface ProgressStore {
  begin(kind: ProgressKind, options?: { determinate?: boolean }): ProgressTask
  /** Starts the navigation task, or restarts its timeout when one already runs (one navigation at a time). */
  navStart(): void
  /** Ends the navigation task, if any. */
  navDone(): void
  subscribe(listener: () => void): () => void
  getSnapshot(): ProgressSnapshot
  getServerSnapshot(): ProgressSnapshot
}

export const DEFAULT_PROGRESS_TIMEOUTS: Record<ProgressKind, number> = { nav: 10_000, op: 60_000 }

const IDLE: ProgressSnapshot = Object.freeze({ active: false, fraction: null })
const INDETERMINATE: ProgressSnapshot = Object.freeze({ active: true, fraction: null })

interface Task {
  fraction: number | null
  timer: ReturnType<typeof setTimeout> | null
}

function clampFraction(value: number) {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

export function createProgressStore(timeouts: Record<ProgressKind, number> = DEFAULT_PROGRESS_TIMEOUTS): ProgressStore {
  const tasks = new Map<number, Task>()
  const listeners = new Set<() => void>()
  let nextId = 1
  let navTaskId: number | null = null
  let snapshot: ProgressSnapshot = IDLE

  function compute(): ProgressSnapshot {
    if (tasks.size === 0) return IDLE
    let sum = 0
    for (const task of tasks.values()) {
      if (task.fraction === null) return INDETERMINATE
      sum += task.fraction
    }
    return { active: true, fraction: sum / tasks.size }
  }

  function emit() {
    const next = compute()
    // Keep the snapshot stable when nothing visible changed (useSyncExternalStore compares by reference)
    if (next.active === snapshot.active && next.fraction === snapshot.fraction) return
    snapshot = next
    for (const listener of [...listeners]) listener()
  }

  function startTimer(id: number, kind: ProgressKind) {
    const ms = timeouts[kind]
    return ms > 0 ? setTimeout(() => finish(id), ms) : null
  }

  function finish(id: number) {
    const task = tasks.get(id)
    if (!task) return
    if (task.timer) clearTimeout(task.timer)
    tasks.delete(id)
    if (navTaskId === id) navTaskId = null
    emit()
  }

  function begin(kind: ProgressKind, options: { determinate?: boolean } = {}): ProgressTask {
    const id = nextId++
    tasks.set(id, { fraction: options.determinate ? 0 : null, timer: startTimer(id, kind) })
    emit()
    return {
      set(fraction: number) {
        const task = tasks.get(id)
        if (!task || task.fraction === null) return
        task.fraction = clampFraction(fraction)
        emit()
      },
      done() {
        finish(id)
      },
    }
  }

  return {
    begin,
    navStart() {
      const current = navTaskId === null ? undefined : tasks.get(navTaskId)
      if (current && navTaskId !== null) {
        if (current.timer) clearTimeout(current.timer)
        current.timer = startTimer(navTaskId, 'nav')
        return
      }
      const id = nextId++
      navTaskId = id
      tasks.set(id, { fraction: null, timer: startTimer(id, 'nav') })
      emit()
    },
    navDone() {
      if (navTaskId !== null) finish(navTaskId)
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    getServerSnapshot: () => IDLE,
  }
}

/** The app-wide store used by the top progress bar. */
export const progress = createProgressStore()
