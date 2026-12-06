'use client';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="max-w-lg mx-auto mt-16 bg-white border rounded-xl p-6 space-y-4">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-sm text-stone-600">The page could not be loaded. Please try again.</p>
      {error.digest && <p className="text-xs text-stone-400">Reference: {error.digest}</p>}
      <button onClick={reset} className="w-full bg-stone-900 text-white rounded-lg py-3">
        Try again
      </button>
    </div>
  );
}
