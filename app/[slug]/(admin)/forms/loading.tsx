import { ListSkeleton } from '@/components/layout/PageSkeletons'

export default function FormSubmissionsLoading() {
  return <ListSkeleton label="Loading form submissions…" columns={7} />
}
