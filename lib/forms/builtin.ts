/**
 * The built-in tenant forms (D38), rebuilt from the property's paper forms in `Tenant Forms/*.xlsx`. Field keys
 * are frozen: stored submissions and the PDF layouts (components/pdf/forms/*) read them. Pure, client-safe.
 */
import type { FormSchema, RequiredDocument } from './schema'

export type BuiltinFormKey = 'elevator_request' | 'hot_work_permit' | 'tools_equipment_entry' | 'workers_access_permit'

export interface BuiltinForm {
  key: BuiltinFormKey
  name: string
  description: string
  instructions: string
  schema: FormSchema
  documents: RequiredDocument[]
  /** Paper series: control numbers continue from here (set per property in the template settings). */
  controlDigits: number
}

/** Fixed texts of the forms (printed on the PDF and shown above the form). `{corporation}` is the property's name. */
export const FORM_TEXTS = {
  hotWorkScope: 'For heat guns, grinding works, cutting, welding or soldering with portable gas, arc or other equipment generating heat or spark.',
  hotWorkWarning: ['BEFORE INITIATING HOT WORK, ENSURE PRECAUTIONS ARE IN PLACE!', 'MAKE SURE AN APPROPRIATE FIRE EXTINGUISHER IS READILY AVAILABLE!'],
  hotWorkFireWatchNote: 'YES to any of the above indicates that a qualified fire watchman is required.',
  hotWorkUndertaking:
    'I understand and I will abide by the conditions described in this permit. I will submit a signed copy of this permit to the safety office prior to the start of work and post a copy of it at the entrance to the job site/room. I will implement the necessary precautions which are outlined in this permit form. Thirty minutes after each hot work session, I will re-inspect work areas and adjacent areas to which spark and heat might have spread to verify that they are safe and contact alarm technicians for any disabled fire protection system to be reactivated.',
  hotWorkApproval:
    'I verify the above location has been examined, the adequate fire prevention precautions have been taken and hot work authorization is granted.',
  workersReport:
    'ALL CONTRACTORS MUST REPORT TO THE SECURITY CONTROL ROOM ON A DAILY BASIS AND SIGN IN AND OUT. ANY CONTRACTOR WHO FAILS TO SIGN OUT WILL BE REFUSED FURTHER ACCESS UNTIL A NEW SPECIFIC PERMIT HAS BEEN REQUESTED BY THE OCCUPIER CONCERNED AND THEN AUTHORIZED BY BUILDING MANAGEMENT.',
  workersNotFor: 'This permit may not be used for works involving:',
  workersExclusions: [
    'Hot works, e.g. heat guns, grinding, welding or soldering with portable gas, arc or other equipment generating heat or spark.',
    'Work in risers, plant rooms, common areas or external works.',
    'Noisy works, spray painting and hazardous chemicals.',
  ],
  workersTenantOnly: 'THIS PERMIT MUST BE COMPLETED AND SIGNED BY THE TENANT. APPLICATIONS COMPLETED / SIGNED BY THE CONTRACTOR ARE NOT VALID.',
  workersMaxPeriod: 'THE MAXIMUM PERMISSIBLE PERIOD OF WORKS IS 7 DAYS, AFTER WHICH A NEW APPLICATION / PERMIT IS REQUIRED.',
  workersWithdrawal:
    'IF ANY TENANT, OR TENANT’S CONTRACTOR, IS FOUND TO BE CARRYING OUT UNAUTHORIZED WORK UNDER THIS PERMIT, THE PERMIT WILL BE WITHDRAWN, WORKS WILL BE STOPPED AND FUTURE PERMITS WILL HAVE TO BE AUTHORIZED BY BUILDING MANAGEMENT.',
  workersAckTitle: 'HEALTH & SAFETY WORK — FIT-OUT RULES AND REGULATIONS FOR TENANTS & CONTRACTORS',
  workersAck:
    'I acknowledge receipt of a copy of the Fit-out Rules & Regulations of {corporation} for Tenants & Contractors and will comply with its requirements.',
} as const

export const FIRE_WATCH_QUESTIONS = [
  'Are combustible materials in building construction closer than 35 feet to the point of operation?',
  'Are combustibles more than 35 feet away but easily ignited by sparks?',
  'Are wall or floor openings within a 35-feet radius exposing combustible material in adjacent areas, including concealed spaces in floors or walls?',
  'Are combustible materials adjacent to the other side of metal partitions, walls, ceilings or roofs which could be ignited by conduction or radiation?',
  'Does the work necessitate disabling a fire detection, suppression or alarm system component, including concealed duct detectors?',
] as const

const elevatorRequest: BuiltinForm = {
  key: 'elevator_request',
  name: 'Elevator Request Form',
  description: 'Reserve a service elevator for deliveries, move-ins or contractors.',
  instructions: 'Submit at least one working day before the date. The building assigns the elevator and the operator.',
  controlDigits: 4,
  documents: [],
  schema: {
    schemaVersion: 1,
    layout: 'elevator_request',
    page: { size: 'A4', orientation: 'landscape' },
    serial: { label: 'CTRL NO.' },
    calendar: { dateField: 'date', label: 'Elevator reservation' },
    fields: [
      { key: 'date', type: 'date', label: 'Date', required: true, locked: true, width: 'third' },
      { key: 'time_slot', type: 'text', label: 'Time slot', required: true, help: 'e.g. 8:00 AM – 10:00 AM', width: 'third', maxLength: 60 },
      { key: 'time_out', type: 'time', label: 'Time out', width: 'third' },
      { key: 'floor_levels', type: 'text', label: 'Floor level/s', required: true, prefill: 'company.floors', width: 'third', maxLength: 120 },
      { key: 'elevator_no', type: 'text', label: 'Elevator no.', width: 'third', maxLength: 20 },
      { key: 'passengers', type: 'number', label: 'No. of passengers', integer: true, min: 1, max: 50, width: 'third' },
      { key: 'company', type: 'text', label: 'Company (tenant)', required: true, locked: true, prefill: 'company.name', maxLength: 120 },
      { key: 'work_description', type: 'textarea', label: 'Work description', required: true, locked: true, lines: 5, maxLength: 1500 },
      { key: 'remarks', type: 'textarea', label: 'Remarks', lines: 3, maxLength: 800 },
      { key: 'requested_by_name', type: 'text', label: 'Requested by (printed name)', required: true, locked: true, prefill: 'member.name', width: 'half', maxLength: 120 },
      { key: 'requested_by_signature', type: 'signature', label: 'Signature of the requester', required: true, width: 'half' },
      { key: 'operator_name', type: 'text', label: 'Operator', filledBy: 'staff', width: 'half', maxLength: 120 },
      { key: 'noted_by_name', type: 'text', label: 'Noted by', filledBy: 'staff', width: 'half', maxLength: 120 },
    ],
  },
}

const hotWorkPermit: BuiltinForm = {
  key: 'hot_work_permit',
  name: 'Hot Work Permit',
  description: 'Required before welding, cutting, grinding, soldering or any work that generates heat or sparks.',
  instructions: 'Answer every fire-watch question. If any answer is Yes, name the qualified fire watcher(s).',
  controlDigits: 4,
  documents: [],
  schema: {
    schemaVersion: 1,
    layout: 'hot_work_permit',
    page: { size: 'A4', orientation: 'portrait' },
    calendar: { dateField: 'job_date', label: 'Hot work' },
    rules: [{ type: 'order', start: 'start_time', end: 'expiration', message: 'The permit must expire after the start time.' }],
    fields: [
      { key: 'job_date', type: 'date', label: 'Job date', required: true, locked: true, width: 'third' },
      { key: 'start_time', type: 'time', label: 'Start time', required: true, locked: true, width: 'third' },
      { key: 'expiration', type: 'time', label: 'Expiration', required: true, locked: true, width: 'third' },
      { key: 'applicant_name', type: 'text', label: 'Permit applicant', required: true, locked: true, prefill: 'member.name', width: 'half', maxLength: 120 },
      { key: 'applicant_company', type: 'text', label: 'Company', required: true, prefill: 'company.name', width: 'half', maxLength: 120 },
      { key: 'supervisor_name', type: 'text', label: 'Supervisor/Engineer', required: true, width: 'half', maxLength: 120 },
      { key: 'supervisor_company', type: 'text', label: 'Company', width: 'half', maxLength: 120 },
      { key: 'work_location', type: 'textarea', label: 'Location/Description of work', required: true, locked: true, lines: 3, maxLength: 1000 },
      { key: 'fire_watch_section', type: 'section', label: 'Is fire watch required?' },
      ...FIRE_WATCH_QUESTIONS.map((question, index) => ({
        key: `fw_q${index + 1}`,
        type: 'yes_no' as const,
        label: question,
        required: true,
        locked: true,
      })),
      {
        key: 'fire_watchers',
        type: 'textarea',
        label: 'Fire watcher’s name(s)',
        help: 'Required when any answer above is Yes.',
        requiredIf: { anyYes: ['fw_q1', 'fw_q2', 'fw_q3', 'fw_q4', 'fw_q5'] },
        lines: 2,
        maxLength: 500,
      },
      { key: 'undertaking_ack', type: 'checkbox', label: 'Undertaking', statement: FORM_TEXTS.hotWorkUndertaking, required: true, locked: true },
      { key: 'department', type: 'text', label: 'Company or department', required: true, prefill: 'company.name', width: 'third', maxLength: 120 },
      { key: 'hot_work_person', type: 'text', label: 'Name of person doing hot work', required: true, width: 'third', maxLength: 120 },
      { key: 'applicant_signature', type: 'signature', label: 'Signature', required: true, locked: true, width: 'third' },
      { key: 'approver_name', type: 'text', label: 'Safety Officer/Building Engineer', filledBy: 'staff', maxLength: 120 },
    ],
  },
}

const toolsEquipmentEntry: BuiltinForm = {
  key: 'tools_equipment_entry',
  name: 'Tools and Equipment Entry Form',
  description: 'List the tools and equipment a contractor brings into the building.',
  instructions: 'List every item; security checks them at the entrance.',
  controlDigits: 7,
  documents: [],
  schema: {
    schemaVersion: 1,
    layout: 'tools_equipment_entry',
    page: { size: 'A4', orientation: 'landscape' },
    serial: { label: '№' },
    calendar: { dateField: 'date', label: 'Tools and equipment entry' },
    fields: [
      { key: 'contractor', type: 'text', label: 'Contractor', required: true, locked: true, width: 'half', maxLength: 120 },
      { key: 'date', type: 'date', label: 'Date', required: true, locked: true, prefill: 'today', width: 'half' },
      {
        key: 'items',
        type: 'table',
        label: 'Items',
        required: true,
        locked: true,
        minRows: 1,
        maxRows: 13,
        pdfRows: 13,
        columns: [
          { key: 'description', label: 'Description', type: 'text', required: true, width: 3 },
          { key: 'qty', label: 'Qty.', type: 'number', required: true, width: 1 },
          { key: 'unit', label: 'Unit', type: 'text', width: 1 },
          { key: 'remarks', label: 'Remarks', type: 'text', width: 3 },
        ],
      },
      { key: 'prepared_by_name', type: 'text', label: 'Prepared by (contractor’s representative)', required: true, locked: true, width: 'half', maxLength: 120 },
      { key: 'prepared_by_signature', type: 'signature', label: 'Signature', required: true, width: 'half' },
      { key: 'checked_by', type: 'text', label: 'Checked by (security guard)', filledBy: 'staff', width: 'half', maxLength: 120 },
      { key: 'noted_by', type: 'text', label: 'Noted by (administration)', filledBy: 'staff', width: 'half', maxLength: 120 },
    ],
  },
}

const workersAccessPermit: BuiltinForm = {
  key: 'workers_access_permit',
  name: 'Workers Access Permit',
  description: 'Access for a contractor’s workers to carry out works in your premises (up to 7 days).',
  instructions: 'Must be completed and signed by the tenant, not the contractor. Hot works need a Hot Work Permit as well.',
  controlDigits: 7,
  documents: [
    { key: 'worker_ids', label: 'Valid IDs of the workers', required: false, accept: 'any', maxFiles: 10 },
  ],
  schema: {
    schemaVersion: 1,
    layout: 'workers_access_permit',
    page: { size: 'LEGAL', orientation: 'portrait' },
    serial: { label: '№' },
    calendar: { dateField: 'commencement_date', endDateField: 'completion_date', label: 'Contractor works' },
    rules: [
      { type: 'order', start: 'commencement_date', end: 'completion_date', message: 'Completion must be on or after commencement.' },
      { type: 'dateRangeMaxDays', start: 'commencement_date', end: 'completion_date', maxDays: 7, message: 'The maximum period of works is 7 days; apply for a new permit for longer works.' },
    ],
    fields: [
      { key: 'tenant_section', type: 'section', label: 'Tenant and contractor' },
      { key: 'tenant_company', type: 'text', label: 'Tenant’s company', required: true, locked: true, prefill: 'company.name', maxLength: 120 },
      { key: 'tenant_tel', type: 'text', label: 'Tel', prefill: 'company.main_phone', width: 'half', maxLength: 40 },
      { key: 'tenant_fax', type: 'text', label: 'Fax', prefill: 'company.fax', width: 'half', maxLength: 40 },
      { key: 'tenant_rep_name', type: 'text', label: 'Tenant’s representative/contact', required: true, locked: true, prefill: 'representative.name', maxLength: 120 },
      { key: 'tenant_rep_tel', type: 'text', label: 'Tel', prefill: 'representative.phone', width: 'half', maxLength: 40 },
      { key: 'tenant_rep_fax', type: 'text', label: 'Fax', width: 'half', maxLength: 40 },
      { key: 'contractor', type: 'text', label: 'Contractor', required: true, locked: true, maxLength: 120 },
      { key: 'contractor_tel', type: 'text', label: 'Tel', width: 'half', maxLength: 40 },
      { key: 'contractor_fax', type: 'text', label: 'Fax', width: 'half', maxLength: 40 },
      { key: 'customer_rep_name', type: 'text', label: 'Contractor’s representative/contact', maxLength: 120 },
      { key: 'customer_rep_tel', type: 'text', label: 'Tel', width: 'half', maxLength: 40 },
      { key: 'customer_rep_fax', type: 'text', label: 'Fax', width: 'half', maxLength: 40 },
      { key: 'works_section', type: 'section', label: 'The works' },
      { key: 'area_of_works', type: 'textarea', label: 'Area of works', required: true, locked: true, prefill: 'company.floors', lines: 3, maxLength: 500 },
      { key: 'description_of_works', type: 'textarea', label: 'Description of works', required: true, locked: true, lines: 3, maxLength: 1500 },
      {
        key: 'personnel',
        type: 'table',
        label: 'Names of personnel',
        required: true,
        locked: true,
        minRows: 1,
        maxRows: 20,
        pdfRows: 20,
        columns: [{ key: 'name', label: 'Name', type: 'text', required: true }],
      },
      { key: 'commencement_date', type: 'date', label: 'Commencement date', required: true, locked: true, width: 'half' },
      { key: 'commencement_time', type: 'time', label: 'Commencement time', required: true, width: 'half' },
      { key: 'completion_date', type: 'date', label: 'Completion date', required: true, locked: true, width: 'half' },
      { key: 'completion_time', type: 'time', label: 'Completion time', required: true, width: 'half' },
      { key: 'tools_equipment', type: 'textarea', label: 'Tools & equipment', lines: 3, maxLength: 1500 },
      { key: 'application_section', type: 'section', label: 'Application' },
      { key: 'application_date', type: 'date', label: 'Date of application', required: true, prefill: 'today', width: 'third' },
      { key: 'tenant_print_name', type: 'text', label: 'Tenant signature (printed name)', required: true, locked: true, prefill: 'member.name', width: 'third', maxLength: 120 },
      { key: 'tenant_signature', type: 'signature', label: 'Tenant signature', required: true, locked: true, width: 'third' },
      { key: 'fitout_ack', type: 'checkbox', label: 'Fit-out rules acknowledgement', statement: FORM_TEXTS.workersAck, required: true, locked: true },
      { key: 'ack_company', type: 'text', label: 'Name of company', required: true, prefill: 'company.name', width: 'half', maxLength: 120 },
      { key: 'ack_name', type: 'text', label: 'Name (printed)', required: true, prefill: 'member.name', width: 'half', maxLength: 120 },
      { key: 'ack_signature', type: 'signature', label: 'Signature', required: true, width: 'half' },
      { key: 'ack_date', type: 'date', label: 'Date', required: true, prefill: 'today', width: 'half' },
      { key: 'issued_by', type: 'text', label: 'Issued by', filledBy: 'staff', width: 'half', maxLength: 120 },
      { key: 'issued_at', type: 'datetime', label: 'Date / time issued', filledBy: 'staff', width: 'half' },
    ],
  },
}

export const BUILTIN_FORMS: Record<BuiltinFormKey, BuiltinForm> = {
  elevator_request: elevatorRequest,
  hot_work_permit: hotWorkPermit,
  tools_equipment_entry: toolsEquipmentEntry,
  workers_access_permit: workersAccessPermit,
}

export const BUILTIN_FORM_KEYS = Object.keys(BUILTIN_FORMS) as BuiltinFormKey[]

export function isBuiltinFormKey(value: unknown): value is BuiltinFormKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BUILTIN_FORMS, value)
}

/** Replaces `{corporation}` in a fixed text. */
export function formText(value: string, corporation: string) {
  return value.replace(/\{corporation\}/g, corporation)
}

/** The fixed notices of a layout, shown above the form in the portal (the PDF prints them in place). */
export function formNotices(layout: string, corporation: string): string[] {
  switch (layout) {
    case 'hot_work_permit':
      return [FORM_TEXTS.hotWorkScope, ...FORM_TEXTS.hotWorkWarning]
    case 'workers_access_permit':
      return [
        FORM_TEXTS.workersReport,
        `${FORM_TEXTS.workersNotFor} ${FORM_TEXTS.workersExclusions.join(' ')}`,
        FORM_TEXTS.workersTenantOnly,
        FORM_TEXTS.workersMaxPeriod,
        FORM_TEXTS.workersWithdrawal,
      ].map((text) => formText(text, corporation))
    default:
      return []
  }
}
