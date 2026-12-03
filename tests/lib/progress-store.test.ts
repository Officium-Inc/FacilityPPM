import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProgressStore } from '@/lib/progress/store'

describe('progress store', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is idle until a task starts and idle again when it ends', () => {
    const store = createProgressStore()
    expect(store.getSnapshot()).toEqual({ active: false, fraction: null })
    const task = store.begin('op')
    expect(store.getSnapshot()).toEqual({ active: true, fraction: null })
    task.done()
    expect(store.getSnapshot()).toEqual({ active: false, fraction: null })
  })

  it('stays active while any of several tasks runs', () => {
    const store = createProgressStore()
    const a = store.begin('op')
    const b = store.begin('op')
    a.done()
    expect(store.getSnapshot().active).toBe(true)
    b.done()
    expect(store.getSnapshot().active).toBe(false)
  })

  it('ignores done() called twice', () => {
    const store = createProgressStore()
    const a = store.begin('op')
    const b = store.begin('op')
    a.done()
    a.done()
    expect(store.getSnapshot().active).toBe(true)
    b.done()
  })

  it('averages determinate tasks and turns indeterminate when any task is', () => {
    const store = createProgressStore()
    const a = store.begin('op', { determinate: true })
    const b = store.begin('op', { determinate: true })
    a.set(0.5)
    b.set(1)
    expect(store.getSnapshot()).toEqual({ active: true, fraction: 0.75 })
    const c = store.begin('op')
    expect(store.getSnapshot()).toEqual({ active: true, fraction: null })
    c.done()
    expect(store.getSnapshot().fraction).toBe(0.75)
  })

  it('clamps fractions and ignores set() on indeterminate tasks', () => {
    const store = createProgressStore()
    const a = store.begin('op', { determinate: true })
    a.set(4)
    expect(store.getSnapshot().fraction).toBe(1)
    a.set(Number.NaN)
    expect(store.getSnapshot().fraction).toBe(0)
    a.done()
    const b = store.begin('op')
    b.set(0.5)
    expect(store.getSnapshot().fraction).toBeNull()
  })

  it('keeps one navigation task and ends it with navDone()', () => {
    const store = createProgressStore()
    store.navStart()
    store.navStart()
    expect(store.getSnapshot().active).toBe(true)
    store.navDone()
    expect(store.getSnapshot().active).toBe(false)
    store.navDone() // no navigation running: nothing happens
    expect(store.getSnapshot().active).toBe(false)
  })

  it('ends tasks after their safety timeout', () => {
    const store = createProgressStore({ nav: 1_000, op: 5_000 })
    store.navStart()
    store.begin('op')
    vi.advanceTimersByTime(1_000)
    expect(store.getSnapshot().active).toBe(true) // the operation still runs
    vi.advanceTimersByTime(4_000)
    expect(store.getSnapshot().active).toBe(false)
  })

  it('restarts the navigation timeout when a navigation starts again', () => {
    const store = createProgressStore({ nav: 1_000, op: 5_000 })
    store.navStart()
    vi.advanceTimersByTime(800)
    store.navStart()
    vi.advanceTimersByTime(800)
    expect(store.getSnapshot().active).toBe(true)
    vi.advanceTimersByTime(200)
    expect(store.getSnapshot().active).toBe(false)
  })

  it('notifies listeners only when the snapshot changes and keeps it stable otherwise', () => {
    const store = createProgressStore()
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)
    const a = store.begin('op')
    const snapshot = store.getSnapshot()
    const b = store.begin('op') // still indeterminate and active: no change
    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot()).toBe(snapshot)
    a.done()
    b.done()
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
    store.begin('op')
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('is idle on the server', () => {
    const store = createProgressStore()
    store.begin('op')
    expect(store.getServerSnapshot()).toEqual({ active: false, fraction: null })
  })
})
