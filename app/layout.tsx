import './globals.css';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { me } from '@/lib/auth';
export const metadata = { title: 'Class sessions' };
export default async function L({ children }: { children: React.ReactNode }) {
  const u = await me();
  return (
    <html lang="en"><body className="bg-stone-50 text-stone-900 min-h-screen">
      {u && <nav className="bg-white border-b px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <Link href="/sessions" className="font-semibold">Sessions</Link>
        {u.role === 'admin' && <><Link href="/admin/sessions">Manage sessions</Link><Link href="/admin/students">Students</Link></>}
        <form className="ml-auto" action={async () => { 'use server'; (await cookies()).delete('s'); redirect('/login'); }}>
          <button className="underline">Log out ({u.name})</button></form>
      </nav>}
      <main className="max-w-5xl mx-auto p-4">{children}</main>
    </body></html>
  );
}
