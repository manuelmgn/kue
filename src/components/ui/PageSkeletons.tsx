function Bar({ className }: { className: string }) {
  return <div aria-hidden="true" className={`bg-surface-elevated ${className}`} />;
}

export function HomeSkeleton() {
  return (
    <div
      aria-busy="true"
      className="w-full min-h-[calc(100dvh-3rem)] animate-pulse motion-reduce:animate-none sm:min-h-dvh"
    >
      <div className="border-b border-line">
        <div className="flex h-10 items-center justify-between border-b border-line bg-surface px-4 sm:px-6">
          <Bar className="h-3 w-36" />
          <Bar className="h-3 w-20" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 tablet-h:grid-cols-[1.35fr_1fr_1fr]">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className={`flex flex-col justify-between gap-5 border-b border-line p-4 sm:border-r sm:p-5 tablet-h:border-b-0 ${
                idx === 0 ? "border-l-4 border-l-acid bg-surface" : ""
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <Bar className="h-2.5 w-20" />
                  <Bar className="h-4 w-14" />
                </div>
                <Bar className="mt-3 h-9 w-3/4" />
                <Bar className="mt-2.5 h-4 w-1/2" />
              </div>
              <div className="flex items-center justify-between border-t border-line pt-2.5">
                <Bar className="h-3 w-20" />
                <Bar className="h-3 w-16" />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 tablet-h:grid-cols-[1.15fr_1fr]">
        <div className="border-b border-line tablet-h:border-r tablet-h:border-b-0">
          <div className="flex h-10 items-center justify-between border-b border-line bg-surface px-4 sm:px-6">
            <Bar className="h-3 w-40" />
            <Bar className="h-3 w-16" />
          </div>
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="flex items-center gap-3.5 border-b border-line px-4 py-3.5 sm:px-6"
            >
              <Bar className="h-10 w-10 shrink-0" />
              <div className="flex-1">
                <Bar className="h-3 w-28" />
                <Bar className="mt-2 h-4 w-48" />
              </div>
              <Bar className="h-6 w-12 shrink-0" />
            </div>
          ))}
        </div>

        <div className="flex flex-col">
          <div className="flex h-10 items-center justify-between border-b border-line bg-surface px-4 sm:px-6">
            <Bar className="h-3 w-32" />
            <Bar className="h-3 w-6" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 tablet-h:grid-cols-1 desktop:grid-cols-2">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="flex items-center gap-3.5 border-b border-line px-4 py-3.5 sm:border-r sm:px-5 tablet-h:border-r-0 desktop:border-r"
              >
                <Bar className="h-11 w-11 shrink-0" />
                <div className="flex-1">
                  <Bar className="h-3 w-24" />
                  <Bar className="mt-2 h-4 w-32" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function FestivalsSkeleton() {
  return (
    <div aria-busy="true" className="w-full animate-pulse motion-reduce:animate-none">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line px-4 pt-5 pb-4 sm:px-6 sm:pt-7 sm:pb-5">
        <div>
          <Bar className="h-10 w-52 sm:h-12 sm:w-64" />
          <Bar className="mt-2.5 h-4 w-64 sm:w-80" />
        </div>
        <Bar className="h-10 w-40" />
      </div>
      <div className="flex h-10 items-center border-b border-line bg-surface px-4 sm:px-6">
        <Bar className="h-3 w-36" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 desktop:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div
            key={idx}
            className="flex flex-col justify-between gap-6 border-b border-line p-5 sm:border-r"
          >
            <div>
              <Bar className="h-3 w-24" />
              <Bar className="mt-3 h-8 w-3/4" />
              <Bar className="mt-2 h-4 w-1/2" />
            </div>
            <div className="flex items-center justify-between border-t border-line pt-3">
              <Bar className="h-3 w-20" />
              <Bar className="h-3 w-16" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function FestivalHeaderSkeleton() {
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 px-4 pt-5 pb-4 sm:px-6 sm:pt-7 sm:pb-5">
        <div>
          <Bar className="h-10 w-60 sm:h-14 sm:w-80" />
          <Bar className="mt-2.5 h-4 w-44" />
        </div>
      </div>
      <div className="sticky top-[var(--kue-sticky-top)] z-30 flex h-11 items-center gap-2 border-y border-line bg-surface px-4 sm:px-6">
        <Bar className="h-4 w-20" />
        <Bar className="h-4 w-20" />
        <Bar className="h-4 w-20" />
        <Bar className="h-4 w-20" />
      </div>
    </>
  );
}

export function FestivalSummarySkeleton() {
  return (
    <div aria-busy="true" className="w-full animate-pulse motion-reduce:animate-none">
      <FestivalHeaderSkeleton />
      <div className="grid grid-cols-1 tablet-h:grid-cols-2">
        {[0, 1].map((col) => (
          <div key={col} className="border-b border-line tablet-h:border-r">
            <div className="flex h-10 items-center border-b border-line bg-surface px-4 sm:px-6">
              <Bar className="h-3 w-36" />
            </div>
            {[0, 1, 2, 3].map((row) => (
              <div
                key={row}
                className="flex items-center gap-3.5 border-b border-line px-4 py-3.5 sm:px-6"
              >
                <Bar className="h-11 w-11 shrink-0" />
                <div className="flex-1">
                  <Bar className="h-3 w-24" />
                  <Bar className="mt-2 h-4 w-40" />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function FestivalCartelSkeleton() {
  return (
    <div aria-busy="true" className="w-full animate-pulse motion-reduce:animate-none">
      <FestivalHeaderSkeleton />
      <div className="flex h-12 items-center justify-between gap-4 border-b border-line bg-bg px-4 sm:px-6">
        <Bar className="h-7 w-48 sm:w-72" />
        <div className="flex items-center gap-2">
          <Bar className="h-7 w-20" />
          <Bar className="h-7 w-20" />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 tablet-h:grid-cols-3 desktop:grid-cols-4 wide:grid-cols-5">
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((idx) => (
          <div key={idx} className="flex flex-col gap-3.5 border-b border-line p-4 sm:border-r">
            <div className="flex items-center justify-between">
              <Bar className="h-3 w-24" />
              <Bar className="h-5 w-10" />
            </div>
            <Bar className="aspect-[16/10] w-full" />
            <Bar className="h-6 w-3/4" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function FestivalListSectionSkeleton() {
  return (
    <div aria-busy="true" className="w-full animate-pulse motion-reduce:animate-none">
      <FestivalHeaderSkeleton />
      <div className="flex h-11 items-center gap-3 border-b border-line bg-bg px-4 sm:px-6">
        <Bar className="h-6 w-28" />
        <Bar className="h-6 w-24" />
        <Bar className="h-6 w-24" />
      </div>
      <div>
        {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
          <div
            key={idx}
            className="flex items-center justify-between gap-4 border-b border-line px-4 py-4 sm:px-6"
          >
            <div className="flex-1">
              <Bar className="h-3 w-32" />
              <Bar className="mt-2 h-5 w-52" />
            </div>
            <Bar className="h-6 w-16 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function GenericPageSkeleton() {
  return (
    <div aria-busy="true" className="w-full animate-pulse motion-reduce:animate-none">
      <div className="border-b border-line px-4 pt-5 pb-4 sm:px-6 sm:pt-7 sm:pb-5">
        <Bar className="h-10 w-48 sm:h-12 sm:w-64" />
        <Bar className="mt-2.5 h-4 w-72" />
      </div>
      <div className="flex h-11 items-center gap-3 border-b border-line bg-surface px-4 sm:px-6">
        <Bar className="h-5 w-32" />
        <Bar className="h-5 w-24" />
      </div>
      <div>
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div key={idx} className="flex items-center gap-4 border-b border-line px-4 py-4 sm:px-6">
            <Bar className="h-11 w-11 shrink-0" />
            <div className="flex-1">
              <Bar className="h-3.5 w-36" />
              <Bar className="mt-2 h-4 w-56" />
            </div>
            <Bar className="h-7 w-16 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}
