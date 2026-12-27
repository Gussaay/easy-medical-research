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

## Research services conversation inbox
The requester and currently authorized team managers (admin and super_user roles) can communicate in real time within each research service request. A general inquiry opens a conversation without requiring an external phone number; the four existing service forms still work with in-app, optional WhatsApp or email contact. Existing service replies are shown as earlier replies, not erased. No message is sent externally by this feature.

Messages live in the request's private `messages` subcollection, with verified sender UID/role and server timestamp. Atomic append + parent last-message metadata is required by rules. Only active participants may read/write messages; a message cannot be edited or deleted from the client. Closed requests show their history and require a new conversation or explicit manager reopening. Personal read markers supply unread badges, search and filters; they are not readable by other users. No patient file, research library or project is automatically attached; the composer warns against identifiable patient data. This is access-controlled communication, not a claim of end-to-end encryption. Team access remains the app's existing administrator/super-user policy. The team inbox uses the latest 200 request updates as before; individual users can see their own conversations.

Security validation: Firestore emulator allow/deny suite verifies genuine participant writes, anonymous/stranger/supervisor rejection, impersonation, wrong sender, closed and blocked accounts, message edits/deletes, orphaned and forged pointers, invalid text, private read receipts, and existing reply/status compatibility. Local browser fixture with synthetic threads checks learner and manager inbox, unread filter, compose/send, status controls and read-only closed conversations at small phone/mobile/desktop and dark mode. No production message was sent in testing.
