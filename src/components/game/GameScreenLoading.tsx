export function GameScreenLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen items-center justify-center bg-[#090b0e] text-sm text-zinc-400"
    >
      Loading workspace…
    </div>
  );
}
