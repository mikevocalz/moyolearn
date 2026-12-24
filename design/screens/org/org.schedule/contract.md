# Flow Contract — org.schedule

```yaml
screen_id: org.schedule
role: owner, manager, scheduler
tenant: [org]
band: n/a
shell: org (mobile companion tab 2; web rail Scheduling group — Calendar)
primary_action: "Create a persisted session or move an existing scheduled session"
secondary_actions:
  - "Switch day/week and select a date"
  - "Filter resources"
  - "Open a session detail"
  - "Choose virtual or in-person session type"
completion_returns_to: self (calendar refreshes from the server)
state_owner: "Server Sessions collection is authoritative; Query caches date-window reads; Zustand owns view, selection and pending optimistic moves only."
```

**Status: PARTIAL — live scheduling vertical slice implemented.**

## Implemented in this PR

- Calendar reads are scoped to the authenticated organization and active scheduling staff.
- Resource lanes are derived from organization owner, manager and scheduler memberships; sessions outside the current roster are not exposed.
- Date windows are calculated in the requested IANA time zone, including daylight-saving day lengths.
- The shared booking form uses real resources and server availability, supports virtual and in-person sessions, and creates persisted Sessions records.
- Web drag and nudge actions call the organization-scoped reschedule API.
- A Postgres trigger serializes writes per organization/tutor and, when a learner identity is supplied, per organization/learner; it rejects overlapping scheduled sessions, including concurrent booking attempts. Learner references are verified against active organization enrollments. The migration refuses to install over pre-existing conflicts.
- The mobile surface uses the detached native sheet; the web surface uses the shared dialog.
- Booking and reschedule failures are surfaced to the user; optimistic moves roll back and the live query is refreshed.

## Still outside this PR's completed vertical slice

- Cancellation and guardian notification workflow.
- Unassigned-session assignment and room/resource scheduling beyond tutor membership.
- Persistent session notes and rich-media attachments.
- Organization-owned time-zone settings; the current calendar uses the viewer's IANA zone.
- Offline booking queue and conflict reconciliation after reconnect.
- Attendance capture, completion, billing and tutor/guardian notification propagation.

These are not represented as shipped. The database conflict trigger is the authoritative guard; the client slot list is only a convenience and never the security boundary.

## Acceptance checks

- A booking must persist and appear after a fresh calendar read.
- Two simultaneous overlapping bookings for the same tutor must yield one success and one conflict.
- A reschedule must be rejected if it overlaps another scheduled session.
- A tutor outside the caller's organization must not be assignable.
- A foreign organization session id must resolve as not found.
- A failed write must not leave a local-only event on screen.
- Day boundaries must be correct across daylight-saving transitions.
- Web, iOS and Android builds and interaction tests must pass before merge.

SOT: ADR-110 · packages/payload/src/collections/Sessions.ts · packages/payload/migrations/sessions_additive.sql · apps/web/app/api/ops/sessions/route.ts · apps/web/app/api/ops/sessions/calendar/route.ts
