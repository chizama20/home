import { Skeleton } from "@/components/ui/skeleton";

const ROWS = 4;
const DAYS = 7;

// Same boxes, and the same switch, as the grid (a container at least 56rem
// wide) and the day list (narrower), so nothing jumps when the week arrives.
export const WeekSkeleton = () => (
  <div aria-busy="true" className="@container/week">
    <span role="status" className="sr-only">
      Loading shifts
    </span>
    <div className="hidden overflow-hidden rounded-lg border border-border bg-card @4xl/week:block">
      <div className="flex border-b border-border">
        <div className="w-44 shrink-0 border-r border-border px-3 py-2">
          <Skeleton className="h-4 w-14" />
        </div>
        {Array.from({ length: DAYS }, (_, i) => (
          <div key={i} className="flex-1 px-2 py-2">
            <Skeleton className="h-4 w-12" />
          </div>
        ))}
      </div>
      {Array.from({ length: ROWS }, (_, row) => (
        <div key={row} className="flex border-b border-border last:border-b-0">
          <div className="w-44 shrink-0 space-y-1.5 px-3 py-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3 w-10" />
          </div>
          {Array.from({ length: DAYS }, (_, day) => (
            <div key={day} className="flex min-h-14 flex-1 border-l border-border p-1">
              {(row + day) % 3 === 0 && <Skeleton className="h-7 w-full" />}
            </div>
          ))}
        </div>
      ))}
    </div>
    <div className="max-w-3xl space-y-3 @4xl/week:hidden">
      <Skeleton className="h-14 w-full rounded-lg" />
      <div className="divide-y divide-border rounded-lg border border-border bg-card">
        {Array.from({ length: ROWS }, (_, row) => (
          <div key={row} className="flex items-start gap-2 py-3 pr-2 pl-4">
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-12 w-full" />
            </div>
            <Skeleton className="size-11" />
          </div>
        ))}
      </div>
    </div>
  </div>
);
