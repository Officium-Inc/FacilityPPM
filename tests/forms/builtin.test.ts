import { describe, expect, it } from 'vitest'
import { BUILTIN_FORMS, BUILTIN_FORM_KEYS, formNotices, formText, isBuiltinFormKey } from '@/lib/forms/builtin'
import { KEY_PATTERN, PREFILL_BINDINGS, parseRequiredDocuments, validateFormData, type FormField } from '@/lib/forms/schema'
import { FILLED } from './fixtures'

/** Every field key a condition, rule or calendar hint names must exist in the form. */
function referencedKeys(field: FormField) {
  const condition = field.requiredIf
  if (!condition) return []
  if ('anyYes' in condition) return condition.anyYes
  if ('equals' in condition) return [condition.equals.key]
  return [condition.filled]
}

describe('built-in forms', () => {
  it('has the four forms of the Tenant Forms folder', () => {
    expect(BUILTIN_FORM_KEYS.sort()).toEqual(['elevator_request', 'hot_work_permit', 'tools_equipment_entry', 'workers_access_permit'])
    expect(isBuiltinFormKey('elevator_request')).toBe(true)
    expect(isBuiltinFormKey('__proto__')).toBe(false)
  })

  for (const key of BUILTIN_FORM_KEYS) {
    const form = BUILTIN_FORMS[key]
    describe(form.name, () => {
      const keys = new Set(form.schema.fields.map((field) => field.key))

      it('has valid, unique field keys', () => {
        expect(keys.size).toBe(form.schema.fields.length)
        for (const field of form.schema.fields) expect(field.key).toMatch(KEY_PATTERN)
      })

      it('uses its own layout and known prefills', () => {
        expect(form.schema.layout).toBe(key)
        for (const field of form.schema.fields) if (field.prefill) expect(PREFILL_BINDINGS).toContain(field.prefill)
      })

      it('only references fields it has (conditions, rules, calendar)', () => {
        for (const field of form.schema.fields) for (const ref of referencedKeys(field)) expect(keys.has(ref)).toBe(true)
        for (const rule of form.schema.rules ?? []) {
          expect(keys.has(rule.start)).toBe(true)
          expect(keys.has(rule.end)).toBe(true)
        }
        if (form.schema.calendar) {
          expect(keys.has(form.schema.calendar.dateField)).toBe(true)
          if (form.schema.calendar.endDateField) expect(keys.has(form.schema.calendar.endDateField)).toBe(true)
        }
      })

      it('keeps locked fields required and staff fields unlocked', () => {
        for (const field of form.schema.fields) {
          if (field.locked) expect(field.required).toBe(true)
          if (field.filledBy === 'staff') expect(field.locked).toBeFalsy()
        }
      })

      it('accepts a completely filled form for submission', () => {
        const { errors } = validateFormData(form.schema, FILLED[key], { mode: 'submit', actor: 'tenant' })
        expect(errors).toEqual({})
      })

      it('refuses an empty form', () => {
        const { errors } = validateFormData(form.schema, {}, { mode: 'submit', actor: 'tenant' })
        expect(Object.keys(errors).length).toBeGreaterThan(0)
      })

      it('has valid default supporting documents', () => {
        const parsed = parseRequiredDocuments(form.documents)
        expect('documents' in parsed && parsed.documents).toEqual(form.documents)
      })
    })
  }

  it('names the property in the fixed texts', () => {
    const notices = Object.keys(BUILTIN_FORMS).flatMap((key) => formNotices(BUILTIN_FORMS[key as keyof typeof BUILTIN_FORMS].schema.layout, 'Example Tower Corp.'))
    expect(notices.join(' ')).not.toContain('{corporation}')
    expect(formText('Rules of {corporation}', 'Example Tower Corp.')).toBe('Rules of Example Tower Corp.')
  })
})
