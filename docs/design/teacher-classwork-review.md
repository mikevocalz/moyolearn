# Teacher classwork review: paper to verified next steps

Status: implementation contract, December 3, 2026. No scoring or class insight
capability is claimed as shipped by this document.

## Purpose

A teacher photographs or imports a set of handwritten or typed student work,
checks each extraction against its source, approves or changes suggested marks,
then sees evidence-backed patterns for the class. The teacher can assign a
focused Moyo practice set or request a human tutor handoff for a student.
Natalie may coach a child on an approved question, but may not infer mastery
from an OCR transcript or reveal an answer merely because a mark exists.

This extends the existing per-question worksheet flow in
`packages/app/features/capture`, the server-owned submissions and questions in
`packages/app/features/homework`, and the teacher class/assignment routes. It
must not create a parallel homework store or reuse guardian authorization for
teacher access.

## Flow

1. From a class, choose **Review paper work**, select an assignment or title,
   subject, class and due date. Show the roster before upload. A teacher may
   scan pages in any order, import PDF/images, or enter text without a camera.
2. Show every page and processing state. Preserve the original page, orientation,
   crop geometry, question order, recognizer revision, raw text and confidence.
   Separate pages that failed extraction; never turn failure into a zero score.
3. Match each page to a rostered learner. Ambiguous names remain unmatched.
   Never silently assign a page to the wrong student. Warn before approving
   duplicate pages or a missing student.
4. Review each question beside its source crop. Highlight low-confidence math
   symbols, minus signs, fractions, exponents and reading-order ambiguity.
   Teacher corrections append revisions; they do not overwrite OCR evidence.
5. Require an answer key or teacher-approved rubric before suggesting scores.
   An AI-proposed key is a draft. Support partial credit and ungradable work.
   A suggested score has no gradebook or parent-facing effect until the teacher
   explicitly approves it. Record who approved which revision and when.
6. Build class insights only from approved, comparable question results.
   Display a denominator, missing/unmatched/ungradable counts, and source links
   for each finding. Group misconceptions by question/skill without claiming
   mastery from one worksheet. Small groups and reteach suggestions are drafts
   the teacher can edit.
7. From an approved finding, the teacher can assign verified practice or create
   a human tutor handoff with the exact approved question, learner attempt,
   misconception hypothesis and teacher note. Sharing the source image is
   separate, explicit and time-limited. Do not send other students' work.

## Data and access boundaries

- A classwork batch has a server-owned class/assignment reference, teacher
  owner, status (`uploading`, `extracting`, `needs-review`, `approved`, `failed`)
  and idempotency key. Each page belongs to one batch and, only after review,
  one class-rostered learner. Existing `homeworkSubmissions` remain child-owned;
  batch membership is an authorized link, not a replacement ownership model.
- Store proposed marks, approved marks and review events separately from tutor
  outcomes. `HomeworkQuestionView.outcome` tracks learning with Moyo and must
  never be populated by paper grading. Keep an append-only approval history.
- Teacher read/write checks require a current class assignment and enrollment.
  School and district admins get only their scoped aggregate view; a guardian
  sees only their own child's approved work. Revocation takes effect on every
  read and export, including signed crop URLs.
- Original full frames remain on device by default. Upload only reviewed crops
  or necessary page derivatives, strip EXIF, keep seven-day crop expiry unless
  a separately authorized school retention rule applies, and include new
  records in deletion/erasure and no-training checks. No learning-derived CRM
  targeting.
- Bulk import jobs are idempotent and retry per page. An upload success does
  not imply extraction or scoring success. Preserve failed pages and teacher
  corrections across retry and across devices.

## Honest insight rules

| Input state | Teacher view | Allowed downstream use |
| --- | --- | --- |
| Unmatched page | Needs student match | None |
| OCR candidate | Source plus uncertainty | Correction only |
| Corrected transcription | Reviewed text | Tutor context, not a score |
| Proposed key/score | Draft with explanation | Teacher review only |
| Approved score | Mark with approver and source | Class analysis and scoped reporting |
| Weak class sample | Count and uncertainty | Suggest review, not a mastery claim |

Use a minimum denominator in every class percentage. Never average across
different question versions or absent work. An insight includes the student
set, source question IDs, approved revision IDs and rule/model revision so a
teacher can audit it. Dot/Natalie may explain an insight only by referencing
those records; unsupported claims are withheld.

## Acceptance gates

- One ten-question handwritten sheet yields ten ordered review rows, including
  an editable minus-sign error; a two-column sheet retains reading order.
- A mixed batch with duplicates, unmatched pages and one failed scan shows
  each case and never assigns or grades it silently.
- Correcting an answer key recomputes proposed marks; previously approved marks
  require explicit reapproval and remain in the audit trail.
- A teacher sees class patterns with denominators and can drill to approved
  evidence. A single worksheet does not create a proficiency claim.
- Practice and human tutor handoffs contain only the selected learner's
  approved evidence; guardian, teacher and admin access tests include class
  transfer and role revocation.
- Offline capture resumes safely, processing retries do not duplicate student
  records, and second-device review sees the current server revision.
- PDF/export is authenticated, scoped, `no-store`, and retains provenance.
  Source images expire or erase according to policy, including derivative
  thumbnails and job payloads.
- Web, phone, tablet/foldable and accessibility checks pass; physical-device
  capture and database migration tests are required before release.

## Delivery slices

1. Batch/page schema, roster matching, scoped access and retention migration.
2. Capture/import, page failures, per-question source review and append-only
   teacher correction.
3. Draft key/mark engine with independent math checks and teacher approval.
4. Approved-only insights with provenance, editable groups and assignment/
   human tutor handoff.
5. Authorized reports, real-device QA and school rollout.

Source context: [SchoolAI's December 3, 2026 beta announcement](https://schoolai.canny.io/changelog/classwork-review-from-paper-to-insights-beta)
and [its help article](https://help.schoolai.com/en/articles/18597422-score-paper-classwork-with-classwork-review-in-beta).
