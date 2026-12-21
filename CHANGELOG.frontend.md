# Front-end changelog

Dated record of UI work on the Student Sessions Portal: layout, styling, motion, components,
navigation, and visual design. Newest first. Dates are ISO (`YYYY-MM-DD`).

- Project-wide status, milestones, and demo data: [`CHANGELOG.md`](CHANGELOG.md)
- Back-end work (database, auth, server actions, scripts, CI, deployment):
  [`CHANGELOG.backend.md`](CHANGELOG.backend.md)

Sections that touched both areas are filed under the one that dominated the change.

## 2026-12-21 - Lazy AI Interview details in admin modal

### Changed
- The admin AI Interview Details dialog now fetches a selected attempt's transcript and grade when it opens instead of receiving them in the page payload. Attempt cards show a brief "Loading interview details…" / "Loading transcript…" state and surface a fetch error inline; a successful Run/Re-grade refreshes the stored grade.
- Attempt metadata (date, level, end reason, usage, cost estimate) is still rendered immediately, so the table and modal summary are unchanged.

### Verified
- `npm run typecheck`, `npm run build`, and `npm run smoke` (7/7) pass. SQL/schema/auth details: see [`CHANGELOG.backend.md`](CHANGELOG.backend.md) 2026-12-21 "SQL performance review: on-demand admin details and user_id index".

## 2026-12-21 - Friendlier AI Interview setup errors

### Changed
- Replaced the technical "AI Interview is not configured on this server yet. Ask your admin to set up LiveKit." message with "AI Interview isn't ready yet. Please ask your admin to finish setting it up, then try again." The same plain-language wording is used for worker/credential errors and the 503 fallback.
- A level without questions now says "AI Interview isn't ready for this level yet. Please ask your admin to add its questions, then try again." Error codes (`not_configured`) and admin logs are unchanged.

### Verified
- `npm run typecheck`, `npm run agent:typecheck`, `npm run build`, and `npm run smoke` (7/7) pass. Token route and worker message sources: see [`CHANGELOG.backend.md`](CHANGELOG.backend.md).

## 2026-12-21 - AI Interview slide in the Advance track promo

### Added
- Fourth slide in the Advance track promo popup introduces AI Interview with its three customized difficulty levels (Early career, Mid-level, Senior) and a matching three-level illustration. Admin-tuned questions are highlighted as the reason the levels differ.
- The wait-list slide remains last, now fifth; slide navigation uses a generic "Next" label.

### Verified
- `npm run typecheck`, `npm run build`, and `npm run smoke` (7/7) pass. Backend/question changes for this release: see [`CHANGELOG.backend.md`](CHANGELOG.backend.md) 2026-12-21 entries.

## 2026-12-21 - Compact AI Interview setup card and voice wave

### Changed
- Restyled the idle/setup screen into one compact card matching the supplied mockup: header with mic icon and weekly-attempt pill, three-column level chooser, selected-level description with tag chips, microphone status row with a working permission **Test** button, full-width **Start interview** button, and collapsed **How it works** / **Recent attempts** disclosures.
- Reduced upfront information overload: session cap, wrap-up, cap rules, and attempt history are now behind disclosures rather than always visible.
- Kept the no-feedback-promise wording: the note now reads "This session is transcribed for your reviewer."
- Added a subtle animated five-bar voice wave to the active interview header; the animation is disabled under `prefers-reduced-motion`.
- Hidden radio inputs remain keyboard-accessible with a visible focus ring.

### Verified
- `npm run typecheck`, `npm run agent:typecheck`, `npm run build`, and `npm run smoke` (7/7) pass.
- Browser check against the student `/interview` page: card, level chooser, mic row, start button, and both disclosures render correctly with no console errors. Server-side interview behavior is unchanged.

## 2026-12-21 - Admin interview questions page

### Added
- New admin-only `/admin/interview-questions` page with a level/phase/sort-order form, exact question wording, one follow-up per line, required/active flags, an editable table, and per-level "0 active questions — students cannot start" warnings. Linked from the admin sidebar with breadcrumbs.
- The student start-error fallback now explains that questions for the chosen level have not been set up yet.

### Verified
- `npm run build` and `npm run smoke` (7/7) pass; admin page renders for admins and redirects students in `npm run security-check`. Schema, prompt/worker, and CI details: see [`CHANGELOG.backend.md`](CHANGELOG.backend.md) 2026-12-21 "Admin-authored interview questions and checkpoints".

## 2026-12-21 - Smoother live transcript and delayed interview timer

### Changed
- `app/interview/interview-client.tsx` now batches transcript stream chunks into one React commit every 70ms instead of re-rendering on every token, and auto-scrolls via `requestAnimationFrame`. Smooth scrolling happens only when a new bubble appears; in-place text growth scrolls instantly.
- Transcript bubbles get a short fade/slide-in and a smooth interim/final color transition, disabled under `prefers-reduced-motion`; removed the CSS `scroll-behavior: smooth` that was fighting programmatic scrolling.
- The visible countdown no longer starts on room connect. It starts on Maya's first non-cue spoken transcript, with a 10-second fallback if transcription never produces a line. Server-side attempt/hard-cap timing is unchanged.
- Cue-prefixed streams are filtered for both speakers in the client transcript path.

### Verified
- `npm run typecheck` and `npm run build` pass; `npm run smoke` passes 7/7. Voice/TTS details: see [`CHANGELOG.backend.md`](CHANGELOG.backend.md) 2026-12-21 "Aura-2 voice and speaking-rate controls".

## 2026-12-21 - Students table simplification and interview outcome copy

### Changed
- Admin **Students** table is now deliberately compact: Student shows only `@username`; Access & invite shows only an Active/Inactive pill plus `N days left`; AI Interview shows only an Active/Inactive pill plus the rolling 7-day attempt count; **Advance wait-list** still shows `Joined` / `Not joined`; Sessions shows only `Basic x / 8` and `Advance x / 3`. Progress bars, session chips, per-row cost/level/warning text, and column-level buttons were removed.
- All five actions now live in **Actions**: Change password, Add 90 days, Activate/Deactivate AI Interview, Details (AI Interview modal), and Delete. Invite status, replacement-invite, and revoke-invite controls were removed from the table per the agreed plan; their server actions remain available if they are later moved into Details.
- Removed the now-unused student-table CSS classes (`student-access-list`, `student-session-chip`, `access-empty`, invite/inline/progress/chip styles) and added `.student-count-line` for the compact session counts.
- `/interview` completed outcome copy now says scores and feedback are not shown in the portal, so no follow-up feedback is implied.

### Verified
- `npm run typecheck`, `npm run build`, `npm run smoke` (7/7), and `npm run security-check` pass; the relocated password/`data-ai-interview-form` forms are still found by the CI checks. Back-end/prompt details: see [`CHANGELOG.backend.md`](CHANGELOG.backend.md) 2026-12-21 "AI Interview P1 voice-agent hardening".

## 2026-12-21 - Admin students table redesign, details modal and grader UI

### Added
- Admin **Students** page reorganized for readability: summary stat strip, compact Student / Access & invite / AI Interview / Sessions / Actions columns, status pills, Basic/Advance mini progress bars, scrollable session chips, grouped account actions.
- Per-student **AI Interview details** modal showing each ended attempt with duration, per-attempt estimated cost, token/STT/TTS usage, transcript, and a **Run interview Grader** button with score, verdict, dimension bars, strengths/improvements/next steps.

### Changed
- Student recent-attempt cost estimates (from the previous entry) remain on `/interview`.

### Verified
- `npm run typecheck` and `npm run build` pass; admin students page returns 200.

## 2026-12-21 - AI Interview transcript bubble merging and cost estimate visibility

### Added
- Rough cost estimate (`est_cost_usd`, labeled `~$X est.`) is now shown on the student `/interview` recent-attempts list and in the admin **Students** AI Interview cell as a rolling 7-day attempt count + estimated cost, via new `formatInterviewCostUsd()` helper in `lib/interview.ts`.

### Fixed
- Student live-transcript segments (one STT segment per detected phrase/pause) are now merged into a single bubble for consecutive segments from the same speaker, so one answer no longer appears as several bubbles; an interviewer reply still starts a new bubble.

### Verified
- `npm run typecheck` passes; local `student` attempts reset to 0.

## 2026-12-21 - AI Interview remote audio playback fix

### Fixed
- `app/interview/interview-client.tsx`: remote interviewer audio was subscribed but never played in the browser because `livekit-client` does not auto-attach/play remote tracks. The client now attaches each subscribed audio track to a hidden `<audio>` element (routed through the room's Web Audio context), tracks the element, and detaches/removes it on `TrackUnsubscribed` and room teardown. `startAudio()` still resumes blocked browser playback and the **Enable audio** banner remains for autoplay blocks.
- Cues (synthetic opening/silence/wrap-up user turns) are still hidden from the transcript; interviewer delta streams are finalized on stream close.

### Verified
- `npm run typecheck` and `npm run build` pass.
- Local live test diagnosis (attempt 4, `student_left` at 79s): the worker produced a clean greeting and follow-up reply and TTS synthesized 698 characters (`tts_characters=698`), confirming the agent/TTS path was healthy; the missing audio was client-side track attachment.

## 2026-12-21 - AI Interview live transcript finality and cue hiding

### Fixed
- `app/interview/interview-client.tsx`: interviewer speech streams (delta streams whose header keeps `lk.transcription_final="false"`) are now marked final when the stream closes, so spoken interviewer turns no longer stay in the interim style. Synthetic interviewer cues (`INTERVIEW_CUE_PREFIX`) arriving on student-side streams are filtered out of the live transcript.

### Verified
- `npm run typecheck` and `npm run build` pass. Live-call and worker details: see [CHANGELOG.backend.md](CHANGELOG.backend.md) 2026-12-21 "AI Interview Phase 1 live-call verification and turn fixes".

## 2026-12-21 - AI Interview student page and navigation (Phase 1)

### Added
- `app/interview/page.tsx`: student-only AI Interview page. The sidebar entry is always visible, but the page shows a clear **Locked** state until an admin activates the student, an **expired** state when portal access has lapsed, and (when active) level chooser, weekly attempt count, recent attempts, and the live client.
- `app/interview/interview-client.tsx`: live call client using `livekit-client` Room. Includes level cards (Early career / Mid-level / Senior), token POST, pre-connect `lk.transcription` text-stream handler with delta (interviewer) vs non-delta segmented (student) accumulation and finality from `lk.transcription_final`, live transcript with auto-scroll, mm:ss countdown and wrap-up indicator, mute toggle, explicit End interview (`interview.control` `{type:'end'}`), reconnect banners, agent status handling (`connecting`/`connected`/`listening`/`wrapping_up`/`ended`/`error`), outcome summary explaining reasons and that network-error attempts do not count, and cleanup on unmount.
- AI Interview links/icons in `app/side-nav.tsx`, `app/mobile-student-nav.tsx`, and an `AI Interview` breadcrumb in `app/breadcrumbs.tsx`; interview styles added to `app/globals.css`.
- Admin Students page AI Interview column with Activated/Locked badge, level label, Activate/Deactivate form, and warning chip for >2 error-exempt attempts in the last 7 days.

### Changed
- Locked/expired students can still open `/interview` to see status and return to Tracks; the student AI Interview page redirects admins to `/admin/students`.
- Interview end/status copy avoids implying immediate grading or feedback; feedback is described as shared later.

### Verified
- `npm run typecheck` and `npm run build` pass.
- CI `security-check` verifies locked/unlocked/expired `/interview` states and admin toggle rendering on a disposable SQLite DB.
- Browser/live-call verification pending real LiveKit/Deepgram/OpenRouter credentials and a running `npm run agent:dev` worker. Backend/worker/token details: see [CHANGELOG.backend.md](CHANGELOG.backend.md) 2026-12-21.

## 2026-12-20 - Tighten mobile resources and logout feedback

### Changed
- Reduced the phone sidebar header height and tightened navigation spacing.
- Refined mobile resource cards with narrower label columns, clearer resource titles, and more compact row spacing.
- Added a pending “Logging out…” label to the shared logout confirmation button for desktop and phone.

## 2026-12-20 — Add Advance booking and breadcrumb

### Added
- Added a Tracks → Advance track breadcrumb on the Advance session page.
- Added the “Book next session” Cal.com button to Advance sessions using the dedicated Advance booking link.

### Verified
- `npm run typecheck` passed.

## 2026-12-20 — Advance Track popup layout refinements

### Changed
- Simplified the preview heading to the Advance Track course label, removed the separate footer, and placed slide navigation inside the preview card.
- Removed the outer dialog card treatment and kept the course slide as the single card.
- Kept the slide navigation visible without an inner scrollbar across desktop and mobile layouts.
- Reduced and centered the desktop popup so it leaves clear space around the slide card.
- Moved the track label and close control inside the slide card and shortened the modal again.
- Replaced the abstract slide art with labeled workflow, retrieval, and multi-agent diagrams.
- Refined the early-access slide art into an enrollment preview with the three session topics.
- Changed the final slide title to “Be the first one to enroll” and removed the email field from its wait-list CTA.
- Backend promo controls, wait-list recording, and 100% launch gating are documented in [CHANGELOG.backend.md](CHANGELOG.backend.md).

## 2026-12-19 — Restore Advance track launch badge

### Fixed
- Restored the “Coming soon” badge on the locked Advance track so the student view matches the CI access-check expectation.
## 2026-12-19 — Learning milestones and Advance previews

### Added
- Added milestone badges, next-milestone guidance, and an assigned-session checklist to Progress.
- Added three expandable Advance topic previews and a planned December launch window.

## 2026-12-19 — Time-based student greetings

### Changed
- Rotate student greetings by time of day using the portal's Asia/Kolkata timezone.

## 2026-12-19 — Simplify Basic track layout

### Changed
- Removed progress bars from Basic track; course progress remains on the Progress page.
- Moved breadcrumbs above the student greeting.

## 2026-12-19 — Dedicated course progress page

### Changed
- Moved course progress to a dedicated page with overall and per-track totals and added student navigation shortcuts.
- Reduced the student greeting, Basic track heading, and sidebar icon sizes.

## 2026-12-19 — Compact Resources header

### Changed
- Placed the search field beside the Resources heading on wider screens to bring the table closer to the top.
- Moved the search label into the field as placeholder text while retaining an accessible label.

## 2026-12-14 — Student progress display and completion controls

### Changed
- Increased the student greeting size above the page title.
- Removed student-facing completion controls; admins manage completion from the attendance roster.
- Student course progress counts assigned completions across Basic and Advance against all 11 curriculum sessions, so Basic completion alone is 8/11.
- Removed the duplicate Completed footer badge; the status beside the date remains the single completion indicator.
- Added a phone-only floating shortcut bar for Tracks, Resources, and confirmed logout; hid duplicate student sidebar shortcuts on phones and reserved bottom space for the bar.
- Tightened phone-only page, breadcrumb, greeting/access-date, and track-card spacing; shortened the Advance description on phones while preserving desktop copy and layout.

### Verified
- `npm run typecheck` and `npm run build` passed.
- GitHub CI and the Vercel preview passed for the progress-control update.

## 2026-12-14 — Track-aware 8 + 3 curriculum totals

### Added
- Added a Track selector to the admin session form and a Track column to the admin session list.
- Basic track progress now shows a fixed denominator of 8 sessions; the track chooser, progress strip, and expired-access summary all agree.
- Added Basic/Advance progress lines to every student row and track labels to the assigned-session chips on `/admin/students`.
- The admin Tracks page now shows `x of 8` Basic and `x of 3` Advance sessions created.

### Changed
- The Basic track page lists only `basic` sessions, so assigned Advance sessions no longer appear there.
- The Basic progress helper now distinguishes sessions still to mark from curriculum sessions still to be scheduled.
- Advance sessions remain outside student completion until that track launches.

### Verified
- `npm run typecheck` and `npm run build` passed.
- `npm run smoke`: 7/7.
- `npm run security-check`: 32/32, including fixed Basic totals, Advance exclusion, and Advance completion isolation.
- Manual HTTP/DB checks: the 9th Basic and 4th Advance session are rejected; 8 Basic and 3 Advance are accepted; admin counts and student counts agree.

## 2026-12-14 — Student session completion tracking

### Added
- Added a Basic track progress strip with completed/total sessions, percentage, and helper copy.
- Added one-way Mark complete forms with confirmation, inline errors, and static Completed badges; future sessions show `Available from <date>` instead of a control.
- Added progress to the Basic track chooser card and the expired-access renewal summary.
- Added an admin attendance roster on `/admin/sessions` to mark or undo any assigned session, plus `x of y complete` under the assigned-session chips on `/admin/students`.

### Changed
- “Next up” now selects the first incomplete upcoming session, skipping completed sessions.
- Student date comparisons now use the Asia/Kolkata portal date instead of UTC.

### Verified
- `npm run typecheck` and `npm run build` passed.
- `npm run smoke`: 7/7 on a disposable SQLite server.
- `npm run security-check`: 27/27 on disposable SQLite, including student progress, date/assignment rejection, and admin override.
- Manual HTTP/DB checks: today's session is markable; expired access shows progress but rejects POSTs; admin undo/redo updates the student view and both admin pages; future and unassigned sessions cannot be marked by students.

## 2026-12-14 — Animated brand logo and favicon

### Added
- Replaced the book-only mark with the person-over-open-book logo in the sidebar and login hero, rendered inline by `app/brand-logo.tsx` so its parts can move.
- Animated the mark: a one-time settle on load, a slow head bob, gently breathing pages, and a small lift on hover/focus. All motion stops under `prefers-reduced-motion`.
- Added static icon assets generated from the same artwork: `logo-mark.svg`, `favicon-16.png`, `favicon-32.png`, and `apple-touch-icon.png`.

### Changed
- Pointed the page metadata at the new SVG and PNG favicon set, including the Apple touch icon.
- Removed the light brand tile from the sidebar/login: the mark now renders as a bare white glyph with transparent seams, so it sits quietly on the all-black shell.
- Switched the favicon and Apple icon to a dark tile with the white glyph, so the tab icon matches the shell and stays visible on both light and dark browser tabs.

### Verified
- `npm run typecheck`, `npm run build`, and `git diff --check` passed.
- Browser checks: the bare white mark renders at 34px in the sidebar/login (30px in the compact header), the head/page animations run, no console errors, and every icon URL returns 200. The dark favicon was checked on light and dark tab backgrounds at 16px.
- `npm run smoke`: 6 of 7 checks passed. `/admin/students` returned 500 from `no such column: revoked_at` in the local demo DB, which is pre-existing schema drift unrelated to this change (`npm run seed` applies the documented migration).

## 2026-12-14 — Restore original sidebar behavior

### Changed
- Restored the collapsed sidebar rules to the version from commit `1f2fdc0`, before the recent sizing and alignment overrides.
- Kept concurrent, uncommitted branding edits out of this restoration.

### Verified
- `npm run typecheck` and `git diff --check` passed.

## 2026-12-14 — Fix collapsed sidebar alignment

### Fixed
- Keep the brand mark centered and visible in collapsed navigation.
- Give every collapsed nav item the same full-width hit area and center its icon independently of the hidden label.
- Widen the compact rail enough to fit the avatar and logout control without clipping or separating them.

### Verified
- Pending typecheck and GitHub CI.

## 2026-12-14 — Repair sidebar and student header

### Fixed
- Keep the brand mark visible in collapsed navigation, align the compact account controls, and use a person icon for the avatar.
- Put the larger time-based greeting on the access-date row and remove the redundant All tracks link.

### Verified
- `npm run typecheck` and `git diff --check` passed.

## 2026-12-14 — Track and resource page polish

### Changed
- Removed the student Basic Track and Resources helper text, aligned session resource buttons side by side, and reduced the booking button size.
- Added a time based greeting with the student's first name above the breadcrumbs on Basic Track and Resources.
- Moved resource page sizing into the footer with 10, 20, and All options; moved and narrowed search to the right, and shortened link actions to “Open”.
- Updated Advance Track copy and refined sidebar collapse motion and active/toggle contrast.

### Verified
- `npm run typecheck` and `git diff --check` passed.

## 2026-12-14 — Center logout confirmation

### Fixed
- Explicitly center the logout dialog in the viewport on desktop and mobile webviews.
- Limit the dialog height and allow scrolling on short screens.

### Verified
- GitHub Actions passed typecheck, build, smoke, and security checks. The local build hit the documented OneDrive `.next` `EPERM`, and local smoke could not reach the dev server.

## 2026-12-08 — Searchable resource tables and logout confirmation

### Added
- Added search across resource title, type, description, and URL plus 10–100 rows-per-page pagination to the student and admin resource tables.
- Added a shared React confirmation dialog for logout, with explicit stay and confirm actions for both students and admins.

### Changed
- Kept admin resource ordering available while filtering and paging the table; disabled moves that would swap with hidden search or off-page rows.

### Verified
- `npm run typecheck` passed.
- Production build passed from an isolated non-OneDrive working copy after repeated `.next` `EPERM` errors in the synced checkout.

## 2026-12-08 — Advance track progress

### Added
- Added an admin Tracks page with an empty Basic section and a 10%-step Advance progress selector from 10% to 100%.
- The student Advance track card now displays the saved progress bar and percentage while remaining marked Coming soon.

### Verified
- Typecheck and production build.

> Persistent progress storage is logged in [`CHANGELOG.backend.md`](CHANGELOG.backend.md).

## 2026-12-08 — Keep uploaded files when editing resource details

### Fixed
- Editing an uploaded PNG/SVG resource without selecting a replacement now saves metadata while keeping the current file.

> The save endpoint change is logged in [CHANGELOG.backend.md](CHANGELOG.backend.md).

## 2026-12-08 — Resource controls and sidebar groups

### Added
- Combined link and PNG/SVG upload into one resource form; added admin reorder controls and matching public resource order.
- Grouped admin navigation under View and Admin headings and renamed Manage materials to Manage Resources.

### Verified
- Typecheck, production build, smoke, and CI security checks.
## 2026-12-08 — Card contrast and hover polish

### Changed
- Improved session and track card separation from the dark page with a clearer resting shadow and slightly brighter card surfaces.
- Replaced bright border changes on hover and the “Next up” card with a restrained shimmer sweep and lift shadow; keyboard focus on interactive cards receives the same treatment.
- Kept the reduced-motion experience static.

## 2026-12-07 - Always available shared Cal.com embed

### Changed
- The Basic Track now always opens the shared Cal.com event from the booking button; it no longer shows a disabled cursor when a database booking URL is absent.
- Removed shared and per-session booking URL controls and booking links from Manage sessions.

> Schema and fixture changes are logged in [`CHANGELOG.backend.md`](CHANGELOG.backend.md).

## 2026-12-07 - Cal.com booking modal and invite username copy

### Changed
- The shared "Book next session" button now opens the Cal.com booking flow in an embedded modal with month view and the mobile slot view enabled.
- The password invite page shows the student's username in a read-only field with a copy button.

> Shared booking URL storage and invite-token lookup are logged in [`CHANGELOG.backend.md`](CHANGELOG.backend.md).

## 2026-12-07 — Student resource card controls

### Changed
- Student resource links now use “Presentation” and “Materials” labels, align to the lower right of each card, and show an external-link arrow with accessible new-tab text.
- Removed the classroom eyebrow and subtitle above the student track chooser.

### Verified
- `npm run typecheck`, `npm run build`, and all seven smoke checks passed.

## 2026-12-07 — Classroom logo and favicon

### Added
- Added a monochrome open-book logo mark, used in the sidebar and login header, and registered it as the browser tab icon.

### Verified
- `npm run typecheck`, `npm run build`, and all seven smoke checks passed.
## 2026-12-07 â€” Student invitation and remembered login UI

### Added
- Added an admin form for student name, username, and email that returns a copyable one-time setup link for manual onboarding email.
- Added the student password setup screen and a default-checked Remember me option on login.

### Changed
- Student rows now show their email, and the admin copy explains that invite links expire after 12 hours.
- Updated the README routes, authentication behavior, and verification checklist for invitations and remembered sessions.

### Verified
- `npm run typecheck`, `npm run build`, and all seven `npm run smoke` checks passed.

## 2026-12-07 — Session-card reveals and form button feedback

### Fixed
- Below-the-fold session cards start their reveal just before entering view. Cards revealing together stagger by 40ms up to a 120ms delay. Focusing a card shows it immediately, and cards remain visible without JavaScript or with reduced motion.
- Form buttons reserve space for both labels, so switching to “Saving…”, “Deleting…”, or “Signing in…” does not move nearby controls. The labels cross-fade while the button exposes only its active name to assistive technology.

### Verified
- Typecheck, isolated production build, and all seven smoke checks passed.
- Chromium verified early, staggered reveals on a 24-card grid, immediate focus visibility, reduced-motion and no-JavaScript fallbacks, and stable form button width and accessible name through a pending submission and validation error.

## 2026-12-07 â€” Targeted reduced motion

### Changed
- Replaced the global animation and transition override with targeted reduced-motion rules. The login backdrop and card entrances stay static, hover and press transforms are disabled, and controls retain color and opacity feedback.
- Sidebar width and labels switch instantly in both directions. Mobile labels remain visible when a desktop collapse preference is saved.

### Verified
- `npm run typecheck`, `npm run build`, and all seven smoke checks passed against the local production build.
- Chromium checks against the built CSS confirmed standard desktop motion, reduced desktop motion, and visible mobile labels with reduced motion and a collapsed sidebar.

## 2026-12-07 â€” Hover gating and login backdrop cost

### Changed
- Gated `.track-card-available:hover`, its `.track-arrow` nudge, and `.book-next-button:hover` behind `@media (hover:hover) and (pointer:fine)`. On touch, tapping a track card no longer leaves it stuck in the lifted state.
- Removed `.book-next-disabled:hover`, which brightened the disabled "Book next session" CTA as if it were clickable.
- Login backdrop: blur 32px â†’ 20px, layer `inset: -30%` â†’ `-15%`, drift 20s â†’ 24s, added `will-change: transform`, and dropped `scale()` from the keyframes so the animation is a pure compositor translate instead of re-rasterising the blur every frame.

### Verified
- `npm run typecheck` â€” pass.
- `npm run build` â€” pass.
- `npm run smoke` â€” 7/7 pass.

## 2026-12-07 â€” Dead CSS removal

### Removed
- Dropped `.book-next-disabled::before`, a no-op rule left over from the booking-CTA shimmer that no longer exists. No `.book-next-button::before` is defined anywhere, so the declaration could never match.

### Verified
- `npm run typecheck` â€” pass.
- `npm run build` â€” pass.
- `npm run smoke` â€” 7/7 pass.
- The disabled "Book next session" button is visually unchanged.

## 2026-12-07 â€” Sidebar collapse motion

### Changed
- Collapsing the sidebar no longer blinks its labels out on the first frame. Labels now cross-fade over 120ms and `display: none` is deferred until after the fade (`transition-behavior: allow-discrete`), so the column never narrows around empty space.
- Shortened the shell's `grid-template-columns` transition from 180ms to 160ms with a stronger ease-out curve, reducing the body-text re-wrap window.
- Added `overflow: hidden` to the sidebar so labels stay clipped while they fade, with `outline-offset: -2px` so focus rings are not cut off by it.
- The â‰¤680px block now resets `opacity` and `transform` alongside `display`, so a saved collapsed preference no longer leaves mobile nav labels invisible.

### Verified
- `npm run typecheck` â€” pass.
- `npm run build` â€” pass (7 routes).
- `npm run smoke` â€” 7/7 pass.
- Feel check pending: slow-motion playback, paint flashing, focus-ring visibility, and mobile emulation with a collapsed preference saved.

## 2026-12-07 â€” Session context and navigation polish

### Added
- Optional session descriptions in admin session forms and student session cards. The `description` column and its migration are logged in [`CHANGELOG.backend.md`](CHANGELOG.backend.md).
- A persistent sidebar collapse control and role-aware breadcrumbs.

### Changed
- Increased contrast and emphasis for the unavailable booking CTA on the dark student page.

### Verified
- `npm run typecheck` â€” pass.
- `npm run build` â€” pass.
- `node --env-file=.env.local scripts/smoke.mjs http://localhost:3001` â€” all 7 checks passed.

## 2026-12-07 â€” Login and sidebar clarity

### Changed
- Removed the decorative upcoming-session card from sign-in and added a subtle animated monochrome background.
- Restyled the active sidebar item and increased spacing around the collapse control so the brand mark, navigation, and toggle read as separate elements.

### Verified
- `npm run typecheck` â€” pass.
- `npm run build` â€” pass.
- `node --env-file=.env.local scripts/smoke.mjs http://localhost:3001` â€” all 7 checks passed.

## 2026-12-07 â€” Student tracks and monochrome brand

### Added
- Student track chooser with Basic track and an Advance track marked Coming soon.
- Basic Track session page with one top-right, shimmer booking CTA sourced from the shared booking URL.

### Changed
- Rebranded the portal as "Sam's Classroom" and changed the interface to black and white.
- Student session cards now show the session title and presentation/material links; booking links no longer appear on individual student cards.
- Clarified in the admin form where the student booking URL appears.

### Verified
- `npm run typecheck` - pass.
- `npm run build` - pass.
- `npm run smoke` - 8/8 pass.
- Browser checked student track chooser, Basic Track, and the booking destination.

## 2026-12-07 â€” Dark responsive UI overhaul

### Added
- Rebuilt the shared stylesheet with dark color tokens, responsive sidebar/navigation, session cards, admin tables/forms, login layout, focus states, and reduced-motion support.
- Added Geist Sans and Lucide icons to the portal UI.
- Added a responsive session card grid with reduced-motion-aware reveal behavior.

### Changed
- Refreshed the login, sessions, admin sessions, and admin students screens while preserving existing server actions and role gates.
- Fixed session grid `HTMLCollection` iteration so it typechecks with the configured DOM libraries.

### Verified
- `npm run typecheck` - pass.
- `npm run build` - pass.
- `npm run smoke -- http://localhost:3001` - 8/8 pass.

## 2026-12-07 â€” Admin table views

### Added
- Admin sessions page is now a table: #, Title, Date, Links (Presentation/Material/Booking), Assigned to, Actions (Edit/Delete).
- Admin students page is now a table: Name, Username, Change password (inline form), Actions (Delete).
- Session editing opens in a card above the table via `?edit=<id>`, with a Cancel link; the table row "Edit" link drives it.

### Changed
- The "New session" disclosure and edit form are reused; no client state added, still server components.
- Student view (`/sessions`) unchanged.

### Verified
- Browser check: both admin tables render with real data; edit form loads session values; student add/delete rows work.

> The CI workflow and GitHub repository created in the same session are logged in
> [`CHANGELOG.backend.md`](CHANGELOG.backend.md).
## 2026-12-07 - Student access and loading feedback

### Added
- Added the access-through date, final-seven-day renewal reminder, and prefilled email renewal request to samannway1@gmail.com for 90 days at INR 199.
- Added student-only loading skeletons and a thin navigation progress bar.

### Changed
- Expired students see the locked Basic Track and a renewal screen on restricted pages. Session cards appear immediately without scroll-triggered reveal.
