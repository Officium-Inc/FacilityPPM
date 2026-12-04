import { describe, expect, it } from 'vitest'
import {
  floorPlanError,
  generateFloorLabels,
  generateUnitLabels,
  letterSequence,
  ordinal,
  pickRequestUnit,
  sortUnits,
  unitLocation,
  unitPrefix,
  type FloorPlan,
} from '@/lib/structure-labels'

const plan = (overrides: Partial<FloorPlan> = {}): FloorPlan => ({ basements: 0, groundLabel: '', from: 1, to: 5, pattern: 'nF', skip: [], ...overrides })

describe('generateFloorLabels', () => {
  it('builds a building from the lowest basement up', () => {
    const floors = generateFloorLabels(plan({ basements: 2, groundLabel: 'Ground Floor', from: 2, to: 5 }))
    expect(floors).toEqual([
      { label: 'B2', level: -2 },
      { label: 'B1', level: -1 },
      { label: 'Ground Floor', level: 1 },
      { label: '2F', level: 2 },
      { label: '3F', level: 3 },
      { label: '4F', level: 4 },
      { label: '5F', level: 5 },
    ])
  })

  it('skips unlucky numbers without renumbering the rest', () => {
    const labels = generateFloorLabels(plan({ from: 11, to: 15, skip: [13] })).map((floor) => floor.label)
    expect(labels).toEqual(['11F', '12F', '14F', '15F'])
  })

  it('names floors in each pattern', () => {
    expect(generateFloorLabels(plan({ from: 12, to: 12, pattern: 'n/F' }))[0].label).toBe('12/F')
    expect(generateFloorLabels(plan({ from: 12, to: 12, pattern: 'floor_n' }))[0].label).toBe('Floor 12')
    expect(generateFloorLabels(plan({ from: 12, to: 12, pattern: 'ordinal' }))[0].label).toBe('12th Floor')
    expect(generateFloorLabels(plan({ basements: 1, from: 0, to: 0, pattern: 'ordinal' }))[0].label).toBe('Basement 1')
  })

  it('uses English ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111, 112].map(ordinal)).toEqual([
      '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th', '112th',
    ])
  })

  it('puts a European ground floor at level 0', () => {
    expect(generateFloorLabels(plan({ groundLabel: 'G', from: 1, to: 2 }))).toEqual([
      { label: 'G', level: 0 },
      { label: '1F', level: 1 },
      { label: '2F', level: 2 },
    ])
  })

  it('rejects impossible plans', () => {
    expect(floorPlanError(plan())).toBeNull()
    expect(floorPlanError(plan({ from: 5, to: 2 }))).not.toBeNull()
    expect(floorPlanError(plan({ basements: -1 }))).not.toBeNull()
    expect(floorPlanError(plan({ basements: 21 }))).not.toBeNull()
    expect(floorPlanError(plan({ from: 1, to: 201 }))).not.toBeNull()
    expect(floorPlanError(plan({ from: 0, to: 0, groundLabel: '' }))).toBe('The plan has no floors.')
    // The largest plan (20 basements, a ground floor, 200 numbered floors) stays within the 250-floor cap
    expect(floorPlanError(plan({ basements: 20, from: 1, to: 200, groundLabel: 'G' }))).toBeNull()
    expect(generateFloorLabels(plan({ basements: 20, from: 1, to: 200, groundLabel: 'G' }))).toHaveLength(221)
  })
})

describe('unit labels', () => {
  it('counts letters like spreadsheet columns', () => {
    expect([0, 1, 25, 26, 27, 51, 52].map(letterSequence)).toEqual(['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA'])
  })

  it('numbers units after the floor', () => {
    expect(generateUnitLabels({ prefix: '12', count: 3, pattern: 'letter' })).toEqual(['12A', '12B', '12C'])
    expect(generateUnitLabels({ prefix: '12', count: 3, pattern: 'number' })).toEqual(['1201', '1202', '1203'])
    expect(generateUnitLabels({ prefix: '12', count: 2, pattern: 'letter', start: 4 })).toEqual(['12D', '12E'])
    expect(generateUnitLabels({ prefix: '', count: 2, pattern: 'number', start: 9 })).toEqual(['09', '10'])
  })

  it('caps a batch at 50 units', () => {
    expect(generateUnitLabels({ prefix: '1', count: 500, pattern: 'number' })).toHaveLength(50)
    expect(generateUnitLabels({ prefix: '1', count: -1, pattern: 'number' })).toHaveLength(0)
  })

  it('prefixes units with the storey number, else the floor name', () => {
    expect(unitPrefix({ label: '12F', level: 12 })).toBe('12')
    expect(unitPrefix({ label: 'Ground Floor', level: 0 })).toBe('GroundFloor')
    expect(unitPrefix({ label: 'Mezzanine', level: null })).toBe('Mezzanine')
    expect(unitPrefix(null)).toBe('')
  })
})

describe('locations', () => {
  it('describes a unit with its floor', () => {
    expect(unitLocation('12F', { label: '12A', unit_type: 'suite' })).toBe('12F · 12A')
    expect(unitLocation('12F', { label: 'Whole floor', unit_type: 'whole_floor' })).toBe('12F (whole floor)')
    expect(unitLocation(null, { label: 'Parking', unit_type: 'common_area' })).toBe('Parking')
    expect(unitLocation('12F', null)).toBe('12F')
    expect(unitLocation(null, null)).toBeNull()
  })

  it('lists the whole-floor unit first, then by order and number', () => {
    const units = [
      { label: '12B', unit_type: 'suite' as const, sort_order: 1 },
      { label: '12A', unit_type: 'suite' as const, sort_order: 1 },
      { label: 'Whole floor', unit_type: 'whole_floor' as const, sort_order: 5 },
      { label: '12C', unit_type: 'suite' as const, sort_order: 0 },
    ]
    expect(sortUnits(units).map((unit) => unit.label)).toEqual(['Whole floor', '12C', '12A', '12B'])
  })
})

describe('pickRequestUnit (the unit of a request, D39)', () => {
  const leased = [
    { id: 'u1', floorId: 'f12', kind: 'leased' as const },
    { id: 'u2', floorId: 'f12', kind: 'leased' as const },
    { id: 'u3', floorId: 'f14', kind: 'leased' as const },
  ]
  const lobby = { id: 'c1', floorId: 'f1', kind: 'common' as const }

  it('accepts only listed units, with their floor', () => {
    expect(pickRequestUnit(leased, { unitId: 'u3' })).toEqual({ ok: true, unitId: 'u3', floorId: 'f14' })
    expect(pickRequestUnit(leased, { unitId: 'someone-elses' })).toEqual({ ok: false, error: 'Select one of the listed units.' })
    expect(pickRequestUnit([...leased, lobby], { unitId: 'c1' })).toEqual({ ok: true, unitId: 'c1', floorId: 'f1' })
  })

  it('picks the only leased unit and never a common area on its own', () => {
    expect(pickRequestUnit([leased[0], lobby], {})).toEqual({ ok: true, unitId: 'u1', floorId: 'f12' })
    expect(pickRequestUnit([lobby], {})).toEqual({ ok: true, unitId: null, floorId: null })
    expect(pickRequestUnit([], {})).toEqual({ ok: true, unitId: null, floorId: null })
  })

  it('asks for a choice when the company leases several units', () => {
    expect(pickRequestUnit(leased, {}).ok).toBe(false)
  })

  it('maps a floor from older screens to the company unit on it', () => {
    expect(pickRequestUnit(leased, { floorId: 'f14' })).toEqual({ ok: true, unitId: 'u3', floorId: 'f14' })
    expect(pickRequestUnit(leased, { floorId: 'f12' }).ok).toBe(false)
    expect(pickRequestUnit(leased, { floorId: 'f99' }).ok).toBe(false)
  })
})
