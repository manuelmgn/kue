export default function AdminEditionEditorLoading() {
  return (
    <main className="w-full animate-pulse">
      <section className="border-b border-line px-4 py-5 sm:px-6 sm:py-6">
        <div className="flex items-center justify-between gap-2">
          <div className="h-3.5 w-36 bg-surface-elevated" />
          <div className="flex items-center gap-2">
            <div className="h-6 w-40 bg-surface-elevated" />
            <div className="h-6 w-24 bg-surface-elevated" />
          </div>
        </div>
        <div className="mt-4 space-y-2">
          <div className="h-3 w-44 bg-surface-elevated" />
          <div className="h-10 w-72 bg-surface-elevated" />
          <div className="h-4 w-32 bg-surface-elevated" />
        </div>
      </section>
      <div className="grid grid-cols-2 border-b border-line sm:grid-cols-4">
        <div className="h-11 border-r border-line bg-surface" />
        <div className="h-11 border-r border-line bg-bg" />
        <div className="h-11 border-r border-line bg-bg" />
        <div className="h-11 bg-bg" />
      </div>
      <div className="space-y-4 px-5 py-6 sm:px-6">
        <div className="h-4 w-48 bg-surface-elevated" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="h-10 bg-surface" />
          <div className="h-10 bg-surface" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="h-10 bg-surface" />
          <div className="h-10 bg-surface" />
          <div className="h-10 bg-surface" />
        </div>
      </div>
    </main>
  );
}
