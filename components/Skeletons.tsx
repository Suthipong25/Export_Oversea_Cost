export function RateCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-4" role="status" aria-label="กำลังโหลดข้อมูลค่าระวางเรือ">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 motion-safe:animate-pulse"
        >
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
            <div className="flex-1 space-y-3.5">
              <div className="flex flex-wrap gap-2">
                <div className="h-5 w-24 rounded bg-slate-200" />
                <div className="h-5 w-40 rounded bg-slate-200" />
                <div className="h-5 w-28 rounded bg-slate-100" />
              </div>
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-xl bg-slate-200 shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-5 w-36 rounded bg-slate-200" />
                  <div className="h-3.5 w-64 max-w-full rounded bg-slate-100" />
                </div>
              </div>
              <div className="h-12 w-full rounded-xl bg-slate-100" />
            </div>
            <div className="lg:border-l lg:border-slate-200 lg:pl-6 lg:w-44 space-y-2">
              <div className="h-3.5 w-28 rounded bg-slate-200 lg:ml-auto" />
              <div className="h-8 w-24 rounded bg-slate-200 lg:ml-auto" />
              <div className="h-3.5 w-32 rounded bg-slate-100 lg:ml-auto" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="bg-[#0A192F] border-b border-blue-900/60 h-[72px] px-4 sm:px-6 flex items-center">
        <div className="max-w-7xl mx-auto w-full flex items-center justify-between motion-safe:animate-pulse">
          <div className="h-9 w-48 rounded-xl bg-slate-700/70" />
          <div className="flex gap-2">
            <div className="h-9 w-28 rounded-lg bg-slate-700/70" />
            <div className="h-9 w-32 rounded-lg bg-blue-800/70" />
          </div>
        </div>
      </header>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex-1 w-full space-y-8">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-md p-6 sm:p-8 space-y-5 motion-safe:animate-pulse">
          <div className="space-y-2">
            <div className="h-7 w-72 max-w-full rounded bg-slate-200" />
            <div className="h-4 w-96 max-w-full rounded bg-slate-100" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
            <div className="md:col-span-3 h-[46px] rounded-xl bg-slate-100" />
            <div className="md:col-span-4 h-[46px] rounded-xl bg-slate-100" />
            <div className="md:col-span-2 h-[46px] rounded-xl bg-slate-100" />
            <div className="md:col-span-3 h-[46px] rounded-xl bg-slate-200" />
          </div>
        </div>
        <RateCardsSkeleton count={3} />
      </main>
    </div>
  );
}
