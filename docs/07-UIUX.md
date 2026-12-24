# 07 — UI/UX & Design System

Akechi Lms · v1.0 · 2026-07-22
Bar: Linear's density, Notion's calm, Stripe's clarity, Apple's restraint. **Not Moodle.**

---

## 1. Design principles

1. **The next action is always obvious.** Every screen answers "what do I do here?" in under 2 seconds.
2. **Density with air.** Show real information, not padding — but never a wall.
3. **Honest states.** Loading, empty, error, partial, degraded, and offline are designed, not afterthoughts. Never a fake chart.
4. **Progressive disclosure.** Defaults are simple; power lives one click deeper (filters, bulk, advanced settings).
5. **Motion explains, never entertains.** 150–250ms, ease-out, and fully disabled under `prefers-reduced-motion`.
6. **Keyboard-first for staff, thumb-first for learners.** Both must be complete paths.
7. **Accessible by construction.** If a control cannot be operated by keyboard and screen reader, it does not ship.

---

## 2. Design tokens

Colors in **OKLCH** for perceptually even ramps and reliable contrast in both themes.

```css
:root {
  /* Brand — overridable per tenant at runtime via CSS variables */
  --brand-500: oklch(0.58 0.19 264);   /* indigo */
  --brand-600: oklch(0.51 0.20 264);
  --accent-500: oklch(0.72 0.17 195);  /* teal */

  /* Semantic */
  --success: oklch(0.65 0.16 150);
  --warning: oklch(0.78 0.15  75);
  --danger:  oklch(0.58 0.20  27);
  --info:    oklch(0.65 0.14 240);

  /* Surfaces (light) */
  --bg: oklch(0.99 0 0);
  --surface: oklch(1 0 0);
  --surface-2: oklch(0.975 0.002 264);
  --border: oklch(0.92 0.004 264);
  --fg: oklch(0.22 0.01 264);
  --fg-muted: oklch(0.52 0.01 264);

  /* Scale */
  --radius: 0.625rem;  --radius-sm: 0.375rem;  --radius-lg: 1rem;
  --space: 0.25rem;    /* 4px base; all spacing is a multiple */
  --shadow-1: 0 1px 2px oklch(0 0 0 / 0.06);
  --shadow-2: 0 4px 16px oklch(0 0 0 / 0.08);
  --font-sans: "Inter Variable", system-ui, sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, monospace;
}
@media (prefers-color-scheme: dark) { :root { --bg: oklch(0.16 0.01 264); --surface: oklch(0.19 0.012 264); … } }
:root[data-theme="dark"] { /* explicit toggle must win over the media query, both directions */ }
```

**Type scale** (fluid, `clamp()`): display 32/40 · h1 24/32 · h2 20/28 · h3 16/24 ·
body 14/22 · small 13/20 · caption 12/16. Staff UI baseline is 14px; learner content is 16px.

**Tenant theming:** branding writes only `--brand-*`, `--accent-*`, `--radius`, and the logo
into a `<style>` block on the server-rendered shell. Contrast is validated at save time — a
tenant cannot pick a brand color that fails AA against their chosen surface; the picker shows
the failure and suggests the nearest passing shade.

---

## 3. Component inventory (`packages/ui`)

**Primitives (shadcn base, restyled):** Button (5 variants × 4 sizes) · IconButton · Input ·
Textarea · Select · Combobox · MultiSelect · TagsInput · Checkbox · Radio · Switch · Slider ·
DatePicker · DateRangePicker · TimePicker · Label · Badge · Avatar · AvatarGroup · Tooltip ·
Popover · DropdownMenu · ContextMenu · Dialog · Sheet/Drawer · AlertDialog · Tabs ·
Accordion · Separator · ScrollArea · Progress · Spinner · Skeleton · Toast · Breadcrumb ·
Pagination · Command (⌘K) · Kbd · Alert · Card · Collapsible · HoverCard · Resizable.

**Composites:** DataTable (server sort/filter/paginate, column show-hide-reorder-resize,
density toggle, selection model, sticky header, virtualized rows) · BulkActionBar ·
FilterBuilder (AND/OR groups) · SavedViewSwitcher · ImportWizard (upload → map → validate →
dry-run → commit) · ExportDialog · FileUpload (drag-drop, chunked, progress, AV state) ·
RichTextEditor + sanitized Renderer · MentionInput · Stepper · EmptyState (CTA required) ·
ErrorState (retry + request id) · ModuleStub · PageHeader · StatCard · ChartContainer ·
Sparkline · TreeView · OrgChart · AccessibleDnD (dnd-kit; keyboard + touch + menu fallback) ·
DiffViewer · CalendarView (month/week/day/agenda) · KanbanBoard (accessible) · Timeline ·
CommentThread · UserPicker · CoursePicker · PermissionPicker · `<Can>` · ProductTour.

**Domain components:** VideoPlayer (HLS, speed, quality, captions, chapters, notes, watermark,
PiP, shortcuts) · TranscriptPane (click-to-seek, search) · SyllabusTree (progress per node) ·
LessonShell · ProgressRing · QuestionRenderer (all 11 types, authoring + attempt + review
modes) · QuestionPalette · ExamTimer (server-synced, drift-corrected) · RubricGrid ·
GradebookGrid (spreadsheet-like, keyboard navigation, inline edit) · AttendanceSheet ·
CertificateCanvas (drag-drop designer) · ScorecardForm · PipelineBoard · InvoiceView ·
SeatMap (live class) · WhiteboardEmbed.

**Every component ships with:** Storybook story · axe check that fails the build on violation ·
light + dark visual snapshot · keyboard interaction test · 360px story.

---

## 4. Layout system

```
┌─ Topbar 56px ─────────────────────────────────────────────────────────┐
│ [☰] [Tenant logo] [Global search ⌘K]        [AI] [🔔] [Help] [Avatar▾] │
├─ Sidebar 240px ─┬─ Content ────────────────────────────────────────────┤
│ (collapsible    │  PageHeader: Breadcrumb / Title / Actions            │
│  to 64px icons) │  ────────────────────────────────────────────────    │
│  permission-    │  Filters bar (sticky)                                │
│  filtered nav   │  Content region (max-width 1440, fluid)              │
│                 │                                                      │
│  [Storage 62%]  │                                                      │
│  [Plan: Pro]    │                                                      │
└─────────────────┴──────────────────────────────────────────────────────┘
```
Breakpoints: `sm 640` · `md 768` · `lg 1024` · `xl 1280` · `2xl 1536`.
Sidebar → bottom tab bar below `lg` for learners; → drawer for staff.
Content max width 1440px; tables may extend full-bleed with their own horizontal scroll
container — **the page body never scrolls horizontally.**

---

## 5. Interaction standards

| Pattern | Standard |
|---|---|
| Save | Autosave with a "Saved · 2s ago" indicator on authoring surfaces; explicit Save on settings and money |
| Destructive | AlertDialog naming the object; type-to-confirm for tenant/course/user deletion |
| Optimistic UI | Apply immediately, roll back with a toast + Retry on failure |
| Long operations | Inline progress + a job entry in the notification tray; never a blocking modal |
| Forms | Inline validation on blur, summary on submit, focus moves to the first error, unsaved-changes guard |
| Tables | Server sort/filter/paginate always. If sorting is unsupported, the header is not clickable |
| Search | ⌘K global palette: navigate, search entities, run actions, jump to recent |
| Shortcuts | `?` help · `⌘K` palette · `g then d/c/s/a` go-to · `c` create · `/` focus search · `e` edit · `⌘↵` submit |
| Errors | Human sentence + what to do + request id to copy. Never a raw stack or code |
| Offline | Banner + queued writes; the video player and exam runtime keep working from cache |
| Notifications | Toast (transient) vs tray (durable). Never both for the same event |

---

## 6. Wireframes

### 6.1 Student dashboard
```
┌──────────────────────────────────────────────────────────────────────┐
│ Good evening, Sana                              🔥 12-day streak      │
├──────────────────────────────────────────────────────────────────────┤
│ ┌─ CONTINUE LEARNING ──────────────────────────────────────────────┐ │
│ │ ▶ Thermodynamics · Lesson 12: Entropy                            │ │
│ │   ████████████░░░░░░ 62%   14 min left        [ Resume ]         │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│ ┌ DUE THIS WEEK (3) ─────────────┐ ┌ UPCOMING LIVE ────────────────┐ │
│ │ ● Assignment 4    Tue · 2 days │ │ Organic Chem · Today 6:00 PM  │ │
│ │ ● Mock Test 2     Thu          │ │                     [ Join ]  │ │
│ │ ● Lab report      Fri          │ │ Physics Doubts · Wed 5:00 PM  │ │
│ └────────────────────────────────┘ └───────────────────────────────┘ │
│ ┌ MY COURSES ────────────────────────────────────────── [View all] ─┐ │
│ │ [thumb] Physics XII    68% ▓▓▓▓▓▓░░░   Next: Wave Optics          │ │
│ │ [thumb] Chemistry XII  41% ▓▓▓▓░░░░░   Next: Aldehydes            │ │
│ └───────────────────────────────────────────────────────────────────┘ │
│ ┌ PERFORMANCE ───────────────┐ ┌ FEES ──────────────────────────────┐ │
│ │ Avg 78% · rank 14/240      │ │ Installment 3  ₹12,000  due Aug 5  │ │
│ │ Weakest: Thermodynamics    │ │                        [ Pay now ] │ │
│ └────────────────────────────┘ └────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────┘
```

### 6.2 Course player
```
┌─ ‹ Physics XII ──────────────────────── 68% ▓▓▓▓▓▓░░░ ── [⛶] [⚙] ────┐
├──────────────────────────────────┬───────────────────────────────────┤
│                                  │ SYLLABUS            [search…]     │
│      ▶  VIDEO 16:9               │ ▾ Module 3 · Optics      6/8      │
│                                  │   ✓ 3.1 Reflection      12:04     │
│  ├──●────────────────┤  8:12/16:40│   ✓ 3.2 Refraction      18:30     │
│  [▶] 1.5× [CC] [⚙] [⤢] [PiP]     │   ▶ 3.3 Wave Optics     22:15  ←  │
│                                  │     3.4 Quiz            10 Q      │
├──────────────────────────────────┤   ▸ Module 4 · Electricity  0/12  │
│ Overview │ Notes │ Transcript │  │                                   │
│ Q&A │ Resources │ Announcements  │ [ ← Prev ]        [ Next → ]      │
├──────────────────────────────────┴───────────────────────────────────┤
│ 08:12  Snell's law derivation — revise before the test   [+ Add note]│
└──────────────────────────────────────────────────────────────────────┘
```
Below `lg`: video pins to the top, syllabus becomes a bottom sheet, tabs become a segmented
control, notes open full-screen.

### 6.3 Course builder
```
┌ Physics XII · Draft v2 ─── Autosaved 3s ago ── [Preview] [Submit for review] ┐
├─ Structure ────────────────┬─ Lesson editor ────────────────────────────────┤
│ ⠿ Module 1 Mechanics    ⋮  │ Title  [ Wave Optics                        ]  │
│   ⠿ Unit 1.1 Kinematics ⋮  │ Type   ( Video ▾ )                             │
│     ⠿ Lesson · Video    ⋮  │ ┌────────────────────────────────────────────┐ │
│     ⠿ Lesson · Quiz     ⋮  │ │ ✓ wave-optics.mp4 · READY · 22:15          │ │
│   + Add lesson             │ │ Transcript ✓  Captions ✓  Chapters 6 ✓     │ │
│ ⠿ Module 2 Optics       ⋮  │ └────────────────────────────────────────────┘ │
│   + Add unit               │ Release  ( 3 days after enrollment ▾ )         │
│ + Add module               │ Complete ( Watch 80% ▾ )                       │
│                            │ ┌ ✨ AI ASSIST ──────────────────────────────┐ │
│ Keyboard reorder:          │ │ [Notes] [Flashcards] [20 MCQs] [Summary]   │ │
│ ↑↓ move · space to grab    │ │ Outputs land as drafts you review.         │ │
└────────────────────────────┴─└────────────────────────────────────────────┘─┘
```

### 6.4 Exam runtime
```
┌ Mock Test 2 · Physics ───────────── ⏱ 42:18 left ── [Submit test] ──┐
├──────────────────────────────────────────┬──────────────────────────┤
│ Q 14 of 60                    +4 / −1    │ PALETTE                  │
│                                          │  1  2  3  4  5  6  7  8  │
│ A convex lens of focal length 20cm…      │  ✓  ✓  ⚑  ✓  ○  ✓  ✓  ✓  │
│                                          │  9 10 11 12 13 [14] 15   │
│  ○ A. 10 cm      ○ B. 20 cm              │  ✓  ○  ✓  ⚑  ✓  ●   ○   │
│  ● C. 30 cm      ○ D. 40 cm              │                          │
│                                          │ ✓ answered 9  ⚑ review 2 │
│ [⚑ Mark for review]  [Clear]             │ ○ unseen 49              │
│ [ ‹ Previous ]            [ Next › ]     │ ● current                │
├──────────────────────────────────────────┴──────────────────────────┤
│ ● Saved 4s ago · connection stable                                  │
└─────────────────────────────────────────────────────────────────────┘
```
Disconnect shows an amber banner "Reconnecting — your answers are saved locally"; the timer
keeps running from the server deadline and never resets on resume.

### 6.5 Gradebook
```
┌ Gradebook · Physics XII · Batch A ── [Scheme: Percentage ▾] [Export] [Publish]┐
│ Search students…      Columns ▾   Density ▾                                   │
├──────────────┬──────┬──────┬──────┬──────┬───────┬──────────┬────────────────┤
│ Student      │ Q1   │ A1   │ Mid  │ Lab  │ Att % │ Total    │ Grade          │
│              │ /10  │ /20  │ /50  │ /20  │       │ /100     │                │
├──────────────┼──────┼──────┼──────┼──────┼───────┼──────────┼────────────────┤
│ Aarav S.     │  8   │  17  │  41  │  18  │  92%  │  84.0    │ A              │
│ Sana K.      │  9   │  19  │  44  │  20  │  96%  │  92.0    │ A+             │
│ Rohit M.     │  4   │   9  │  22  │  11  │  61%  │  46.0    │ D  ⚠ at risk   │
├──────────────┴──────┴──────┴──────┴──────┴───────┴──────────┴────────────────┤
│ 3 selected  [Message] [Override grade] [Export]        Unpublished · 42 rows  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 6.6 Admin — roles editor
```
┌ Roles ─────────────────────────────────────────── [+ New role] [Clone] ┐
├ Roles (12) ──────────┬─ Teacher (system template · cloned) ────────────┤
│ Institute Admin   18 │ Name [ Senior Teacher            ]  Scope COURSE│
│ Principal          6 │ ┌ PERMISSIONS ──────────── 84 of 420 selected ─┐│
│ Teacher           42 │ │ ▾ Courses            [12/24]  ◐              ││
│ ▸ Senior Teacher   0 │ │    ☑ view ☑ create ☑ update ☐ delete         ││
│ Student          912 │ │    ☐ publish ☐ approve ☑ submit              ││
│ Parent           640 │ │ ▸ Assessments        [18/28]  ◐              ││
│ Counsellor         4 │ │ ▸ Finance            [ 0/22]  ○              ││
│                      │ └───────────────────────────────────────────────┘│
│                      │ ⚠ 42 users are affected.  [Preview diff] [Save] │
└──────────────────────┴─────────────────────────────────────────────────┘
```

### 6.7 Empty & error states (the standard)
```
┌──────────────────────────────────────────┐   ┌──────────────────────────────────┐
│            ( illustration )              │   │            ⚠                     │
│        No courses yet                    │   │  We couldn't load your courses.  │
│  Create your first course, or start      │   │  This is on us, not you.         │
│  from a template.                        │   │  [ Try again ]  Request id: r_8f │
│  [ Create course ]  [ Browse templates ] │   └──────────────────────────────────┘
└──────────────────────────────────────────┘
```
Every EmptyState **must** carry a primary action. An empty state without a CTA fails review.

---

## 7. Dashboard designs (widget grid, per role)

Each widget declares `{ id, permission, featureFlag, defaultSpan, refreshInterval }`. Hidden
widgets collapse the grid — no gaps, no 403 cards. Users can rearrange (keyboard-accessible)
and the layout persists per user per role.

| Role | Widgets (default order) |
|---|---|
| **Student** | Continue learning · Due this week · Upcoming live · Progress by course · Performance vs batch · Fees due · Announcements · Streak |
| **Teacher** | My batches today · Grading queue (n pending) · At-risk students · Content pipeline status · Upcoming live classes · Recent Q&A · Course ratings |
| **Academic Head** | Approvals pending · Curriculum coverage · Teacher output · Batch performance heatmap · Attendance alerts · Content publish funnel |
| **Institute Admin** | Enrolments (period compare) · Revenue · Attendance % · Active learners · Support tickets · Staff activity · Storage & quota |
| **Owner** | Revenue by branch · Enrolment funnel · Collections vs target · Teacher performance · Churn/dropout · Marketing ROI · Cash outstanding |
| **Parent** | Each child card (attendance, latest marks, next class, fee due) · Messages · Calendar |
| **Counsellor** | My leads by stage · Due follow-ups · Today's calls · Conversion rate · Recent enquiries |
| **Finance** | Collections today/MTD · Outstanding ageing · Failed payments · Refunds pending · Upcoming installments |
| **Placement** | Open drives · Applications by stage · Interview schedule · Placement % · Recruiter activity |
| **Super Admin** | Tenants (active/trial/suspended) · Platform MRR · System health · Job queues · Error rate · Storage/AI usage by tenant · Recent audit events |

Rules: numbers link to the filtered list that produced them · every widget states its period and
last-refresh time · a widget with no data renders its own honest empty state · **no widget ever
renders sample data**.

---

## 8. Mobile & responsive

| Surface | ≥1024px | 768–1023 | <768 |
|---|---|---|---|
| Navigation | Sidebar | Collapsed icon rail | Bottom tabs (learner) / drawer (staff) |
| Dashboard | 12-col grid | 6-col | Single column, priority order |
| Course player | Split (video + syllabus) | Video + collapsible syllabus | Video pinned top, syllabus bottom sheet |
| DataTable | Full table | Hidden low-priority columns | **Card list** with the 3 key fields + overflow menu |
| Course builder | 3-pane | 2-pane | Structure and editor as separate screens |
| Exam | Question + palette | Question + drawer palette | Question full-screen, palette in a sheet |
| Gradebook | Full grid | Frozen first column | Per-student view, not a grid |
| Forms | 2-column | 1-column | 1-column, sticky action bar |

Mobile rules: touch targets ≥ 44×44 · bottom sheets over modals · sticky primary action ·
swipe-back only where it does not conflict with a carousel · no hover-only affordance anywhere ·
video defaults to the data-saving rendition on a metered connection · exam entry warns on a
weak connection before starting.

**PWA:** installable, offline shell, cached course structure and downloaded lessons, background
sync of progress and answers, web push for reminders.

---

## 9. Accessibility (WCAG 2.2 AA — contractual)

- Contrast ≥ 4.5:1 body / 3:1 large & UI, verified in **both** themes by an automated token test.
- Every interactive element is reachable and operable by keyboard; visible focus ring with a
  2px offset that survives on every background.
- Drag-and-drop (course structure, kanban, certificate designer, dashboard widgets) always has
  a keyboard path (grab with space, move with arrows) **and** an equivalent menu action.
- Landmarks and headings in order; one `h1` per page; skip-to-content link.
- Live regions for autosave, timers, toasts, and job status. The exam timer announces at
  10/5/1 minutes remaining.
- All media: captions required for published video; transcripts available; no autoplay with sound.
- Forms: labels always visible (no placeholder-as-label), errors linked via `aria-describedby`,
  required state announced.
- Respects `prefers-reduced-motion` and `prefers-contrast`; supports 200% zoom and 320px width
  without loss of function.
- Testing: axe in Storybook (build fails on violation) + Playwright axe scan per route +
  manual NVDA/VoiceOver pass on the 12 critical screens each phase.

---

## 10. Content & voice

Sentence case everywhere (no Title Case buttons) · verbs on buttons ("Create course", not
"Submit") · numbers formatted per locale · dates relative under 7 days then absolute ·
errors say what happened, why, and what to do next · never blame the user · never use "simply",
"just", or "obviously" · empty states are encouraging, not apologetic · AI output is always
labelled as AI-generated and as a draft.
