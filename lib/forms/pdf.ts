import React, { type JSXElementConstructor, type ReactElement } from 'react'
import { renderToBuffer, type DocumentProps } from '@react-pdf/renderer'
import FormPdf, { type FormPdfProps } from '@/components/pdf/forms/FormPdf'

type PdfElement = ReactElement<DocumentProps, string | JSXElementConstructor<unknown>>

/** Renders a tenant form (or a blank form) to PDF bytes. No database access: callers load the data. */
export async function renderFormPdfBuffer(props: FormPdfProps): Promise<Buffer> {
  const element = React.createElement(FormPdf, props) as unknown as PdfElement
  return Buffer.from(await renderToBuffer(element))
}

/** A safe download name: `Workers-Access-Permit-0014078.pdf`. */
export function formPdfFileName(title: string, controlNo?: string | null) {
  const base = title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'form'
  return `${base}${controlNo ? `-${controlNo.replace(/[^A-Za-z0-9-]+/g, '')}` : ''}.pdf`
}
