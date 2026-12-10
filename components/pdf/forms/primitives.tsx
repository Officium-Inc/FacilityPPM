import React from 'react'
import { Font, Image, Line as SvgLine, StyleSheet, Svg, Text, View } from '@react-pdf/renderer'
import { formatFormDate, formatFormDateTime, formatFormTime, formatWeekday } from '@/lib/forms/format'
import type { FormData, FormSchema } from '@/lib/forms/schema'
import type { FormLogo } from '@/lib/work-order-form-data'

/** Shared pieces of the tenant form PDFs (D38): styles, letterhead, title row, lines, signatures, footer. */

Font.registerHyphenationCallback((word) => [word])

/** One style object of a react-pdf element. */
export type Style = Exclude<NonNullable<React.ComponentProps<typeof View>['style']>, unknown[]>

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
  /** Document forms: their images as data URLs, by stored URL (loaded by the server before rendering). */
  images?: Record<string, string>
}

export const RED = '#a61c1c'
export const LINE = '#111827'
export const GRID = '#6b7280'

export const s = StyleSheet.create({
  page: { fontFamily: 'Helvetica', fontSize: 9, color: '#111827', paddingTop: 26, paddingHorizontal: 34, paddingBottom: 40 },
  times: { fontFamily: 'Times-Roman' },
  letterhead: { alignItems: 'center', marginBottom: 6, position: 'relative' },
  logo: { position: 'absolute', left: 0, top: 0, objectFit: 'contain' },
  corporation: { fontFamily: 'Helvetica-Bold', fontSize: 16, textAlign: 'center' },
  corporationTimes: { fontFamily: 'Times-Bold', fontSize: 17, textAlign: 'center' },
  headLine: { fontSize: 8.5, textAlign: 'center', marginTop: 1.5 },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8, marginBottom: 10 },
  titleSide: { flex: 1 },
  title: { fontFamily: 'Helvetica-Bold', fontSize: 14, textAlign: 'center' },
  serial: { flex: 1, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'flex-end' },
  serialLabel: { fontFamily: 'Helvetica-Bold', fontSize: 10, marginRight: 4 },
  serialValue: { fontFamily: 'Helvetica-Bold', fontSize: 14, color: RED },
  row: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 7 },
  label: { fontFamily: 'Helvetica-Bold', fontSize: 9, marginRight: 4 },
  value: { flex: 1, borderBottomWidth: 0.75, borderBottomColor: LINE, minHeight: 12, fontSize: 9.5, paddingBottom: 1 },
  // A value of a fixed width (give it a width): no flex, which would collapse it to nothing in react-pdf
  valueFixed: { borderBottomWidth: 0.75, borderBottomColor: LINE, minHeight: 12, fontSize: 9.5, paddingBottom: 1 },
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
  footer: { position: 'absolute', left: 34, right: 34, bottom: 16, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7, color: '#6b7280', borderTopWidth: 0.5, borderTopColor: '#d1d5db', paddingTop: 4 },
  approvedStamp: { fontFamily: 'Helvetica-Bold', color: '#15803d' },
})

/** Helpers that read a value as text (blank forms print nothing). */
export function reader(values: FormData, blank: boolean) {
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

export const LOGO_BOX = { width: 90, height: 42 }

export function Letterhead({ branding, logo, times = false }: { branding: FormPdfBranding; logo: FormLogo | null; times?: boolean }) {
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

export function TitleRow({ title, serialLabel, serial, times = false }: { title: string; serialLabel?: string; serial?: string | null; times?: boolean }) {
  return (
    // Title centred between two equal sides; the control number sits in the right one (never over the title)
    <View style={s.titleRow}>
      <View style={s.titleSide} />
      {title ? <Text style={[s.title, times ? { fontFamily: 'Times-Bold', fontSize: 18, textDecoration: 'underline' } : {}]}>{title}</Text> : null}
      <View style={s.serial}>
        {serialLabel ? <Text style={s.serialLabel}>{serialLabel}</Text> : null}
        {serialLabel ? <Text style={s.serialValue}>{serial ?? ''}</Text> : null}
      </View>
    </View>
  )
}

export function Line({ label, value, labelWidth, style }: { label: string; value: string; labelWidth?: number; style?: Style }) {
  return (
    <View style={[s.row, style ?? {}]}>
      <Text style={[s.label, labelWidth ? { width: labelWidth } : {}]}>{label}</Text>
      <Text style={s.value}>{value}</Text>
    </View>
  )
}

/** Text over a number of ruled lines (empty lines on blank forms). */
export function Ruled({ value, lines }: { value: string; lines: number }) {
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

export function Signature({ label, name, signature, caption, role, style }: { label: string; name: string; signature?: string | null; caption?: string; role?: string; style?: Style }) {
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

/** A box, crossed when checked (drawn as lines: a text "X" inside the small box is not reliably laid out). */
export function CheckBox({ checked }: { checked: boolean }) {
  return (
    <View style={s.checkbox}>
      {checked ? (
        <Svg width={7} height={7} viewBox="0 0 7 7">
          <SvgLine x1={0.6} y1={0.6} x2={6.4} y2={6.4} strokeWidth={1.2} stroke={LINE} />
          <SvgLine x1={6.4} y1={0.6} x2={0.6} y2={6.4} strokeWidth={1.2} stroke={LINE} />
        </Svg>
      ) : null}
    </View>
  )
}

/** The submission line at the bottom of every page; `style` moves it (document forms place it by their margins). */
export function Footer({ meta, blank, style }: { meta: FormPdfMeta; blank?: boolean; style?: { left?: number; right?: number; bottom?: number } }) {
  if (blank) return null
  const left = [meta.companyName, meta.submittedAt ? `Submitted ${meta.submittedAt}` : null, meta.revision > 1 ? `Revision ${meta.revision}` : null]
    .filter(Boolean)
    .join(' · ')
  return (
    <View style={style ? [s.footer, style] : s.footer} fixed>
      <Text>{left || ' '}</Text>
      <Text style={meta.approved ? s.approvedStamp : {}}>
        {meta.approved && meta.decidedBy
          ? `Approved by ${meta.decidedBy}${meta.decidedAt ? ` on ${meta.decidedAt}` : ''}`
          : meta.statusLabel ?? ''}
      </Text>
    </View>
  )
}
