import { needStudent, getStudentProfile } from '@/lib/student-profile';
import { ProfileEditor } from './profile-editor';
import styles from '../student-onboarding.module.css';

export default async function ProfilePage() {
  const user = await needStudent();
  const profile = await getStudentProfile(Number(user.id));
  return <section className={styles.editorPage}>
    <h1 className="page-title">Learning profile</h1>
    <p className="page-subtitle">Your optional learning information is private to your account.</p>
    <div data-tour="profile-content" className={styles.editorBody}><ProfileEditor key={String(user.id)} profile={profile} /></div>
  </section>;
}
