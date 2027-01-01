# Six-stage research workspace

The owner wants the app to follow the main illustrated Easy Paediatric Research Guide rather than present competing modules. This is a navigation/UX change, not a new research engine.

- Home retains the previously approved three gateways, in order: practical research workspace, book & training, research services/messaging. The main book and course are prominent; supplementary material is on Learn.
- The four bottom tabs are Home, Workspace, Learn and Tools. The Tools directory follows the same six stages as a project; quick jobs are a separate view (not a duplicate list).
- Research question → Literature review → Protocol → Data & analysis → Manuscript → Publication. Systematic reviews use Studies within data/analysis; individual-data projects use questionnaire/data/analysis. Case reports retain only their applicable route steps. Starting from an existing manuscript does not invent missing prior work.
- Existing pathway, step and project IDs remain unchanged. The existing `known` and `evidence` steps now belong to Literature review. No database migration or loss of completion logs is needed. Legacy stage aliases and standalone URLs continue to work; project-specific tool links carry the project ID and return to their originating stage.
- Project stages lead to the corresponding guide chapter (reader link, not simulated course progress). Course progress and manuscript/data work remain separate. The private book/course store, permissions, messaging and scientific calculations are unchanged.
- Project-specific literature search keeps the chosen project when switching between Find and Ask; save controls file newly saved papers to that project. Existing cross-project duplicate identity handling remains a reference/library-layer concern.
- Quick jobs use an explicit standalone context; project-aware tools can still select a project deliberately.

Validation: targeted unit tests for stage order/legacy logs, groups and tool reachability, existing route smoke using synthetic saved states, and signed-in local browser acceptance against demo-era emulators (390 px mobile, 1280 px desktop). Browser requests are restricted to loopback. No actual user manuscripts, patient records, production accounts or deployed services are used. The private course/reader content is not present in the emulator; links and availability gates are tested, not production course content.
