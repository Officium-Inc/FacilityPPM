import { ListSkeleton } from '@/components/layout/PageSkeletons'

export default function FormTemplatesLoading() {
  return <ListSkeleton label="Loading form templates…" columns={5} />
}
