# Importing the complete Easy Paediatric Research Guide privately

**Never commit the full copyrighted manuscript, course JSON or figures to this public repository.**
The public companion remains the chapter summaries and synthetic resource downloads. The full course
is loaded only by signed-in active accounts from the currently activated imported edition.

## Package

Author's privately delivered ZIP: `course.json` at ZIP root and image files at `assets/...`.
Format `easy-medical-research-course`, version 1, course ID `easy-paediatric-research-v1`.
Each module and section has a stable ID and increasing integer order. Section `read` contains
ordered heading, paragraph, list, table, image/page, code, note, video, question, reveal, exercise
blocks. Stable block IDs preserve individual activities and progression across editions. Each
lesson requires at least a question, reveal or exercise: unresolved placeholder videos never
block progress. Pre-test and post-test exercise links must be the last blocks of first and last
lessons. Exercises are editable in Manage mode while draft. Facilitator notes marked
"From your facilitator" or "Course timetable" are saved only to separate manager-only docs.

Offline dry run:
```
node scripts/validate-private-course.mjs /private/location/course.zip
```
This is structural validation, not a source coverage check; retain the author's independent
verbatim/source-line coverage audit and content review. The production ZIP may contain no unexpected
files, scripts, HTML or SVG. Only referenced PNG/JPEG/WebP figures are admitted.

## Approved import and publish

1. **Deploy the code and security rules first**, by an authorised PR merge, and verify that
   existing Home, public companion and account-gated tools still work. Storage rules consult
   Firestore; enable/verify the project's cross-service Rules permission when Firebase prompts.
2. Sign in as an active admin/super user. Admin → Book course. Select the private ZIP from device.
   The dry run parses it locally, displays counts, checks errors and lists module/lesson titles.
   The dry run does not write content to the database. Review its report with the owner.
3. After explicit owner approval, type `IMPORT DRAFT`. This uploads only to a unique
   `bookCourseBatches/{batch}` and `bookCourses/{batch}/assets/...`. Every object/document is tagged
   `importBatch`. No existing version, user project, user record or public publication is
   modified. If interrupted, undo the exact staged batch rather than starting over blindly.
4. Preview the draft, review exercises, and separately type `PUBLISH COURSE` only after approval.
   Atomic pointer activation makes that edition visible; previous version remains intact.
5. In Learn mode, everyone including managers follows sequential locks based on required
   activities; management previews are separate and do not record learner progress. Test signed
   in with a test account, including the quiz popup, wrong/right answers and blocked next lesson.
6. Revert publication (separate confirmation) restores the previous version or withdraws this
   version. Undo Import (unpublished or interrupted batch only) deletes exactly the imported
   documents and tagged assets listed in manifest. It never deletes learner progress.
7. For updates, preserve stable lesson and block IDs. Import as a new draft; never modify the
   published edition in place. Progress keys are independent of the import batch; existing
   completion data remain stored. Review edits made in the previous draft before creating an
   updated package. No migration removes existing companion-project or progress data.

Do not perform any live import, activation, rollback or deletion without the owner's explicit
authorization on the displayed scope. The code alone does not publish or import any book data.
