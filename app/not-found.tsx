import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="max-w-lg mx-auto mt-16 bg-white border rounded-xl p-6 space-y-4">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="text-sm text-stone-600">That page does not exist.</p>
      <Link href="/sessions" className="block text-center bg-stone-900 text-white rounded-lg py-3">
        Back to sessions
      </Link>
    </div>
  );
}
