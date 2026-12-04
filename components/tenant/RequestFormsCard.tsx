import Link from 'next/link'
import { ArrowRight, FileSignature } from 'lucide-react'
import { FORM_STATUS_LABELS, FORM_STATUS_STYLES, type FormStatus } from '@/lib/forms/status'
import { cn, formatPHTDateTime } from '@/lib/utils'

export interface RequestFormItem {
  id: string
  name: string
  status: FormStatus
  dueAt: string | null
  overdue: boolean
  actionNeeded: boolean
  href: string
}

/** Forms the property asked for on a service request (D38), on the tenant's request page. */
export default function RequestFormsCard({ items }: { items: RequestFormItem[] }) {
  if (items.length === 0) return null
  const open = items.filter((item) => item.actionNeeded).length
  return (
    <section className={cn('rounded-xl border bg-white p-5', open ? 'border-amber-200' : 'border-gray-200')} aria-labelledby="request-forms-title">
      <div className="flex items-start gap-3">
        <div className={cn('mt-0.5 rounded-lg p-2', open ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-500')}>
          <FileSignature className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 id="request-forms-title" className="text-sm font-semibold text-gray-900">Forms requested</h3>
          <p className="mt-0.5 text-sm text-gray-500">
            {open ? `The property management office needs ${open === 1 ? 'a form' : `${open} forms`} from you for this request.` : 'Forms the property management office asked for on this request.'}
          </p>
          <ul className="mt-3 divide-y divide-gray-100">
            {items.map((item) => (
              <li key={item.id}>
                <Link href={item.href} className="group flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-gray-900 group-hover:text-green-700">{item.name}</span>
                    {item.dueAt && (
                      <span className={cn('block text-xs', item.overdue ? 'font-medium text-red-700' : 'text-gray-500')}>
                        {item.overdue ? 'Overdue — was due ' : 'Due '}
                        {formatPHTDateTime(item.dueAt)}
                      </span>
                    )}
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', item.actionNeeded ? 'bg-amber-100 text-amber-800' : FORM_STATUS_STYLES[item.status])}>
                      {item.actionNeeded ? (item.status === 'returned' ? 'Revise' : 'Fill in') : FORM_STATUS_LABELS[item.status]}
                    </span>
                    <ArrowRight className="h-4 w-4 text-gray-300 group-hover:text-green-700" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
