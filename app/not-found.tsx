import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="session-empty animate-in">
      <h1 className="page-title">Page not found</h1>
      <p>That page does not exist.</p>
      <Link href="/sessions" className="btn-primary mt-2">
        Back to sessions
      </Link>
    </div>
  );
}
