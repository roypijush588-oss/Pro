# PRO — GOOGLE AI STUDIO UI/UX + MOTION REDESIGN BRIEF

**Purpose:** Give this complete file to Google AI Studio while the Pro GitHub repository is connected. Implement the redesign directly in the existing repository. This is an engineering handoff, not merely a request for a design description.

## 1. Your role and expected outcome

Act as a senior product designer, mobile-first UX architect, and experienced React frontend engineer.

Redesign Pro as a polished, modern, mobile-first Madhyamik study workspace. Create a genuinely new visual layout and interaction system. Do not merely recolor the current interface or make small cosmetic edits.

Inspect the actual repository before editing. Understand its components, props, state, API calls, data models, routes, and PWA behavior. Then implement the redesign in the source code, verify it, and summarize exactly what changed.

**Do not stop after producing a plan or mockup. Implement the changes.**

## 2. Non-negotiable product rules

1. Pro is specifically an AI study assistant for WBBSE Class 10 Madhyamik. Do not broaden it to other classes, boards, or unrelated productivity use cases.
2. Preserve every existing working feature and its real functionality.
3. Preserve API integrations and server-side security boundaries. Never move Gemini API calls or secrets into browser code.
4. Do not remove or bypass Upstash rate limiting, input validation, origin restrictions, request-size limits, URL protections, or PDF hardening.
5. Do not replace real app behavior with fake demo data, placeholder buttons, static charts, or non-functional controls.
6. Do not delete user data, change the Zustand persistence key, or break saved notes, flashcard sets, quiz sets, and pending summary queue.
7. Do not introduce mandatory sign-in if the current app does not require it.
8. Preserve offline/PWA behavior, install prompts, update prompts, cached assets, and offline status messaging.
9. Keep the familiar blue/white visual identity, but create a new layout, hierarchy, spacing system, and component styling.
10. If an existing feature has limitations, preserve its current behavior and communicate the limitation honestly. Do not invent functionality.

## 3. Existing repository context

The project is a Vite + React + TypeScript application. Observed dependencies include React 19, Vite 6, Tailwind utility styling, Framer Motion 12 / Motion 12, Lucide React, Zustand 5, React Router, React Markdown, remark-math, rehype-katex, KaTeX, MathJax, and vite-plugin-pwa. The app also has Express/server API routes and Gemini integration.

Files inspected:
- src/App.tsx — application shell, active-tab navigation, selected note behavior, mobile navigation, offline banner, PWA prompts.
- src/components/Sidebar.tsx — navigation, recent notes, settings/storage, online/offline indicator.
- src/components/Summarizer.tsx — text/image/link inputs, summary options, image upload, online checks, AI generation.
- src/components/PracticeGenerator.tsx — question session, answers, scoring, explanations, PDF download.
- src/components/NotesList.tsx — saved notes, search, folder filters, open/delete actions.
- src/store/useStore.ts — persistent notes, flashcard sets, quiz sets, pending summaries.
- index.tsx — React entry and routes.
- index.html — viewport, theme color, PWA metadata, MathJax/KaTeX and base styles.
- vite.config.ts — PWA manifest, shortcuts, caching and build configuration.
- package.json — dependencies and scripts.

The repository may have additional files and newer changes. Inspect the current source; do not assume this list is exhaustive.

## 4. Design direction: “Pro Study OS”

Create a premium, calm, focused **Study OS**: a student's personal learning command center. It should feel like a carefully designed modern education product, not a generic admin dashboard.

### Visual principles
- Mobile-first, responsive, comfortable on a phone.
- Clear hierarchy; avoid clutter and excessive nested cards.
- Strong typography, generous spacing, consistent alignment.
- Distinctive but restrained blue.
- Use purposeful learning motifs, progress visuals, and iconography only where they improve comprehension.
- Make the primary action on every screen obvious.
- Keep long study sessions comfortable to read.
- Provide polished empty, loading, success, error, offline, and disabled states.
- Avoid excessive gradients, glassmorphism, neon, oversized decoration, and random animation.
- Do not make every element a card. Use sections, dividers, background surfaces, and typography to create hierarchy.

### Preserve the existing brand palette
- Primary blue: #2563EB
- Dark slate / primary CTA: #111827
- Main surface: #FFFFFF
- App canvas: #F8FAFC or #F9FAFB
- Borders: #E5E7EB
- Secondary text: slate gray
- Success: restrained green
- Warning / exam tip: restrained orange

Suggested reusable design tokens:
- --pro-primary: #2563EB
- --pro-primary-hover: #1D4ED8
- --pro-primary-soft: #EFF6FF
- --pro-ink: #111827
- --pro-canvas: #F8FAFC
- --pro-surface: #FFFFFF
- --pro-border: #E5E7EB
- --pro-muted: #64748B
- --pro-success: #16A34A
- --pro-warning: #F97316

Use consistent radius, spacing, shadow, and focus-ring scales. Prefer subtle borders and soft elevation over heavy shadows. Do not replace the brand with purple, pink, neon, or a completely different palette.

## 5. New responsive application shell

Create a new layout rather than copying the current left sidebar plus simple bottom bar.

### Mobile — primary target
Design and test around 360–430px widths:
- Compact top app bar with Pro identity, contextual page title or greeting, and only useful existing utility actions.
- Clean content canvas with comfortable side padding and safe-area support.
- Refined bottom navigation with 4–5 primary destinations. Recommended: Home, Learn, Practice, Library, plus a visually distinct Create action.
- All existing tools must remain reachable through a well-organized Tools/More area or dashboard shortcuts.
- The Create action opens the existing new-summary workflow.
- Bottom navigation must never cover page content, form buttons, PDF controls, or keyboard-focused fields.
- Use clear active states, labels, touch targets around 44px or larger, and safe-area padding.
- Drawers and sheets need close behavior, sensible scrolling, focus handling, and Escape support where appropriate.

### Tablet and desktop
- Use a refined responsive workspace with a compact navigation rail or collapsible side navigation.
- Keep the main content at a sensible max width; do not stretch it excessively.
- Preserve the same information architecture across breakpoints.
- Use responsive grids only where they improve scanning and selection.

### Preserve all current tab destinations
- new — New Summary
- study — Study Mode
- notemaker — Create Notes
- questions — Question Bank
- practice — Practice Generator
- revision — Quick Revision
- homework — Homework Solver
- notes — My Notes
- flashcards — Flashcards
- exam — Exam Booster
- note-view — Note View with selected-note behavior

Preserve query navigation such as /?tab=notes, all supported tab values, and browser back/forward behavior.

## 6. Screen-by-screen requirements

### A. Home / Study Dashboard
Create a fresh dashboard that acts as the student's launchpad. The existing app currently defaults to the new-summary tab; preserve that entry behavior or introduce a dashboard only if it can be integrated without breaking existing deep links and default workflows.

Include:
- A concise welcome heading such as “Your study space” or “Ready for today?”
- Prominent action to create study material using the existing summary flow.
- Clear shortcuts for Study Mode, Question Bank, Practice, Quick Revision, Homework Solver, Notes, Flashcards, and Exam Booster.
- Counts derived from actual Zustand data: saved notes, flashcard sets, quiz sets, pending summaries.
- Recent notes from the real store with working open actions.
- Online/offline and pending queue status when relevant.
- A compact Quick Start section.

Do not invent daily streaks, marks, study hours, progress, or performance metrics that the app does not store.

### B. New Summary
Preserve text, image, and URL input modes and every existing summary option.
- Clear title and short explanation.
- Elegant segmented Text / Image / Link selector.
- Well-designed text editor/drop area with useful placeholder and focus state.
- Image preview with replace/remove actions and accessible file input.
- URL field with validation and error display.
- Collapsible or sheet-based Summary Settings for length, format, mode, and language.
- Strong Generate button with real loading state.
- Explain when online generation is unavailable offline.
- Keep current API calls, option values, validation, and onSummaryComplete behavior.

### C. Study Mode
Preserve StudyMode behavior and existing lesson/PDF generation.
- Clear topic/source controls.
- Structured lesson hierarchy and readable explanation blocks.
- Formula, key concept, example, and exam-tip callouts.
- Progress only if backed by real state.
- Existing PDF export.
- Start Practice action connected to the existing Practice tab.

### D. Create Notes
Preserve NoteMaker generation behavior.
- Guided source/input area.
- Grouped generation and formatting options.
- Clear preview hierarchy.
- Save/export only where supported.
- Responsive controls with comfortable spacing.

### E. Question Bank
Preserve all question-generation controls and behavior.
- Topic/source area.
- Existing search, difficulty, category, and filter controls.
- Clear exam-style question cards and typography.
- Worksheet/PDF export where supported.
- Start Practice action connected to Practice Generator.

### F. Practice Generator
Preserve question generation, answer selection, scoring, explanations, next-question behavior, finish state, quit confirmation, and PDF download.
- Focused session header.
- Accurate progress indicator based on real question count/current index.
- Readable question panel.
- Large accessible answer options.
- Distinct selected, submitted, correct, and incorrect states.
- Explanation after submission.
- Next and finish actions.
- Results summary using the actual score.
- Quit confirmation dialog/sheet.
- Do not reveal the answer before the current submit flow allows it.

### G. Quick Revision
Preserve RevisionAssistant.
- Topic selection/input.
- Scan-friendly important concepts and key facts.
- Formula/definition callouts.
- Exam-focused visual emphasis.
- Copy/export only where currently supported.

### H. Homework Solver
Preserve current text/image input and solving behavior.
- Source/input section.
- Real processing state.
- Clearly numbered steps when provided by the AI response.
- Formula rendering through the existing Markdown/KaTeX/MathJax pipeline.
- Final answer emphasis.
- Error and retry states.
Do not alter answer-generation logic.

### I. My Notes and Note View
Preserve real Zustand data and actions.
Notes list:
- Search and folder filters.
- Empty state.
- Responsive list/grid of saved notes.
- Open and delete actions; confirmation before destructive actions is preferred.
- Useful date/folder metadata.
Note View:
- Readable long-form typography and math rendering.
- Original text comparison if supported.
- Read Aloud if supported.
- PDF/export if supported.
- AI chat drawer if supported.
- Edit/save if supported.
Never break note IDs, selection, or persisted data.

### J. Flashcards
Preserve actual flashcard sets and data.
- Set selection/list.
- Large tactile card with clear front/back states.
- Smooth 3D flip.
- Previous/next and progress only if supported by current behavior.
- Keyboard and screen-reader accessible alternative to flipping.
- Empty state for users without sets.

### K. Exam Booster
Preserve ExamBoosterView behavior.
- Clear start action.
- Focused question/quiz layout.
- Actual answer and result states.
- No fake leaderboard, rank, or score history.

### L. Settings, storage, PWA, offline
Preserve settings/storage modal and real counts:
- Notes, flashcard sets, quiz sets, pending summaries.
- Online/offline status.
- Install app action.
- Update available prompt.
- Offline banner and queued-summary sync status.

Never claim AI generation works offline if it currently requires the server. Distinguish cached/local content access from online AI generation.

## 7. Motion design system

Use the already-installed Motion/Framer Motion dependency. Follow the import convention already used in the repository (motion/react is used by existing code). Do not add another animation library.

Motion should feel responsive and premium, never distracting or slow.

### Motion principles
- Short, purposeful transitions with consistent easing.
- No perpetual animation on normal content.
- Never delay user interaction for animation.
- Respect prefers-reduced-motion.
- Avoid large parallax, excessive bounce, spinning icons, and animated backgrounds.

Suggested timings:
- Micro interactions: 120–180ms
- Button/selection feedback: 140–200ms
- Small panels: 180–240ms
- Page/section transitions: 220–300ms
- Dialog/sheet entrance: 200–260ms
Use smooth ease-out or low-bounce springs.

### Add these motion moments
1. Page transition: subtle opacity plus 6–10px vertical movement when switching major tabs.
2. Navigation: smoothly moving active indicator and restrained icon/label emphasis.
3. Tool shortcuts: light press feedback and short entrance stagger on initial dashboard load.
4. Cards/lists: short fade/slide entrance with restrained stagger; never animate huge lists.
5. Buttons: pressed-state feedback and real loading indicators.
6. Dialogs/sheets: fade plus slight scale/vertical movement and backdrop transition.
7. Practice: animate progress, selected option, and answer feedback without hiding content.
8. Flashcards: smooth 3D flip, with reduced-motion alternative.
9. Image upload: gentle preview reveal.
10. Loading/empty states: subtle transitions; no endless decorative shimmer.

Use AnimatePresence only where exit transitions are needed. Keep stable keys. Avoid animation wrappers that remount feature components and erase their local state when switching tabs.

## 8. Reusable components and engineering rules

Create reusable primitives where useful:
- AppShell and responsive navigation
- PageHeader and SectionHeader
- ToolShortcut
- PrimaryButton and IconButton
- Surface/Panel
- SegmentedControl
- InputField and TextArea
- EmptyState and LoadingState
- StatusPill
- ConfirmDialog and BottomSheet
- ProgressIndicator

Keep existing feature components as the source of business logic unless a safe refactor is necessary.

Implementation requirements:
- Keep TypeScript types accurate.
- Preserve props and callback contracts.
- Preserve existing API functions and error formatting.
- Keep Zustand store shape and persistence compatible.
- Preserve URL tab parsing and selected-note behavior.
- Preserve PWA safe-area and viewport behavior.
- Use semantic HTML and accessible labels.
- Add visible keyboard focus states.
- Use buttons for actions and links for navigation.
- Avoid clickable non-semantic divs and invalid nested buttons.
- Avoid unnecessary dependencies.
- Avoid monolithic components and dead code.
- Do not leave unused imports, TODO placeholders, or non-functional controls.

## 9. Accessibility

- Touch targets around 44×44px minimum where practical.
- Strong contrast and visible focus rings.
- Labels for icon-only buttons.
- Dialogs/sheets have clear close actions and sensible keyboard behavior.
- Form controls have persistent labels or accessible names.
- Do not rely on color alone for correct/incorrect states.
- Comfortable line length and font sizing.
- Bottom navigation never overlaps content.
- Respect safe areas and on-screen keyboard behavior.
- Support reduced motion.
- Make long study content comfortable to read.

## 10. Performance on mid-range Android

- Avoid expensive blur/filter layers and huge animated backgrounds.
- Avoid rendering all heavy screens simultaneously.
- Avoid unnecessary rerenders and unstable keys.
- Lazy-load heavy components only if safe for routes and PWA behavior.
- Prefer transform/opacity animations.
- Avoid oversized images and unnecessary remote assets.
- Do not add large libraries for minor effects.
- Preserve current build and deployment setup.

## 11. Preserve content rendering and exports

Do not break React Markdown, remark-math, rehype-katex, KaTeX styles, MathJax, or existing formula-box, key-concept, exam-tips, example, and practice-questions styling. Improve appearance if needed, but retain class hooks and rendering behavior.

Preserve PDF export and print rendering. Check that redesigned navigation and backgrounds do not appear incorrectly in exported documents.

## 12. Verification checklist

Run the checks available in the repository:
1. npx tsc --noEmit
2. npm run lint
3. npm test
4. npm run build

Fix failures introduced by the redesign. Do not hide or silently ignore failures. Report checks that could not run and distinguish existing failures from new ones.

Inspect the UI at 360–390px, 414–430px, tablet, and desktop widths if preview/browser tools are available.

Manually verify:
- Default app launch and navigation to every tab.
- Deep link such as /?tab=notes.
- Browser back/forward behavior.
- Summary using each existing input mode where possible.
- Open a note and return to the notes list.
- Search/filter notes and delete safely.
- Practice: select, submit, explanation, next, finish.
- Flashcard flip.
- Settings/storage.
- Online/offline messaging and PWA install/update where testable.
- No API key is exposed in client code.

## 13. Scope discipline

This is a UI/UX and motion redesign, not a backend rewrite.

Do not change Gemini model selection or API endpoint behavior, server request schemas, rate limits, security policy, persistence format, or add authentication, subscriptions, analytics, or tracking. Do not fabricate study statistics. Do not remove features to simplify the redesign. If current code differs from this brief, trust the current repository and adapt safely.

## 14. Final report required

When implementation is complete, report:
1. Screens/components redesigned.
2. New reusable UI components.
3. Motion interactions added.
4. How the old color identity was preserved.
5. Existing features and data flows preserved.
6. TypeScript, lint, test, and production build results.
7. Known issues or incomplete items.
8. Exact files changed.

**Success means the redesigned UI is implemented in the existing application and its important current workflows still work—not merely that a design description has been generated.**
