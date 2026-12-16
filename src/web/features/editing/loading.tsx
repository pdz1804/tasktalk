import { Skeleton } from '../../components/ui/skeleton.tsx'

export function LoadingFields() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-3">
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-8 w-2/3" />
    </div>
  )
}
