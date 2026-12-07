'use client';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="session-empty animate-in">
      <h1 className="page-title">Something went wrong</h1>
      <p>The page could not be loaded. Please try again.</p>
      {error.digest && (
        <p className="text-xs">
          Reference: {error.digest}
        </p>
      )}
      <button onClick={reset} className="btn-primary mt-2">
        Try again
      </button>
    </div>
  );
}
