<div align="center">

<img src="public/logo-mark.svg" width="72" height="72" alt="Student Sessions Portal logo" />

# Student Sessions Portal

A learning workspace for managing sessions, tracking progress, and practicing interviews with Maya.

[![CI](https://github.com/Geeky-Sam01/student-sessions-portal/actions/workflows/ci.yml/badge.svg)](https://github.com/Geeky-Sam01/student-sessions-portal/actions/workflows/ci.yml)
[![Deployed on Vercel](https://img.shields.io/badge/Deployed_on-Vercel-black?logo=vercel)](https://github.com/Geeky-Sam01/student-sessions-portal/deployments)
![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)

[Explore the interface](#interface) · [Get started](#get-started) · [Architecture](#architecture)

</div>

## What’s inside

- **Learning paths** — Assign Basic and Advance sessions, share resources, and track completion.
- **Student workspace** — Access schedules, private learning profiles, and a guided onboarding tour.
- **AI Interview** — Practice with Maya across three levels, with live captions, checkpoint tracking, and reviewable transcripts.
- **Admin controls** — Manage invitations, access windows, interview questions, allowances, and grading.

## Interface

<div align="center">
  <img src="docs/screenshots/interview-setup.png" width="90%" alt="AI Interview setup with level selection and microphone test" />
  <br />
  <sub>Choose an interview level and check your microphone.</sub>
  <br /><br />
  <img src="docs/screenshots/interview-live.png" width="65%" alt="Maya’s live interview screen with captions and call controls" />
  <img src="docs/screenshots/interview-mobile.png" width="22%" alt="Mobile interview interface" />
  <br />
  <sub>Live interview controls and captions, including the mobile experience.</sub>
</div>

## Get started

Requires Node.js 22.5+ and npm 10+.

```powershell
npm ci
npm ci --prefix agent
Copy-Item .env.example .env.local
```

Set `AUTH_SECRET` and `ADMIN_PASSWORD` in `.env.local`, then run

```powershell
npm run seed
npm run dev
```

Open [localhost:3000](http://localhost:3000). Seeding creates or migrates the schema and resets the admin password.

For local voice interviews, configure LiveKit, Deepgram, and OpenRouter credentials and run `npm run agent:dev` in a second terminal. The app and worker must share a database and LiveKit project. See the [operations reference](docs/operations.md) for configuration and deployment details.

## Architecture

| Component | Stack |
| --- | --- |
| Portal | Next.js App Router · React · TypeScript |
| Database | SQLite locally · Neon Postgres in production |
| Voice worker | LiveKit · Deepgram · OpenRouter |
| Delivery | GitHub Actions · Vercel |

The `agent/` worker runs separately from the Vercel-hosted portal.

## Verify and ship

```powershell
npm run typecheck
npm run agent:typecheck
npm run interview:test
npm run build
```

CI also runs security integration checks against disposable SQLite data. Interview tests use scripted responses offline. Production releases follow **dev → pull request → passing CI → main**.

[Operations & migrations](docs/operations.md) · [Interview testing](docs/interview-testing.md) · [Worker compatibility](docs/interview-runtime.md) · [Changelog](CHANGELOG.md)
