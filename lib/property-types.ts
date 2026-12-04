/**
 * Property types (migration 025) with their wording and structure defaults (032).
 * Client-safe (no server imports).
 */
export const PROPERTY_TYPES = ['commercial', 'corporate', 'residential'] as const
export type PropertyType = (typeof PROPERTY_TYPES)[number]

export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  commercial: 'Commercial',
  corporate: 'Corporate',
  residential: 'Residential',
}

export const PROPERTY_TYPE_DESCRIPTIONS: Record<PropertyType, string> = {
  commercial: 'Office or retail building leased to tenant companies',
  corporate: "A company's own building, occupied by its departments",
  residential: 'Condominium, apartments or a house, occupied by households',
}

export function isPropertyType(value: unknown): value is PropertyType {
  return typeof value === 'string' && (PROPERTY_TYPES as readonly string[]).includes(value)
}

export function propertyTypeLabel(value: string | null | undefined) {
  return isPropertyType(value) ? PROPERTY_TYPE_LABELS[value] : PROPERTY_TYPE_LABELS.commercial
}

/** How a property's occupants are called (D39): companies in commercial buildings, departments, households. */
export const OCCUPANT_WORDING: Record<PropertyType, { singular: string; plural: string; lower: string }> = {
  commercial: { singular: 'Tenant company', plural: 'Tenant companies', lower: 'tenant company' },
  corporate: { singular: 'Department', plural: 'Departments', lower: 'department' },
  residential: { singular: 'Household', plural: 'Households', lower: 'household' },
}

/** The kind of unit a property usually has: suites in office buildings, residences in residential ones. */
export const DEFAULT_UNIT_TYPE: Record<PropertyType, 'suite' | 'residence'> = {
  commercial: 'suite',
  corporate: 'suite',
  residential: 'residence',
}

export function occupantWording(value: string | null | undefined) {
  return OCCUPANT_WORDING[isPropertyType(value) ? value : 'commercial']
}
