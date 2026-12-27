# Easy Medical Research — interaction and visual refresh

The owner supplied an Android reference APK. It was inspected statically (not executed): React Native/Hermes bundle, blue-and-mint launcher identity, search, groups/filter labels, dark/light appearance, haptic/animation and navigation identifiers. These establish design cues, not a pixel-perfect recreation or a verified recording of the native app. No reference assets, code or brand marks have been reused or committed.

## Design changes
- Existing Easy Medical Research logo and four main destinations retained. The three home entry points remain in the owner's order.
- Compact home with inline tool search, immediate book/course access, current project shortcut, grouped touch-sized rows, brighter restrained research blue and mint for completion.
- Unified light/dark tokens, calmer header, active-tab pill, responsive desktop navigation, responsive phone sheets, accessible focus, and fast press feedback. Removed blanket page-entry animation delays.
- Assistant presents start choices and current project in the same visual system. Tools includes All, Quick jobs and By stage; searching always searches all tools.
- Education promotes the main course and ebook separately from supplementary courses. Course starts on the current unlocked lesson, with outline one tap away; selected answers receive explicit feedback and existing locking/progress logic is unchanged.
- Ebook opens at the top of its first section, uses a concise toolbar, independent reader day/night contrast, visible section position and collapsible table of contents. Original scientific content, figures, sources and formulas are not modified.
- Firebase/authentication/rules, course data and project storage were not changed. No manuscript or APK is included in the Git branch.

## Tests
- Existing 1,500 unit tests.
- Route SSR smoke across normal/empty/null/older stored data; added shell assertions for entry-point ordering and direct book/course links.
- Production Vite build.
- Local Chromium test fixture, using production screen/reader/quiz components and synthetic material (no production account or data): six surfaces (home, assistant, education, book, tools, sample lesson) across five layouts (360px, 390px, 1280px, dark mode and forced RTL layout). Checked horizontal overflow, search -> sample size, search clear, tool filters, bookmark, text size, independent night mode, outline, quiz feedback, and inspected screenshots. Existing language policy is unchanged.
- Native Android build and real authenticated project/reader integration require deployment verification and the owner's device check.
