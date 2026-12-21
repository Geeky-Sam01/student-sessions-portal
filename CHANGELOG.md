# Changelog & Progress Tracker

Dated record of work on the Student Sessions Portal. The history is split by area:

| File | Covers |
| --- | --- |
| [`CHANGELOG.frontend.md`](CHANGELOG.frontend.md) | UI, styling, motion, layout, components, navigation, visual design |
| [`CHANGELOG.backend.md`](CHANGELOG.backend.md) | Database and schema, auth, server actions, validation, scripts, CI, deployment |

Both are newest-first with ISO dates (`YYYY-MM-DD`). A change that touches both areas is filed
under the one that dominated it, with a cross-reference in the other.

This file holds the cross-cutting status, milestones, and local demo data.

## Current status

| Area | State | Notes |
| --- | --- | --- |
| UI | Complete | Monochrome Sam's Classroom branding and student track flow. |
| Local app | ✅ Working | Next.js dev server on <http://localhost:3000> (`npm run dev`). |
| Local database | ✅ SQLite | `data/student-portal.db`; seed creates schema + admin. |
| Auth | ✅ Working | JWT cookie, bcrypt login, role gates, logout, deleted-user handling, and password-change session revocation via token version. |
| Admin CRUD | ✅ Working | Students, passwords, sessions with Basic/Advance tracks, per-session access. |
| Student view | ✅ Working | Only assigned sessions and their links are shown. |
| Student progress | ✅ Working | Overall progress counts assigned Basic and Advance completions across 11 sessions; only admins can mark or correct completion. |
| Resources | ✅ Working | Shared links and uploaded images, ordered by the admin; students need active access. |
| Validation | ✅ Working | Server-side checks + friendly `?err=` messages; duplicate handling. |
| Query efficiency | ✅ Working | Admin Students loads attempt metadata only (transcripts/grades on modal open); `session_access(user_id, session_id)` index; `me()` deduped per render pass. |
| Build | ✅ Passing | `npm run build` (Next 16.5.3). |
| Typecheck | ? Passing | `npm run typecheck` and `npm run agent:typecheck`. |
| Smoke test | ✅ Passing | `npm run smoke`: 7/7 read-only checks. |
| Neon/Postgres path | ⚠️ Deploy smoke pending | Production Neon is reachable; exact demo audit found no demo student/session. |
| Vercel deployment | Live | GitHub-connected; production deploys automatically from `main`. |
| Automated security integration checks | ✅ Passing | CI checks student isolation, completion gating, admin gates, resource links, login throttling, invite setup, and AI Interview token/admin/JWT/cap/stale-attempt flows on disposable SQLite. |
| Rate limiting / token revocation | ✅ Working | Login and invite setup cooldowns, one-time invite tokens, admin-reset invite revocation, and password-change JWT revocation are implemented. |
| AI Interview (Phase 1) | ✅ Working (live call verified) | LiveKit voice worker in `agent/` (Deepgram STT/TTS + OpenRouter DeepSeek), live transcript + DB persistence, admin activation, 3/week rolling cap (error attempts exempt), 25:00 wrap-up / 30:00 hard cap, silence watchdog, reconnect grace, student `/interview` UI. P1 hardening added `end_interview`, name/injection sanitization, transcription consent notice, no-feedback promises, cue-row filtering, garble clarification, and `INTERVIEW_MAX_OUTPUT_TOKENS`. A headless local call was verified on 2026-12-21; a post-hardening live call and browser microphone/playback walkthrough are still recommended. |
| AI Interview questions & checkpoints | ✅ Code complete (live call pending) | Interviews are driven by admin-authored questions on `/admin/interview-questions` (no generic bank). Per-attempt plan snapshots, checkpoint progress, steering cues, and `end_interview` gating are implemented; a level with no active questions returns `503 not_configured`. Coverage now requires a substantive candidate answer, and the goodbye is interruption-protected after a live RCA. Admin questions have been added locally; a re-test with the fixed worker is pending. |

### Milestones

- [x] Import original project and install dependencies
- [x] Local database (SQLite) + dual-dialect adapter
- [x] Seed script for SQLite and Postgres
- [x] Auth, proxy gate, role gates
- [x] Admin student/session management
- [x] Student session visibility
- [x] Validation, error messages, error/404 pages
- [x] Production build + typecheck
- [x] Browser verification of admin and student views
- [x] Handoff docs (`README.md`, `AGENTS.md`, this file)
- [x] Read-only smoke test
- [x] Dark responsive UI overhaul
- [x] Login throttling + CI security checks
- [x] Password-change session revocation via token version
- [x] Shared resource library with access expiry enforcement
- [x] Student session completion tracking
- [x] Track-scoped 8-session Basic + 3-session Advance curriculum
- [x] Production demo-data audit (no demo records present)
- [ ] Neon smoke after deployment of these changes
- [x] Vercel production auto-deployment from GitHub `main`
- [x] Invite hardening: throttled setup, pre-bcrypt token checks, revoked-invite ciphertext clearing, admin-reset revocation, CI invite checks
- [x] AI Interview Phase 1 code: schema, token API, admin activation, student UI, LiveKit worker (`agent/`), CI security checks
- [x] AI Interview live voice verification with real LiveKit + rotated Deepgram + OpenRouter keys (headless local live call verified 2026-12-21; browser mic/playback walkthrough still recommended)
- [x] AI Interview P1 voice-agent hardening: `end_interview`, prompt/name sanitization, consent notice, no feedback promise, cue filtering, garble rule, output cap
- [x] Admin-authored interview questions, per-attempt plan/checkpoints, steering cues, and no-questions `503` gate
- [ ] AI Interview browser microphone/playback walkthrough on `/interview` (plus live silence-nudge check and post-hardening early-stop/injection probe, now with admin-authored questions)
- [ ] AI Interview later phases: automatic grading + student results (admin-triggered grader/Regrade already exist), steering/coaching (Phase 3), worker hosting
- [ ] Broader CRUD mutation test suite

### Current local demo data (not committed)

| Role | Username | Password | Notes |
| --- | --- | --- | --- |
| Admin | `admin` | `admin` | Seeded |
| Student | `student` | `student123` | Demo |
| — | — | — | Session 1 “Welcome Session”, 15 Dec 2026, assigned to Demo Student |

Delete the demo student/session from the admin UI if you want a clean database. `npm run seed` recreates only the admin (and resets its password); it does not delete demo rows.

---

## How to update these files

Pick the file that matches what you changed:

- **Front-end** (`CHANGELOG.frontend.md`) — anything under `app/**/*.tsx` that changes markup or
  styling, `app/globals.css`, `app/ui-enhancements.css`, motion, layout, navigation.
- **Back-end** (`CHANGELOG.backend.md`) — `lib/**`, `scripts/**`, `proxy.ts`, server
  actions, SQL, schema/seed changes, `.github/**`, deployment configuration.

If a change genuinely spans both, put the full entry in the dominant file and a one-line
cross-reference in the other — do not duplicate the section.

Add a new section immediately below the intro paragraph (newest first):

```md
## YYYY-MM-DD — short title

### Added
- ...

### Changed
- ...

### Fixed
- ...

### Verified
- ...
```

Update the status table and milestone checklist above when something moves from ⬜/⚠️ to ✅.
