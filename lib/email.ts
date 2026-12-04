import nodemailer from 'nodemailer'
import { escapeHtml, escapeMultiline, safeHref } from '@/lib/html'

function createTransporter() {
  const user = process.env.GMAIL_USER
  const pass = process.env.GMAIL_APP_PASSWORD
  if (!user || !pass) throw new Error('GMAIL_USER or GMAIL_APP_PASSWORD env vars are not set')

  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  })
}

export async function sendReceiptEmail({
  tenantEmail,
  tenantName,
  woNumber,
  propertyName,
  pdfBuffer,
}: {
  tenantEmail: string
  tenantName: string
  woNumber: string
  propertyName: string
  pdfBuffer: Buffer
}) {
  const transporter = createTransporter()
  await transporter.sendMail({
    from: `"Tenant360" <${process.env.GMAIL_USER}>`,
    to: tenantEmail,
    subject: `Signed Receipt: ${woNumber} — ${propertyName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #15803d; padding: 24px; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 22px;">Tenant360</h1>
          <p style="color: #bbf7d0; margin: 4px 0 0;">Tenant360 — Signed Acknowledgement Receipt</p>
        </div>
        <div style="padding: 32px 24px; background: #f9fafb;">
          <p>Dear ${escapeHtml(tenantName)},</p>
          <p>Thank you for signing off on work order <strong>${escapeHtml(woNumber)}</strong> for <strong>${escapeHtml(propertyName)}</strong>.</p>
          <p>Please find your tamper-evident acknowledgement receipt attached to this email as a PDF. Keep it for your records.</p>
          <p style="color: #6b7280; font-size: 14px;">If you have any questions or concerns, please contact Tenant360 directly.</p>
        </div>
        <div style="padding: 16px 24px; background: #e5e7eb; text-align: center;">
          <p style="color: #6b7280; font-size: 12px; margin: 0;">© ${new Date().getFullYear()} Tenant360 · Tenant360</p>
        </div>
      </div>
    `,
    attachments: [
      {
        filename: `${woNumber}-receipt.pdf`,
        content: pdfBuffer,
        contentType: 'application/pdf',
      },
    ],
  })
}

export async function sendSignOffEmail({
  tenantEmail,
  tenantName,
  woNumber,
  propertyName,
  token,
}: {
  tenantEmail: string
  tenantName: string
  woNumber: string
  propertyName: string
  token: string
}) {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
  if (!appUrl) throw new Error('NEXT_PUBLIC_APP_URL is not set')
  const signOffUrl = `${appUrl}/sign-off/${token}`

  const transporter = createTransporter()
  await transporter.sendMail({
    from: `"Tenant360" <${process.env.GMAIL_USER}>`,
    to: tenantEmail,
    subject: `Action Required: Please sign off on ${woNumber} ${propertyName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #1d4ed8; padding: 24px; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 22px;">Tenant360</h1>
          <p style="color: #bfdbfe; margin: 4px 0 0;">Tenant360  Maintenance Sign-Off</p>
        </div>
        <div style="padding: 32px 24px; background: #f9fafb;">
          <p>Dear ${escapeHtml(tenantName)},</p>
          <p>Maintenance work order <strong>${escapeHtml(woNumber)}</strong> for <strong>${escapeHtml(propertyName)}</strong> has been completed and requires your sign-off.</p>
          <p>Please review the completed work and provide your digital signature using the secure link below:</p>
          <div style="text-align: center; margin: 32px 0;">
            <a href="${signOffUrl}" style="background: #2563eb; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-size: 16px; font-weight: bold;">
              Review &amp; Sign Off
            </a>
          </div>
          <p style="color: #6b7280; font-size: 14px;">This link expires in 48 hours. If you have concerns about the work performed, you can raise them directly on the sign-off page.</p>
          <p style="color: #6b7280; font-size: 14px;">If you did not expect this email, please contact Tenant360 immediately.</p>
        </div>
        <div style="padding: 16px 24px; background: #e5e7eb; text-align: center;">
          <p style="color: #6b7280; font-size: 12px; margin: 0;">© ${new Date().getFullYear()} Tenant360 · Tenant360</p>
        </div>
      </div>
    `,
  })
}

export async function sendInviteEmail({
  toEmail,
  toName,
  propertyName,
  token,
  invitedBy,
  scope = 'property',
}: {
  toEmail: string
  toName?: string
  /** The property, or for an organization invitation the organization. */
  propertyName: string
  token: string
  invitedBy?: string
  /** Organization invitations make the recipient an Org Admin of every property of the organization. */
  scope?: 'property' | 'organization'
}) {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
  if (!appUrl) throw new Error('NEXT_PUBLIC_APP_URL is not set')
  const inviteUrl = `${appUrl}/invite/${token}`
  const greeting = toName ? `Hi ${escapeHtml(toName)},` : 'Hi,'
  const name = escapeHtml(propertyName)
  const isOrganization = scope === 'organization'
  const inviter = invitedBy ? `<strong>${escapeHtml(invitedBy)}</strong> has invited you` : 'You have been invited'
  const intro = isOrganization
    ? `${inviter} to administer <strong>${name}</strong> on Tenant360. As an organization administrator you manage every property of ${name}.`
    : `${inviter} to join <strong>${name}</strong> on Tenant360.`

  const transporter = createTransporter()
  await transporter.sendMail({
    from: `"Tenant360" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject: isOrganization
      ? `You've been invited to administer ${propertyName} on Tenant360`
      : `You've been invited to ${propertyName} on Tenant360`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #1d4ed8; padding: 24px; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 22px;">Tenant360</h1>
          <p style="color: #bfdbfe; margin: 4px 0 0;">${isOrganization ? 'Organization Access Invitation' : 'Property Access Invitation'}</p>
        </div>
        <div style="padding: 32px 24px; background: #f9fafb;">
          <p>${greeting}</p>
          <p>${intro}</p>
          <p>Click the button below to accept your invitation and set up your account. This link expires in <strong>7 days</strong>.</p>
          <div style="text-align: center; margin: 32px 0;">
            <a href="${inviteUrl}" style="background: #2563eb; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-size: 16px; font-weight: bold;">
              Accept Invitation
            </a>
          </div>
          <p style="color: #6b7280; font-size: 14px;">If you already have a Tenant360 account, you will be added to this ${isOrganization ? 'organization' : 'property'} automatically.</p>
          <p style="color: #6b7280; font-size: 14px;">If you did not expect this invitation, you can safely ignore this email.</p>
        </div>
        <div style="padding: 16px 24px; background: #e5e7eb; text-align: center;">
          <p style="color: #6b7280; font-size: 12px; margin: 0;">© ${new Date().getFullYear()} Tenant360 · Tenant360</p>
        </div>
      </div>
    `,
  })
}

export async function sendCostingApprovalConfirmationEmail({
  toEmail,
  toName,
  woNumber,
  propertyName,
  grandTotal,
  labourTotal,
  materialsTotal,
  subcontractorTotal,
  notes,
  approvedAt,
}: {
  toEmail: string
  toName?: string
  woNumber: string
  propertyName: string
  grandTotal: number
  labourTotal: number
  materialsTotal: number
  subcontractorTotal: number
  notes?: string | null
  approvedAt: string
}) {
  const greeting = toName ? `Dear ${escapeHtml(toName)},` : 'Dear Tenant,'
  const fmt = (n: number) => `₱${n.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`
  const dateStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(approvedAt))

  const transporter = createTransporter()
  await transporter.sendMail({
    from: `"Tenant360" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject: `Cost Estimate Approved: ${woNumber} — ${propertyName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #15803d; padding: 24px; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 22px;">Tenant360</h1>
          <p style="color: #bbf7d0; margin: 4px 0 0;">Tenant360 — Cost Estimate Approved</p>
        </div>
        <div style="padding: 32px 24px; background: #f9fafb;">
          <p>${greeting}</p>
          <p>You have approved the cost estimate for work order <strong>${escapeHtml(woNumber)}</strong> at <strong>${escapeHtml(propertyName)}</strong> on <strong>${dateStr} (PHT)</strong>.</p>
          <p>Below is your approved cost breakdown for your records:</p>
          <table style="width:100%; border-collapse: collapse; margin: 20px 0; font-size: 14px;">
            <tr style="background: #f3f4f6;">
              <td style="padding: 10px 12px; border: 1px solid #e5e7eb;">Labour</td>
              <td style="padding: 10px 12px; border: 1px solid #e5e7eb; text-align: right;">${fmt(labourTotal)}</td>
            </tr>
            <tr>
              <td style="padding: 10px 12px; border: 1px solid #e5e7eb;">Materials</td>
              <td style="padding: 10px 12px; border: 1px solid #e5e7eb; text-align: right;">${fmt(materialsTotal)}</td>
            </tr>
            <tr style="background: #f3f4f6;">
              <td style="padding: 10px 12px; border: 1px solid #e5e7eb;">Subcontractor</td>
              <td style="padding: 10px 12px; border: 1px solid #e5e7eb; text-align: right;">${fmt(subcontractorTotal)}</td>
            </tr>
            <tr style="font-weight: bold;">
              <td style="padding: 10px 12px; border: 1px solid #e5e7eb; background: #f0fdf4;">Total</td>
              <td style="padding: 10px 12px; border: 1px solid #e5e7eb; background: #f0fdf4; text-align: right; color: #15803d;">${fmt(grandTotal)}</td>
            </tr>
          </table>
          ${notes ? `<p style="color: #6b7280; font-size: 14px;"><em>Notes: ${escapeHtml(notes)}</em></p>` : ''}
          <p style="color: #6b7280; font-size: 14px;">Work on your request will now proceed. You will be notified again when the work is complete and requires your sign-off.</p>
          <p style="color: #6b7280; font-size: 14px;">If you have any questions, please contact Tenant360 directly.</p>
        </div>
        <div style="padding: 16px 24px; background: #e5e7eb; text-align: center;">
          <p style="color: #6b7280; font-size: 12px; margin: 0;">© ${new Date().getFullYear()} Tenant360 · Tenant360</p>
        </div>
      </div>
    `,
  })
}

export async function sendMentionEmail({
  toEmail,
  toName,
  fromName,
  woNumber,
  propertyName,
  message,
  woLink,
}: {
  toEmail: string
  toName: string
  fromName: string
  woNumber: string
  propertyName: string
  message: string
  woLink: string
}) {
  const transporter = createTransporter()
  await transporter.sendMail({
    from: `"Tenant360" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject: `${fromName} mentioned you in ${woNumber} — ${propertyName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #1d4ed8; padding: 24px; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 22px;">Tenant360</h1>
          <p style="color: #bfdbfe; margin: 4px 0 0;">Tenant360 — You were mentioned</p>
        </div>
        <div style="padding: 32px 24px; background: #f9fafb;">
          <p>Hi <strong>${escapeHtml(toName)}</strong>,</p>
          <p><strong>${escapeHtml(fromName)}</strong> mentioned you in a comment on work order <strong>${escapeHtml(woNumber)}</strong> (${escapeHtml(propertyName)}):</p>
          <div style="background: white; border-left: 4px solid #2563eb; padding: 12px 16px; margin: 20px 0; border-radius: 0 8px 8px 0;">
            <p style="margin: 0; color: #374151; font-size: 15px;">${escapeMultiline(message)}</p>
          </div>
          <div style="text-align: center; margin: 32px 0;">
            <a href="${safeHref(woLink)}" style="background: #2563eb; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-size: 16px; font-weight: bold;">
              View Work Order
            </a>
          </div>
          <p style="color: #6b7280; font-size: 14px;">You can reply directly in the Tenant360 portal.</p>
        </div>
        <div style="padding: 16px 24px; background: #e5e7eb; text-align: center;">
          <p style="color: #6b7280; font-size: 12px; margin: 0;">© ${new Date().getFullYear()} Tenant360 · Tenant360</p>
        </div>
      </div>
    `,
  })
}

export async function sendCostingApprovalEmail({
  toEmail,
  toName,
  woNumber,
  propertyName,
  grandTotal,
  token,
}: {
  toEmail: string
  toName?: string
  woNumber: string
  propertyName: string
  grandTotal: number
  token: string
}) {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
  if (!appUrl) throw new Error('NEXT_PUBLIC_APP_URL is not set')
  const approvalUrl = `${appUrl}/costing-approval/${token}`
  const greeting = toName ? `Dear ${escapeHtml(toName)},` : 'Dear Tenant,'

  const transporter = createTransporter()
  await transporter.sendMail({
    from: `"Tenant360" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject: `Cost Approval Required: ${woNumber}  ${propertyName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #1d4ed8; padding: 24px; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 22px;">Tenant360</h1>
          <p style="color: #bfdbfe; margin: 4px 0 0;">Tenant360  Cost Estimate Approval</p>
        </div>
        <div style="padding: 32px 24px; background: #f9fafb;">
          <p>${greeting}</p>
          <p>A cost estimate has been prepared for work order <strong>${escapeHtml(woNumber)}</strong> at <strong>${escapeHtml(propertyName)}</strong>.</p>
          <p>The total estimated cost is <strong>‚${grandTotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</strong>. Please review the full breakdown and approve or reject using the link below.</p>
          <div style="text-align: center; margin: 32px 0;">
            <a href="${approvalUrl}" style="background: #16a34a; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-size: 16px; font-weight: bold;">
              Review Cost Estimate
            </a>
          </div>
          <p style="color: #6b7280; font-size: 14px;">This approval link expires in 7 days. Approving this estimate authorises the work to proceed.</p>
          <p style="color: #6b7280; font-size: 14px;">If you have questions, please contact Tenant360 directly.</p>
        </div>
        <div style="padding: 16px 24px; background: #e5e7eb; text-align: center;">
          <p style="color: #6b7280; font-size: 12px; margin: 0;">© ${new Date().getFullYear()} Tenant360 · Tenant360</p>
        </div>
      </div>
    `,
  })
}

export async function sendCancellationEmail({
  toEmail,
  toName,
  woNumber,
  propertyName,
  stage,
  reason,
}: {
  toEmail: string
  toName?: string | null
  woNumber: string
  propertyName: string
  stage: 'submission' | 'inspection' | 'costing'
  reason: string
}) {
  const greeting = toName ? `Dear ${escapeHtml(toName)},` : 'Dear Tenant,'
  const stageLabel = stage === 'costing' ? 'cost estimate' : stage === 'submission' ? 'request' : 'inspection'

  const transporter = createTransporter()
  await transporter.sendMail({
    from: `"Tenant360" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject: `Service Report Cancelled: ${woNumber} — ${propertyName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #b91c1c; padding: 24px; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 22px;">Tenant360</h1>
          <p style="color: #fecaca; margin: 4px 0 0;">Service Report Cancelled</p>
        </div>
        <div style="padding: 32px 24px; background: #f9fafb;">
          <p>${greeting}</p>
          <p>Your service report <strong>${escapeHtml(woNumber)}</strong> for <strong>${escapeHtml(propertyName)}</strong> was cancelled after the ${stageLabel} stage.</p>
          <div style="background: white; border-left: 4px solid #dc2626; padding: 12px 16px; margin: 20px 0; border-radius: 0 8px 8px 0;">
            <p style="margin: 0 0 4px; color: #6b7280; font-size: 12px; text-transform: uppercase;">Reason</p>
            <p style="margin: 0; color: #374151; font-size: 15px;">${escapeHtml(reason).replace(/\n/g, '<br>')}</p>
          </div>
          <p style="color: #6b7280; font-size: 14px;">If you still need this work done, you can submit a new service report from your tenant portal or contact Tenant360 directly.</p>
        </div>
        <div style="padding: 16px 24px; background: #e5e7eb; text-align: center;">
          <p style="color: #6b7280; font-size: 12px; margin: 0;">© ${new Date().getFullYear()} Tenant360 · Tenant360</p>
        </div>
      </div>
    `,
  })
}

/**
 * An announcement to its email recipients (D35). Recipients are in BCC (they never see each other's addresses);
 * callers send batches of at most 50. `bodyHtml` must already be escaped (lib/rich-text/email.ts).
 */
export async function sendAnnouncementEmail({
  bcc,
  propertyName,
  title,
  authorName,
  bodyHtml,
  bodyText,
  postUrl,
  attachmentCount,
}: {
  bcc: string[]
  propertyName: string
  title: string
  authorName: string | null
  bodyHtml: string
  bodyText: string
  postUrl: string
  attachmentCount: number
}) {
  const transporter = createTransporter()
  const from = process.env.GMAIL_USER as string
  await transporter.sendMail({
    from: { name: `${propertyName} via Tenant360`.slice(0, 120), address: from },
    to: { name: `${propertyName} tenants`.slice(0, 120), address: from },
    bcc,
    subject: `${title} — ${propertyName}`,
    text: `${title}\n\n${bodyText}\n\n${attachmentCount ? `${attachmentCount} attachment(s) in the Tenant Portal.\n` : ''}Read it in the Tenant Portal: ${postUrl}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #15803d; padding: 24px; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 22px;">Tenant360</h1>
          <p style="color: #bbf7d0; margin: 4px 0 0;">Announcement from ${escapeHtml(propertyName)}</p>
        </div>
        <div style="padding: 32px 24px; background: #f9fafb;">
          <h2 style="margin: 0 0 4px; color: #111827; font-size: 20px;">${escapeHtml(title)}</h2>
          ${authorName ? `<p style="margin: 0 0 20px; color: #6b7280; font-size: 13px;">Posted by ${escapeHtml(authorName)}</p>` : '<div style="height: 16px;"></div>'}
          ${bodyHtml}
          ${attachmentCount ? `<p style="color: #6b7280; font-size: 14px;">${attachmentCount} attachment${attachmentCount === 1 ? '' : 's'} in the Tenant Portal.</p>` : ''}
          <div style="text-align: center; margin: 32px 0 8px;">
            <a href="${safeHref(postUrl)}" style="background: #15803d; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-size: 16px; font-weight: bold;">
              Open in the Tenant Portal
            </a>
          </div>
        </div>
        <div style="padding: 16px 24px; background: #e5e7eb; text-align: center;">
          <p style="color: #6b7280; font-size: 12px; margin: 0;">You receive this because your company is a tenant of ${escapeHtml(propertyName)}. © ${new Date().getFullYear()} Tenant360</p>
        </div>
      </div>
    `,
  })
}

/**
 * A tenant form notification (D38): requested, returned, approved, rejected or due soon. Recipients are in BCC.
 * `lines` are plain text (escaped here).
 */
export async function sendFormEmail({
  bcc,
  propertyName,
  subject,
  heading,
  lines,
  remarks,
  buttonLabel,
  link,
  tone = 'green',
}: {
  bcc: string[]
  propertyName: string
  subject: string
  heading: string
  lines: string[]
  remarks?: string | null
  buttonLabel: string
  link: string
  tone?: 'green' | 'amber' | 'red'
}) {
  if (bcc.length === 0) return
  const colors = { green: ['#15803d', '#bbf7d0'], amber: ['#b45309', '#fde68a'], red: ['#b91c1c', '#fecaca'] }[tone]
  const transporter = createTransporter()
  const from = process.env.GMAIL_USER as string
  await transporter.sendMail({
    from: { name: `${propertyName} via Tenant360`.slice(0, 120), address: from },
    to: { name: `${propertyName} tenants`.slice(0, 120), address: from },
    bcc,
    subject: `${subject} — ${propertyName}`,
    text: `${heading}\n\n${lines.join('\n')}${remarks ? `\n\nRemarks: ${remarks}` : ''}\n\n${buttonLabel}: ${link}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: ${colors[0]}; padding: 24px; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 22px;">Tenant360</h1>
          <p style="color: ${colors[1]}; margin: 4px 0 0;">${escapeHtml(propertyName)}</p>
        </div>
        <div style="padding: 32px 24px; background: #f9fafb;">
          <h2 style="margin: 0 0 16px; color: #111827; font-size: 19px;">${escapeHtml(heading)}</h2>
          ${lines.map((line) => `<p style="margin: 0 0 8px; color: #374151; font-size: 15px;">${escapeHtml(line)}</p>`).join('')}
          ${remarks ? `<div style="background: white; border-left: 4px solid ${colors[0]}; padding: 12px 16px; margin: 16px 0; border-radius: 0 8px 8px 0;"><p style="margin: 0 0 4px; color: #6b7280; font-size: 12px; text-transform: uppercase;">Remarks</p><p style="margin: 0; color: #374151; font-size: 15px;">${escapeMultiline(remarks)}</p></div>` : ''}
          <div style="text-align: center; margin: 28px 0 8px;">
            <a href="${safeHref(link)}" style="background: ${colors[0]}; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-size: 16px; font-weight: bold;">${escapeHtml(buttonLabel)}</a>
          </div>
        </div>
        <div style="padding: 16px 24px; background: #e5e7eb; text-align: center;">
          <p style="color: #6b7280; font-size: 12px; margin: 0;">© ${new Date().getFullYear()} Tenant360</p>
        </div>
      </div>
    `,
  })
}
