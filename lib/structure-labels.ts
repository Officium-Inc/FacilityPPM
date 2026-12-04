import type { UnitType } from '@/types'

/**
 * Floors and units (032, D39): unit kinds, the floor and unit label generators of the Floors & Units screen, the
 * location label shown on requests, and the rule that picks a request's unit. Pure and client-safe.
 */

export const UNIT_TYPES = ['suite', 'whole_floor', 'residence', 'common_area'] as const satisfies readonly UnitType[]

export const UNIT_TYPE_LABELS: Record<UnitType, string> = {
  suite: 'Suite',
  whole_floor: 'Whole floor',
  residence: 'Residence',
  common_area: 'Common area',
}

export function isUnitType(value: unknown): value is UnitType {
  return typeof value === 'string' && (UNIT_TYPES as readonly string[]).includes(value)
}

/** Units a company can lease (common areas never are). */
export function isLeasable(type: UnitType) {
  return type !== 'common_area'
}

/** Units that split a floor: while one is active, the floor's whole-floor unit is retired. */
export function splitsFloor(type: UnitType) {
  return type === 'suite' || type === 'residence'
}

// ── Floors ─────────────────────────────────────────────────────────────────

export const FLOOR_PATTERNS = ['nF', 'n/F', 'n', 'floor_n', 'ordinal'] as const
export type FloorPattern = (typeof FLOOR_PATTERNS)[number]

export const FLOOR_PATTERN_LABELS: Record<FloorPattern, string> = {
  nF: '12F',
  'n/F': '12/F',
  n: '12',
  floor_n: 'Floor 12',
  ordinal: '12th Floor',
}

export interface FloorPlan {
  /** Basement levels below ground (B1 is the one just below). */
  basements: number
  /** Label of the ground floor; empty when the ground floor is simply the first numbered floor. */
  groundLabel: string
  /** Numbered floors from `from` to `to` (e.g. 2–40 after a "Ground Floor", or 1–10). */
  from: number
  to: number
  pattern: FloorPattern
  /** Floor numbers that are not used (e.g. 13); numbering simply goes on. */
  skip: number[]
}

export interface GeneratedFloor {
  label: string
  level: number
}

export const FLOOR_LIMITS = { basements: 20, highest: 200, total: 250 }

export function ordinal(n: number) {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}

export function floorLabel(n: number, pattern: FloorPattern) {
  switch (pattern) {
    case 'nF':
      return `${n}F`
    case 'n/F':
      return `${n}/F`
    case 'n':
      return String(n)
    case 'floor_n':
      return `Floor ${n}`
    case 'ordinal':
      return `${ordinal(n)} Floor`
  }
}

export function basementLabel(n: number, pattern: FloorPattern) {
  return pattern === 'floor_n' || pattern === 'ordinal' ? `Basement ${n}` : `B${n}`
}

/** Checks a floor plan; returns the error to show, or null. */
export function floorPlanError(plan: FloorPlan): string | null {
  if (!Number.isInteger(plan.basements) || plan.basements < 0 || plan.basements > FLOOR_LIMITS.basements) {
    return `Basements: 0 to ${FLOOR_LIMITS.basements}.`
  }
  const numbered = plan.to > 0 || plan.from > 0
  if (numbered) {
    if (!Number.isInteger(plan.from) || !Number.isInteger(plan.to) || plan.from < 1 || plan.to > FLOOR_LIMITS.highest || plan.from > plan.to) {
      return `Numbered floors go from 1 up to ${FLOOR_LIMITS.highest}, the first not above the last.`
    }
  }
  if (plan.groundLabel.trim().length > 60) return 'The ground floor name is too long.'
  if (generateFloorLabels(plan).length === 0) return 'The plan has no floors.'
  if (generateFloorLabels(plan).length > FLOOR_LIMITS.total) return `At most ${FLOOR_LIMITS.total} floors at a time.`
  return null
}

/**
 * The floors of a plan, from the lowest basement up: B2, B1, the ground floor, then the numbered floors without
 * the skipped numbers. Levels are the storey numbers (basements negative; the ground floor just below `from`).
 */
export function generateFloorLabels(plan: FloorPlan): GeneratedFloor[] {
  const floors: GeneratedFloor[] = []
  const basements = Math.max(0, Math.min(FLOOR_LIMITS.basements, Math.floor(plan.basements) || 0))
  for (let n = basements; n >= 1; n--) floors.push({ label: basementLabel(n, plan.pattern), level: -n })
  const ground = plan.groundLabel.trim()
  const from = Math.max(1, Math.floor(plan.from) || 0)
  const to = Math.min(FLOOR_LIMITS.highest, Math.floor(plan.to) || 0)
  if (ground) floors.push({ label: ground, level: from - 1 })
  const skip = new Set(plan.skip)
  for (let n = from; n <= to && floors.length <= FLOOR_LIMITS.total; n++) {
    if (!skip.has(n)) floors.push({ label: floorLabel(n, plan.pattern), level: n })
  }
  return floors
}

// ── Units ──────────────────────────────────────────────────────────────────

export const UNIT_PATTERNS = ['letter', 'number'] as const
export type UnitPattern = (typeof UNIT_PATTERNS)[number]

export const UNIT_LIMITS = { perBatch: 50 }

/** A, B, …, Z, AA, AB, … */
export function letterSequence(index: number) {
  let n = index + 1
  let result = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    result = String.fromCharCode(65 + rem) + result
    n = Math.floor((n - 1) / 26)
  }
  return result
}

/** The usual prefix of a floor's units: its storey number (12 → 12A / 1201), else the floor's name. */
export function unitPrefix(floor: { label: string; level: number | null } | null) {
  if (!floor) return ''
  if (floor.level !== null && floor.level > 0) return String(floor.level)
  return floor.label.replace(/\s+/g, '')
}

/** Labels of new units: letters (12A, 12B …) or numbers (1201, 1202 …), starting after `start - 1`. */
export function generateUnitLabels(options: { prefix: string; count: number; pattern: UnitPattern; start?: number }) {
  const count = Math.max(0, Math.min(UNIT_LIMITS.perBatch, Math.floor(options.count) || 0))
  const start = Math.max(1, Math.floor(options.start ?? 1))
  const prefix = options.prefix.trim()
  return Array.from({ length: count }, (_, index) => {
    const n = start + index
    return options.pattern === 'letter' ? `${prefix}${letterSequence(n - 1)}` : `${prefix}${String(n).padStart(2, '0')}`
  })
}

// ── Locations ──────────────────────────────────────────────────────────────

/** Where a request or lease is: "12F · 12A", "12F (whole floor)", "Parking", or just the floor. */
export function unitLocation(floorLabelText: string | null | undefined, unit: { label: string; unit_type: UnitType } | null | undefined) {
  const floor = floorLabelText?.trim() || null
  if (!unit) return floor
  if (unit.unit_type === 'whole_floor') return floor ? `${floor} (whole floor)` : unit.label
  return floor ? `${floor} · ${unit.label}` : unit.label
}

/** Floors in display order (their sort order, then by name with numbers compared as numbers). */
export function sortFloors<T extends { sort_order: number; label: string }>(floors: T[]) {
  return [...floors].sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label, undefined, { numeric: true }))
}

/** Units in display order: the whole-floor unit first, then by sort order and name. */
export function sortUnits<T extends { unit_type: UnitType; sort_order: number; label: string }>(units: T[]) {
  return [...units].sort(
    (a, b) =>
      Number(b.unit_type === 'whole_floor') - Number(a.unit_type === 'whole_floor') ||
      a.sort_order - b.sort_order ||
      a.label.localeCompare(b.label, undefined, { numeric: true })
  )
}

// ── The unit of a request ──────────────────────────────────────────────────

export interface RequestUnitOption {
  id: string
  floorId: string | null
  /** Leased by the requesting company, or a common area of the property (staff requests). */
  kind: 'leased' | 'common'
}

export type RequestUnitResult = { ok: true; unitId: string | null; floorId: string | null } | { ok: false; error: string }

/**
 * The unit of a new request (D39): a requested unit must be one of the options (the company's leased units, and
 * for staff the property's common areas); a company with a single unit gets it automatically; a company without
 * units submits without one. A floor alone (older screens) picks the company's only unit on that floor.
 */
export function pickRequestUnit(options: RequestUnitOption[], requested: { unitId?: string | null; floorId?: string | null }): RequestUnitResult {
  if (requested.unitId) {
    const unit = options.find((option) => option.id === requested.unitId)
    return unit ? { ok: true, unitId: unit.id, floorId: unit.floorId } : { ok: false, error: 'Select one of the listed units.' }
  }
  const leased = options.filter((option) => option.kind === 'leased')
  if (requested.floorId) {
    const onFloor = leased.filter((option) => option.floorId === requested.floorId)
    if (onFloor.length === 1) return { ok: true, unitId: onFloor[0].id, floorId: onFloor[0].floorId }
    return { ok: false, error: onFloor.length === 0 ? "Select one of the company's units." : 'Select the unit where the work is needed.' }
  }
  if (leased.length === 1) return { ok: true, unitId: leased[0].id, floorId: leased[0].floorId }
  if (leased.length === 0) return { ok: true, unitId: null, floorId: null }
  return { ok: false, error: 'Select the unit where the work is needed.' }
}
