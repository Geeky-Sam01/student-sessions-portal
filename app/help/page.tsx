import { needStudent } from '@/lib/student-profile';
import { TourLauncher } from '../student-onboarding';
import Link from 'next/link';
import styles from '../student-onboarding.module.css';
import { ContactForm } from './contact-form';
import { sql } from '@/lib/db';

export default async function HelpPage() {
  const user = await needStudent();
  const row = (await sql`select email from users where id=${user.id} and role='student'`)[0];
  return <section className={styles.editorPage}>
    <h1 className="page-title">Help</h1>
    <p className="page-subtitle">Explore the portal and manage your learning profile.</p>
    <div className={styles.editorBody}>
      <TourLauncher />
      <p><Link className="back-link" href="/profile">Edit learning profile</Link></p>
    </div>
    <ContactForm email={String(row?.email ?? '')} />
  </section>;
}
