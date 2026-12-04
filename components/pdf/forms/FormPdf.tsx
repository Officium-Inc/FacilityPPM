import React from 'react'
import { Document, Font, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { FIRE_WATCH_QUESTIONS, FORM_TEXTS, formText } from '@/lib/forms/builtin'
import { formatFormDate, formatFormDateTime, formatFormTime, formatFormValue, formatWeekday } from '@/lib/forms/format'
import type { FormData, FormField, FormSchema } from '@/lib/forms/schema'
import type { FormLogo } from '@/lib/work-order-form-data'

/**
 * Tenant forms as PDFs (D38). The four built-in layouts follow the property's paper forms (`Tenant Forms/*.xlsx`);
 * custom forms use the generic layout. Blank forms (`blank`) print empty lines to fill by hand.
 */

Font.registerHyphenationCallback((word) => [word])

/** One style object of a react-pdf element. */
type Style = Exclude<NonNullable<React.ComponentProps<typeof View>['style']>, unknown[]>

export interface FormPdfBranding {
  corporation: string
  addressLine: string | null
  contactLine: string | null
}

export interface FormPdfMeta {
  title: string
  controlNo: string | null
  companyName: string | null
  submittedAt: string | null
  revision: number
  statusLabel: string | null
  decidedAt: string | null
  decidedBy: string | null
  approved: boolean
}

export interface FormPdfProps {
  schema: FormSchema
  values: FormData
  branding: FormPdfBranding
  logo: FormLogo | null
  meta: FormPdfMeta
  blank?: boolean
}

const RED = '#a61c1c'
const LINE = '#111827'
const GRID = '#6b7280'

const s = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 9, color: '#111827', paddingTop: 26, paddingHorizontal: 34, paddingBottom: 40 },
  times: { fontFamily: 'Times-Roman' },
  letterhead: { alignItems: 'center', marginBottom: 6, position: 'relative' },
  logo: { position: 'absolute', left: 0, top: 0, objectFit: 'contain' },
  corporation: { fontFamily: 'Helvetica-Bold', fontSize: 16, textAlign: 'center' },
  corporationTimes: { fontFamily: 'Times-Bold', fontSize: 17, textAlign: 'center' },
  headLine: { fontSize: 8.5, textAlign: 'center', marginTop: 1.5 },
  titleRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 8, marginBottom: 10, position: 'relative' },
  title: { fontFamily: 'Helvetica-Bold', fontSize: 14, textAlign: 'center' },
  serial: { position: 'absolute', right: 0, flexDirection: 'row', alignItems: 'baseline' },
  serialLabel: { fontFamily: 'Helvetica-Bold', fontSize: 10, marginRight: 4 },
  serialValue: { fontFamily: 'Helvetica-Bold', fontSize: 14, color: RED },
  row: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 7 },
  label: { fontFamily: 'Helvetica-Bold', fontSize: 9, marginRight: 4 },
  value: { flex: 1, borderBottomWidth: 0.75, borderBottomColor: LINE, minHeight: 12, fontSize: 9.5, paddingBottom: 1 },
  ruled: { borderBottomWidth: 0.75, borderBottomColor: LINE, minHeight: 15, fontSize: 9.5, paddingTop: 3 },
  sectionLabel: { fontFamily: 'Helvetica-Bold', fontSize: 9.5, marginTop: 6, marginBottom: 2 },
  signRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 14 },
  signCol: { width: '30%' },
  signLabel: { fontFamily: 'Helvetica-Bold', fontSize: 9, marginBottom: 2 },
  signSpace: { height: 30, justifyContent: 'flex-end', alignItems: 'center' },
  signImage: { maxHeight: 30, maxWidth: 150, objectFit: 'contain' },
  signName: { borderBottomWidth: 0.75, borderBottomColor: LINE, minHeight: 13, textAlign: 'center', fontSize: 9.5 },
  signCaption: { fontSize: 7.5, color: '#333333', textAlign: 'center', marginTop: 1.5 },
  table: { borderWidth: 0.75, borderColor: LINE },
  th: { fontFamily: 'Helvetica-Bold', fontSize: 9, textAlign: 'center', paddingVertical: 4, borderRightWidth: 0.75, borderColor: LINE },
  td: { fontSize: 9, paddingVertical: 3, paddingHorizontal: 4, borderRightWidth: 0.75, borderColor: LINE, minHeight: 18 },
  tr: { flexDirection: 'row', borderTopWidth: 0.75, borderColor: LINE },
  box: { borderWidth: 0.75, borderColor: LINE, padding: 4 },
  boxLabel: { fontFamily: 'Helvetica-Bold', fontSize: 8.5 },
  boxValue: { fontSize: 9, marginTop: 2 },
  notice: { fontSize: 8, lineHeight: 1.35, marginBottom: 4 },
  noticeBold: { fontFamily: 'Helvetica-Bold', fontSize: 8, lineHeight: 1.35, marginBottom: 4 },
  checkbox: { width: 9, height: 9, borderWidth: 0.75, borderColor: LINE, alignItems: 'center', justifyContent: 'center', marginRight: 5, marginTop: 1 },
  check: { fontFamily: 'Helvetica-Bold', fontSize: 8, lineHeight: 1 },
  footer: { position: 'absolute', left: 34, right: 34, bottom: 16, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7, color: '#6b7280', borderTopWidth: 0.5, borderTopColor: '#d1d5db', paddingTop: 4 },
  approvedStamp: { fontFamily: 'Helvetica-Bold', color: '#15803d' },
})

/** Helpers that read a value as text (blank forms print nothing). */
function reader(values: FormData, blank: boolean) {
  const raw = (key: string) => (blank ? undefined : values[key])
  return {
    text: (key: string) => {
      const value = raw(key)
      return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
    },
    date: (key: string) => formatFormDate(raw(key)),
    time: (key: string) => formatFormTime(raw(key)),
    datetime: (key: string) => formatFormDateTime(raw(key)),
    weekday: (key: string) => formatWeekday(raw(key)),
    yesNo: (key: string) => (raw(key) === 'yes' ? 'YES' : raw(key) === 'no' ? 'NO' : ''),
    checked: (key: string) => raw(key) === true,
    signature: (key: string) => {
      const value = raw(key)
      return typeof value === 'string' && value.startsWith('data:image/png;base64,') ? value : null
    },
    rows: (key: string) => {
      const value = raw(key)
      return Array.isArray(value) ? value : []
    },
  }
}

const LOGO_BOX = { width: 90, height: 42 }

function Letterhead({ branding, logo, times = false }: { branding: FormPdfBranding; logo: FormLogo | null; times?: boolean }) {
  const scale = logo ? Math.min(LOGO_BOX.width / logo.width, LOGO_BOX.height / logo.height, 1) : 1
  return (
    <View style={s.letterhead}>
      {logo && <Image src={logo.data} style={[s.logo, { width: logo.width * scale, height: logo.height * scale }]} />}
      <Text style={times ? s.corporationTimes : s.corporation}>{branding.corporation.toUpperCase()}</Text>
      {branding.addressLine && <Text style={[s.headLine, times ? s.times : {}]}>{branding.addressLine}</Text>}
      {branding.contactLine && <Text style={[s.headLine, times ? s.times : {}]}>{branding.contactLine}</Text>}
    </View>
  )
}

function TitleRow({ title, serialLabel, serial, times = false }: { title: string; serialLabel?: string; serial?: string | null; times?: boolean }) {
  return (
    <View style={s.titleRow}>
      <Text style={[s.title, times ? { fontFamily: 'Times-Bold', fontSize: 18, textDecoration: 'underline' } : {}]}>{title}</Text>
      {serialLabel && (
        <View style={s.serial}>
          <Text style={s.serialLabel}>{serialLabel}</Text>
          <Text style={s.serialValue}>{serial ?? ''}</Text>
        </View>
      )}
    </View>
  )
}

function Line({ label, value, labelWidth, style }: { label: string; value: string; labelWidth?: number; style?: Style }) {
  return (
    <View style={[s.row, style ?? {}]}>
      <Text style={[s.label, labelWidth ? { width: labelWidth } : {}]}>{label}</Text>
      <Text style={s.value}>{value}</Text>
    </View>
  )
}

/** Text over a number of ruled lines (empty lines on blank forms). */
function Ruled({ value, lines }: { value: string; lines: number }) {
  const parts = value ? value.split('\n') : []
  const count = Math.max(lines, parts.length)
  return (
    <View>
      {Array.from({ length: count }, (_, index) => (
        <Text key={index} style={s.ruled}>
          {parts[index] ?? ' '}
        </Text>
      ))}
    </View>
  )
}

function Signature({ label, name, signature, caption, role, style }: { label: string; name: string; signature?: string | null; caption?: string; role?: string; style?: Style }) {
  return (
    <View style={[s.signCol, style ?? {}]}>
      <Text style={s.signLabel}>{label}</Text>
      <View style={s.signSpace}>{signature ? <Image src={signature} style={s.signImage} /> : null}</View>
      <Text style={s.signName}>{name || ' '}</Text>
      <Text style={s.signCaption}>{caption ?? 'Signature over Printed Name'}</Text>
      {role && <Text style={s.signCaption}>{role}</Text>}
    </View>
  )
}

function CheckBox({ checked }: { checked: boolean }) {
  return <View style={s.checkbox}>{checked ? <Text style={s.check}>X</Text> : null}</View>
}

function Footer({ meta, blank }: { meta: FormPdfMeta; blank?: boolean }) {
  if (blank) return null
  const left = [meta.companyName, meta.submittedAt ? `Submitted ${meta.submittedAt}` : null, meta.revision > 1 ? `Revision ${meta.revision}` : null]
    .filter(Boolean)
    .join(' · ')
  return (
    <View style={s.footer} fixed>
      <Text>{left || ' '}</Text>
      <Text style={meta.approved ? s.approvedStamp : {}}>
        {meta.approved && meta.decidedBy
          ? `Approved by ${meta.decidedBy}${meta.decidedAt ? ` on ${meta.decidedAt}` : ''}`
          : meta.statusLabel ?? ''}
      </Text>
    </View>
  )
}

// ── Elevator Request Form (A4 landscape) ─────────────────────────────────────

function ElevatorRequest({ values, branding, logo, meta, blank = false }: FormPdfProps) {
  const r = reader(values, blank)
  return (
    <Page size="A4" orientation="landscape" style={s.page}>
      <Letterhead branding={branding} logo={logo} />
      <TitleRow title="ELEVATOR REQUEST FORM" serialLabel="CTRL NO." serial={blank ? null : meta.controlNo} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <View style={{ width: '55%' }}>
          <Line label="DATE" value={r.date('date')} labelWidth={120} />
          <Line label="FLOOR LEVEL/S" value={r.text('floor_levels')} labelWidth={120} />
          <Line label="ELEVATOR NO." value={r.text('elevator_no')} labelWidth={120} />
          <Line label="NO. OF PASSENGER" value={r.text('passengers')} labelWidth={120} />
          <Line label="COMPANY (TENANTS)" value={r.text('company')} labelWidth={120} />
        </View>
        <View style={{ width: '38%' }}>
          <Line label="TIME SLOT" value={r.text('time_slot')} labelWidth={70} />
          <Line label="TIME OUT" value={r.time('time_out')} labelWidth={70} />
        </View>
      </View>
      <Text style={s.sectionLabel}>WORK DESCRIPTION:</Text>
      <Ruled value={r.text('work_description')} lines={5} />
      <Text style={s.sectionLabel}>REMARKS:</Text>
      <Ruled value={r.text('remarks')} lines={3} />
      <View style={s.signRow}>
        <Signature label="Requested by:" name={r.text('requested_by_name')} signature={r.signature('requested_by_signature')} />
        <Signature label="Operator:" name={r.text('operator_name')} />
        <Signature label="Noted by:" name={r.text('noted_by_name')} />
      </View>
      <Footer meta={meta} blank={blank} />
    </Page>
  )
}

// ── Hot Work Permit (A4 portrait, Times) ─────────────────────────────────────

function HotWorkPermit({ values, branding, logo, meta, blank = false }: FormPdfProps) {
  const r = reader(values, blank)
  const t = { fontFamily: 'Times-Roman' }
  const tb = { fontFamily: 'Times-Bold' }
  const TLine = ({ label, value, labelWidth }: { label: string; value: string; labelWidth?: number }) => (
    <View style={[s.row, { flex: 1, marginRight: 8 }]}>
      <Text style={[s.label, tb, labelWidth ? { width: labelWidth } : {}]}>{label}</Text>
      <Text style={[s.value, t]}>{value}</Text>
    </View>
  )
  return (
    <Page size="A4" orientation="portrait" style={[s.page, t, { fontSize: 10 }]}>
      <Letterhead branding={branding} logo={logo} times />
      <View style={{ borderBottomWidth: 1, borderBottomColor: LINE, marginBottom: 4 }} />
      <TitleRow title="HOT WORK PERMIT" times />
      <Text style={[t, { fontFamily: 'Times-Italic', fontSize: 9.5, textAlign: 'center', marginBottom: 6 }]}>{FORM_TEXTS.hotWorkScope}</Text>
      <View style={[s.box, { borderWidth: 1.5, alignItems: 'center', marginBottom: 10 }]}>
        {FORM_TEXTS.hotWorkWarning.map((line) => (
          <Text key={line} style={[tb, { fontSize: 10 }]}>{line}</Text>
        ))}
      </View>
      <View style={{ flexDirection: 'row' }}>
        <TLine label="Job Date:" value={r.date('job_date')} />
        <TLine label="Start Time:" value={r.time('start_time')} />
        <TLine label="Expiration:" value={r.time('expiration')} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        <TLine label="Permit Applicant:" value={r.text('applicant_name')} />
        <TLine label="Company:" value={r.text('applicant_company')} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        <TLine label="Supervisor/Engineer:" value={r.text('supervisor_name')} />
        <TLine label="Company:" value={r.text('supervisor_company')} />
      </View>
      <Text style={[tb, { fontSize: 10, marginTop: 2 }]}>Location/Description of Work:</Text>
      <View style={t}>
        <Ruled value={r.text('work_location')} lines={2} />
      </View>
      <Text style={[tb, { fontSize: 10.5, marginTop: 10, marginBottom: 4 }]}>IS FIRE WATCH REQUIRED?</Text>
      {FIRE_WATCH_QUESTIONS.map((question, index) => (
        <View key={question} style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: 5 }}>
          <Text style={[t, { width: 14 }]}>{index + 1}.</Text>
          <Text style={[t, s.value, { flex: 0, width: 44, textAlign: 'center' }]}>{r.yesNo(`fw_q${index + 1}`)}</Text>
          <Text style={[t, { width: 52, fontSize: 8.5, marginLeft: 4 }]}>(Yes or No)</Text>
          <Text style={[t, { flex: 1, fontSize: 9.5 }]}>{question}</Text>
        </View>
      ))}
      <Text style={[tb, { fontSize: 9.5, marginTop: 2 }]}>{FORM_TEXTS.hotWorkFireWatchNote}</Text>
      <TLine label="Fire Watcher's Name (s)" value={r.text('fire_watchers').replace(/\n/g, ', ')} />
      <View style={{ flexDirection: 'row', marginTop: 6 }}>
        <CheckBox checked={r.checked('undertaking_ack')} />
        <Text style={[t, { flex: 1, fontSize: 9, lineHeight: 1.3 }]}>{FORM_TEXTS.hotWorkUndertaking}</Text>
      </View>
      <View style={[s.signRow, { marginTop: 10 }]}>
        <Signature label=" " name={r.text('department')} caption="Company or Department" />
        <Signature label=" " name={r.text('hot_work_person')} caption="Name of Person doing Hot Work" />
        <Signature label=" " name={blank ? '' : meta.submittedAt ?? ''} signature={r.signature('applicant_signature')} caption="Date / Signature" />
      </View>
      <Text style={[t, { fontSize: 9, lineHeight: 1.3, marginTop: 10 }]}>{FORM_TEXTS.hotWorkApproval}</Text>
      <View style={{ flexDirection: 'row', marginTop: 8 }}>
        <TLine label="Safety Officer/Building Engineer:" value={r.text('approver_name')} />
        <TLine label="Date / Signature:" value={blank || !meta.approved ? '' : meta.decidedAt ?? ''} />
      </View>
      <Footer meta={meta} blank={blank} />
    </Page>
  )
}

// ── Tools and Equipment Entry Form (A4 landscape) ────────────────────────────

const TOOL_COLUMNS = [
  { key: 'item', label: 'ITEM', flex: 0.6 },
  { key: 'description', label: 'DESCRIPTION', flex: 3 },
  { key: 'qty', label: 'QTY.', flex: 0.8 },
  { key: 'unit', label: 'UNIT', flex: 0.8 },
  { key: 'remarks', label: 'REMARKS', flex: 3.4 },
]

function ToolsEquipmentEntry({ values, branding, logo, meta, blank = false }: FormPdfProps) {
  const r = reader(values, blank)
  const rows = r.rows('items')
  return (
    <Page size="A4" orientation="landscape" style={s.page}>
      <Letterhead branding={branding} logo={logo} />
      <TitleRow title="TOOLS AND EQUIPMENTS ENTRY FORM" serialLabel="№" serial={blank ? null : meta.controlNo} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Line label="CONTRACTOR:" value={r.text('contractor')} style={{ width: '60%' }} />
        <Line label="DATE:" value={r.date('date')} style={{ width: '30%' }} />
      </View>
      <View style={[s.table, { marginTop: 4 }]}>
        <View style={{ flexDirection: 'row' }}>
          {TOOL_COLUMNS.map((column, index) => (
            <Text key={column.key} style={[s.th, { flex: column.flex }, index === TOOL_COLUMNS.length - 1 ? { borderRightWidth: 0 } : {}]}>
              {column.label}
            </Text>
          ))}
        </View>
        {Array.from({ length: Math.max(13, rows.length) }, (_, index) => {
          const row = rows[index] ?? {}
          return (
            <View key={index} style={s.tr}>
              {TOOL_COLUMNS.map((column, columnIndex) => (
                <Text
                  key={column.key}
                  style={[s.td, { flex: column.flex, textAlign: column.key === 'item' || column.key === 'qty' || column.key === 'unit' ? 'center' : 'left' }, columnIndex === TOOL_COLUMNS.length - 1 ? { borderRightWidth: 0 } : {}]}
                >
                  {column.key === 'item' ? (rows[index] ? String(index + 1) : '') : row[column.key] ?? ''}
                </Text>
              ))}
            </View>
          )
        })}
      </View>
      <View style={s.signRow}>
        <Signature label="Prepared by:" name={r.text('prepared_by_name')} signature={r.signature('prepared_by_signature')} role="Contractor's Representative" />
        <Signature label="Checked by:" name={r.text('checked_by')} role="Security Guard" />
        <Signature label="Noted by:" name={r.text('noted_by')} role="Building Administration" />
      </View>
      <Footer meta={meta} blank={blank} />
    </Page>
  )
}

// ── Workers Access Permit (Legal portrait) ───────────────────────────────────

function PartyBox({ label, value, tel, fax }: { label: string; value: string; tel: string; fax: string }) {
  return (
    <View style={{ flex: 1, flexDirection: 'row', borderWidth: 0.75, borderColor: LINE }}>
      <View style={{ flex: 1, padding: 4 }}>
        <Text style={s.boxLabel}>{label}</Text>
        <Text style={s.boxValue}>{value}</Text>
      </View>
      <View style={{ width: 92, borderLeftWidth: 0.75, borderColor: LINE }}>
        <View style={{ flex: 1, flexDirection: 'row', padding: 3, borderBottomWidth: 0.75, borderColor: LINE }}>
          <Text style={[s.boxLabel, { marginRight: 3 }]}>Tel:</Text>
          <Text style={{ fontSize: 8.5 }}>{tel}</Text>
        </View>
        <View style={{ flex: 1, flexDirection: 'row', padding: 3 }}>
          <Text style={[s.boxLabel, { marginRight: 3 }]}>Fax:</Text>
          <Text style={{ fontSize: 8.5 }}>{fax}</Text>
        </View>
      </View>
    </View>
  )
}

function WorkersAccessPermit({ values, branding, logo, meta, blank = false }: FormPdfProps) {
  const r = reader(values, blank)
  const personnel = r.rows('personnel')
  const name = (index: number) => personnel[index]?.name ?? ''
  const DateLine = ({ label, dateKey, timeKey }: { label: string; dateKey: string; timeKey: string }) => (
    <View style={[s.row, { marginBottom: 5 }]}>
      <Text style={[s.label, { width: 92 }]}>{label}</Text>
      <Text style={s.label}>DATE:</Text>
      <Text style={[s.value, { flex: 0, width: 92 }]}>{r.date(dateKey) || ' '}</Text>
      <Text style={[s.label, { marginLeft: 10 }]}>TIME:</Text>
      <Text style={[s.value, { flex: 0, width: 64 }]}>{r.time(timeKey) || ' '}</Text>
      <Text style={[s.label, { marginLeft: 10 }]}>Day</Text>
      <Text style={[s.value, { flex: 0, width: 76 }]}>{r.weekday(dateKey) || ' '}</Text>
    </View>
  )
  return (
    <Page size="LEGAL" orientation="portrait" style={[s.page, { fontSize: 8.5 }]}>
      <Letterhead branding={branding} logo={logo} />
      <TitleRow title="WORKERS ACCESS PERMIT" serialLabel="№" serial={blank ? null : meta.controlNo} />
      <View style={{ flexDirection: 'row' }}>
        <PartyBox label="TENANT'S COMPANY:" value={r.text('tenant_company')} tel={r.text('tenant_tel')} fax={r.text('tenant_fax')} />
        <PartyBox label="TENANT'S REPRESENTATIVE/CONTACT:" value={r.text('tenant_rep_name')} tel={r.text('tenant_rep_tel')} fax={r.text('tenant_rep_fax')} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        <PartyBox label="CONTRACTOR:" value={r.text('contractor')} tel={r.text('contractor_tel')} fax={r.text('contractor_fax')} />
        <PartyBox label="CUSTOMER'S REPRESENTATIVE/CONTACT:" value={r.text('customer_rep_name')} tel={r.text('customer_rep_tel')} fax={r.text('customer_rep_fax')} />
      </View>
      <View style={{ flexDirection: 'row', minHeight: 50 }}>
        <View style={[s.box, { width: '30%' }]}>
          <Text style={s.boxLabel}>AREA OF WORKS:</Text>
          <Text style={s.boxValue}>{r.text('area_of_works')}</Text>
        </View>
        <View style={[s.box, { flex: 1 }]}>
          <Text style={s.boxLabel}>DESCRIPTION OF WORKS:</Text>
          <Text style={s.boxValue}>{r.text('description_of_works')}</Text>
        </View>
      </View>
      <View style={[s.box, { marginTop: 0 }]}>
        <Text style={s.boxLabel}>NAMES OF PERSONNEL:</Text>
        <View style={{ flexDirection: 'row', marginTop: 3 }}>
          {[0, 10].map((offset) => (
            <View key={offset} style={{ flex: 1, paddingRight: 8 }}>
              {Array.from({ length: 10 }, (_, index) => (
                <View key={index} style={{ flexDirection: 'row', marginBottom: 2.5 }}>
                  <Text style={{ width: 18, fontSize: 8.5 }}>{offset + index + 1}.</Text>
                  <Text style={[s.value, { fontSize: 8.5, minHeight: 10 }]}>{name(offset + index)}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </View>
      <View style={{ marginTop: 8 }}>
        <DateLine label="COMMENCEMENT:" dateKey="commencement_date" timeKey="commencement_time" />
        <DateLine label="COMPLETION:" dateKey="completion_date" timeKey="completion_time" />
      </View>
      <View style={[s.box, { minHeight: 46 }]}>
        <Text style={s.boxLabel}>TOOLS & EQUIPMENT:</Text>
        <Text style={s.boxValue}>{r.text('tools_equipment')}</Text>
      </View>
      <View style={{ marginTop: 8 }}>
        <Text style={s.noticeBold}>{FORM_TEXTS.workersReport}</Text>
        <Text style={s.notice}>{FORM_TEXTS.workersNotFor}</Text>
        {FORM_TEXTS.workersExclusions.map((line) => (
          <Text key={line} style={[s.notice, { marginLeft: 14, marginBottom: 2 }]}>
            {line}
          </Text>
        ))}
        <Text style={[s.noticeBold, { marginTop: 3 }]}>{FORM_TEXTS.workersTenantOnly}</Text>
        <Text style={s.noticeBold}>{FORM_TEXTS.workersMaxPeriod}</Text>
        <Text style={s.noticeBold}>{FORM_TEXTS.workersWithdrawal}</Text>
      </View>
      <View style={{ flexDirection: 'row', minHeight: 48 }}>
        <View style={[s.box, { width: '40%' }]}>
          <Text style={s.boxLabel}>DATE OF APPLICATION:</Text>
          <Text style={s.boxValue}>{r.date('application_date')}</Text>
        </View>
        <View style={[s.box, { flex: 1 }]}>
          <Text style={s.boxLabel}>TENANT SIGNATURE:</Text>
          <View style={{ flexDirection: 'row', marginTop: 3 }}>
            <Text style={[s.boxLabel, { width: 48 }]}>(PRINT):</Text>
            <Text style={s.value}>{r.text('tenant_print_name')}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 3 }}>
            <Text style={[s.boxLabel, { width: 48 }]}>(SIGN):</Text>
            <View style={{ flex: 1, borderBottomWidth: 0.75, borderBottomColor: LINE, height: 22, alignItems: 'flex-start' }}>
              {r.signature('tenant_signature') ? <Image src={r.signature('tenant_signature') as string} style={{ maxHeight: 22, maxWidth: 120, objectFit: 'contain' }} /> : null}
            </View>
          </View>
        </View>
      </View>
      <View style={[s.box, { marginTop: 8, alignItems: 'center' }]}>
        <Text style={s.boxLabel}>{FORM_TEXTS.workersAckTitle}</Text>
      </View>
      <View style={{ flexDirection: 'row', marginTop: 4 }}>
        <CheckBox checked={r.checked('fitout_ack')} />
        <Text style={[s.notice, { flex: 1 }]}>{formText(FORM_TEXTS.workersAck, branding.corporation)}</Text>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
        <View style={{ width: '45%' }}>
          <Text style={s.value}>{r.text('ack_company')}</Text>
          <Text style={s.signCaption}>NAME OF COMPANY</Text>
          <View style={{ height: 22, borderBottomWidth: 0.75, borderBottomColor: LINE, alignItems: 'center', justifyContent: 'flex-end', marginTop: 6 }}>
            {r.signature('ack_signature') ? <Image src={r.signature('ack_signature') as string} style={{ maxHeight: 22, maxWidth: 120, objectFit: 'contain' }} /> : null}
          </View>
          <Text style={s.signCaption}>SIGNATURE</Text>
        </View>
        <View style={{ width: '45%' }}>
          <Text style={s.value}>{r.text('ack_name')}</Text>
          <Text style={s.signCaption}>NAME (PRINTED)</Text>
          <Text style={[s.value, { marginTop: 6, minHeight: 22, paddingTop: 9 }]}>{r.date('ack_date')}</Text>
          <Text style={s.signCaption}>DATE</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }}>
        <Line label="ISSUED BY:" value={r.text('issued_by')} style={{ width: '45%' }} />
        <Line label="DATE / TIME ISSUED:" value={r.datetime('issued_at')} style={{ width: '50%' }} />
      </View>
      <Footer meta={meta} blank={blank} />
    </Page>
  )
}

// ── Generic layout (custom forms) ────────────────────────────────────────────

const WIDTHS: Record<string, string> = { full: '100%', half: '50%', third: '33.33%' }

function GenericField({ field, values, blank }: { field: FormField; values: FormData; blank: boolean }) {
  const value = blank ? undefined : values[field.key]
  const width = WIDTHS[field.width ?? 'full']
  if (field.type === 'section') {
    return (
      <View style={{ width: '100%', marginTop: 8, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: LINE }}>
        <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 10.5 }}>{field.label}</Text>
      </View>
    )
  }
  if (field.type === 'checkbox') {
    return (
      <View style={{ width: '100%', flexDirection: 'row', marginBottom: 6 }}>
        <CheckBox checked={value === true} />
        <Text style={[s.notice, { flex: 1, fontSize: 9 }]}>{field.statement}</Text>
      </View>
    )
  }
  if (field.type === 'table') {
    const rows = Array.isArray(value) ? value : []
    const count = Math.max(field.pdfRows ?? 5, rows.length)
    return (
      <View style={{ width: '100%', marginBottom: 8 }}>
        <Text style={s.boxLabel}>{field.label.toUpperCase()}</Text>
        <View style={[s.table, { marginTop: 3 }]}>
          <View style={{ flexDirection: 'row' }}>
            <Text style={[s.th, { width: 26 }]}>#</Text>
            {field.columns.map((column, index) => (
              <Text key={column.key} style={[s.th, { flex: column.width ?? 1 }, index === field.columns.length - 1 ? { borderRightWidth: 0 } : {}]}>
                {column.label}
              </Text>
            ))}
          </View>
          {Array.from({ length: count }, (_, rowIndex) => (
            <View key={rowIndex} style={s.tr}>
              <Text style={[s.td, { width: 26, textAlign: 'center' }]}>{rows[rowIndex] ? rowIndex + 1 : ''}</Text>
              {field.columns.map((column, index) => (
                <Text key={column.key} style={[s.td, { flex: column.width ?? 1 }, index === field.columns.length - 1 ? { borderRightWidth: 0 } : {}]}>
                  {rows[rowIndex]?.[column.key] ?? ''}
                </Text>
              ))}
            </View>
          ))}
        </View>
      </View>
    )
  }
  if (field.type === 'signature') {
    return (
      <View style={{ width, paddingRight: 10, marginBottom: 8 }}>
        <View style={s.signSpace}>{typeof value === 'string' && value ? <Image src={value} style={s.signImage} /> : null}</View>
        <View style={{ borderBottomWidth: 0.75, borderBottomColor: LINE }} />
        <Text style={s.signCaption}>{field.label}</Text>
      </View>
    )
  }
  if (field.type === 'textarea') {
    return (
      <View style={{ width, paddingRight: 10, marginBottom: 6 }}>
        <Text style={s.boxLabel}>{field.label.toUpperCase()}</Text>
        <Ruled value={typeof value === 'string' ? value : ''} lines={field.lines ?? 3} />
      </View>
    )
  }
  return (
    <View style={{ width, paddingRight: 10, marginBottom: 7 }}>
      <Text style={[s.boxLabel, { fontSize: 7.5 }]}>{field.label.toUpperCase()}</Text>
      <Text style={[s.value, { marginTop: 2 }]}>{formatFormValue(field, value)}</Text>
    </View>
  )
}

function GenericForm({ schema, values, branding, logo, meta, blank = false }: FormPdfProps) {
  return (
    <Page size={schema.page.size} orientation={schema.page.orientation} style={s.page}>
      <Letterhead branding={branding} logo={logo} />
      <TitleRow title={meta.title.toUpperCase()} serialLabel={schema.serial?.label} serial={blank ? null : meta.controlNo} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {schema.fields.map((field) => (
          <GenericField key={field.key} field={field} values={values} blank={blank} />
        ))}
      </View>
      <Footer meta={meta} blank={blank} />
    </Page>
  )
}

const LAYOUTS = {
  elevator_request: ElevatorRequest,
  hot_work_permit: HotWorkPermit,
  tools_equipment_entry: ToolsEquipmentEntry,
  workers_access_permit: WorkersAccessPermit,
  generic: GenericForm,
} as const

/** A tenant form as a PDF document. */
export default function FormPdf(props: FormPdfProps) {
  const Layout = LAYOUTS[props.schema.layout] ?? GenericForm
  return (
    <Document title={props.meta.title} author={props.branding.corporation} producer="Tenant360">
      <Layout {...props} />
    </Document>
  )
}
