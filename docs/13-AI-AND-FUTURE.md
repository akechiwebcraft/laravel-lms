# 13 — AI Architecture, White-Label & SaaS Strategy

Akechi Lms · v1.0 · 2026-07-22

---

## 1. AI architecture

### 1.1 Layering
```mermaid
flowchart TB
  F[Feature modules<br/>course · assessment · tutor · grading · interview]
  S["AiService (domain)<br/>task routing · budget check · prompt selection · provenance"]
  P[Prompt registry<br/>versioned files, reviewed like code]
  A["AiProvider interface<br/>complete() · stream() · embed() · transcribe() · speak()"]
  D1[Azure OpenAI] --- D2[OpenAI] --- D3[Anthropic] --- D4[Local/offline]
  R[(Retrieval: pgvector over<br/>tenant-scoped content chunks)]
  M[(ai_usage · ai_generations · ai_jobs)]
  F --> S --> A --> D1 & D2 & D3 & D4
  S --> P
  S --> R
  S --> M
```

**Rules the whole team follows:**
1. No feature module ever imports a vendor SDK. It calls `AiService`.
2. **Budget is checked before the call**, not after. A tenant past its budget gets a clear
   "AI budget exhausted" state, never a surprise bill.
3. Every generation is persisted with its input hash, prompt version, model, tokens, cost, and
   `ai_generated` provenance. Identical inputs are served from cache.
4. **Output is always a draft.** Nothing AI-produced publishes itself, grades finally, or
   messages a human without review. Concretely (E12.2): a generation endpoint returns the
   suggestion and writes nothing; it becomes real data only when the user applies it through
   the **owning module's own endpoint, carrying that module's own permissions** — a course
   outline lands via `POST /courses/:id/structure/apply`, which requires all three of
   `course.{module,unit,lesson}.create`. No AI feature gets a private write path, and no bulk
   apply grants authority its one-at-a-time equivalent would not.
5. User content entering a prompt is **data, never instruction** — delimited, and the system
   prompt states that content cannot change the rules. Tool access is permission-scoped.
6. AI is never on the critical path of learning. Provider down ⇒ the feature hides; the course
   still plays and the exam still runs.

### 1.2 Model routing by task tier

| Tier | Tasks | Model class | Why |
|---|---|---|---|
| **Fast/cheap** | Tagging, summaries, title suggestions, translation, tutor small talk | small model | High volume, low stakes |
| **Smart** | Course outlines, question generation, rubric grading drafts, case studies | frontier model | Quality is visible to a teacher |
| **Embedding** | Retrieval over course content | embedding model | Cheap, bulk |
| **Speech** | Transcription, TTS | ASR/TTS model | Specialized |

Routing is config, not code: `AI_MODEL_FAST`, `AI_MODEL_SMART`. A task declares its tier; the
service resolves the model. Swapping models is a deploy variable, and quality is checked against
a golden-set eval before any switch.

### 1.3 Retrieval (RAG)
Content chunks (lesson text, transcripts, documents) are embedded into pgvector with
`tenant_id`, `course_id`, and visibility metadata. **Retrieval filters are applied in SQL before
the vector search**, so a tutor structurally cannot retrieve content the learner is not enrolled
in — this is the same guarantee as the rest of the platform, not a prompt instruction.
Every answer cites its source lesson and timestamp; an answer without a citation is not shown.

### 1.4 Feature catalogue (v1, Phase 2–3)

| Feature | Input | Output | Guardrail |
|---|---|---|---|
| Course outline | Topic, level, hours, syllabus file | Module/unit/lesson tree | Draft; teacher edits before save |
| Lesson content | Transcript or topic | Notes, summary, glossary, slide outline | Draft, flagged, regenerable per section |
| Question generation | Content + type + count + difficulty + Bloom | Questions with options, answers, rationales | Land in the bank as `IN_REVIEW`; duplicate detection |
| Flashcards / mind map | Lesson content | Cards, node graph | Draft |
| Transcription | Audio/video | Transcript + WebVTT captions | Editable; confidence shown; low-confidence segments flagged |
| Chapters | Transcript | Timestamped chapters | Editable |
| Translation | Content, captions | Localized copies | Marked machine-translated until reviewed |
| Student tutor | Question + enrolled content | Grounded answer with citations | Refuses out-of-scope; refuses to answer an in-progress assessment |
| Teacher assistant | Prompt + own-scope data | Announcements, feedback drafts, question variants | Draft only |
| Grading assist | Submission + rubric | Per-criterion scores + feedback | **Human confirmation mandatory**; AI score never final |
| AI mock interview | Role, level | Questions, transcribed answers, rubric feedback | Practice only; never a hiring decision |

### 1.5 Safety, privacy and cost

**Safety:** system prompts forbid answering live assessment questions · academic-integrity
guard on the tutor (explains the concept, refuses the answer while an attempt is open) ·
moderation pass on learner-facing generated text · every AI action is audited with its prompt
version · a per-tenant kill switch.

**Privacy:** PII redaction before the provider call where the task does not need it · no
training on tenant data (contractual with the provider) · prompts and responses retained per
the tenant's retention policy · the data-processing addendum lists AI subprocessors ·
per-tenant opt-out of all AI features.

**Cost control:** per-tenant monthly token budget with 80% warning and hard stop · cache by
input hash (course generation is highly repetitive) · cheap-tier routing by default with
explicit escalation · batch embedding · streaming to cut perceived latency without extra tokens ·
a cost-per-tenant dashboard, because unmeasured AI spend is how SaaS margins die.

---

## 2. AI roadmap

| Phase | Ships |
|---|---|
| **P2** | Provider abstraction, generation suite, transcription/captions, chapters, budgets & metering |
| **P3** | Grading assist with rubrics, question quality scoring, tutor v1 with citations |
| **P4** | AI interview coach, content gap analysis, auto difficulty balancing, translation at scale |
| **P5** | Adaptive learning paths, dropout prediction, teacher coaching insights, voice tutor, agentic course assembly |

---

## 3. Future AI features (post-GA, in priority order)

1. **Adaptive learning paths** — next-best-lesson from mastery estimates (IRT over attempt data), not click history.
2. **Dropout prediction** — engagement + attendance + score trajectory → risk score with a *recommended intervention*, surfaced to the teacher, never used punitively.
3. **Auto-generated remediation** — a failed topic produces a targeted micro-lesson and practice set.
4. **Voice tutor** — full duplex speech for low-literacy and commuting learners; a genuine differentiator in Indian markets.
5. **Agentic course assembly** — from a syllabus PDF to a full draft course (structure, content, assessments) in one supervised run.
6. **Live-class copilot** — real-time transcription, auto-notes, question capture, and a post-class summary with action items.
7. **Question quality auditor** — flags ambiguous stems, implausible distractors, and mis-keyed answers using item statistics plus an LLM review.
8. **Plagiarism and AI-authorship signals** — stylometry over a learner's own submission history, reported as a signal for human judgement, never an automatic penalty.
9. **Multilingual course cloning** — one authored course becomes N locale variants with reviewed captions and assessments.
10. **Placement matching** — skill-graph matching of learners to job posts with explainable reasons.

Each ships only with: a permission key, an audit trail, a human-in-the-loop step where a
decision affects a person, an honest confidence display, and a measurable outcome metric. A
feature that cannot state how we'd know it helps does not ship.

---

## 4. White-label strategy

### 4.1 Levels

| Level | What the tenant gets | Plan |
|---|---|---|
| **L1 Branded** | Logo, colors, favicon, login copy, email header/footer, certificate templates | All plans |
| **L2 Domain** | `learn.theirdomain.com` with automated TLS, branded emails from their domain (DKIM/SPF) | Pro |
| **L3 Full white-label** | No Akechi branding anywhere, custom PWA name/icon, custom help content, their own support routing | Enterprise |
| **L4 Reseller** | A partner manages many tenants under their own brand, with their own pricing, billing and admin console | Partner |

### 4.2 How it works
Branding is data, not a build. `tenant_branding` drives CSS variables injected into the
server-rendered shell — **no per-tenant builds, no forks, one deployment**. Assets live in
tenant-scoped storage and are served from the CDN. Email and certificate templates are per
tenant and versioned. Contrast is validated at save time so a tenant cannot brand their way into
an accessibility failure.

### 4.3 Reseller model (P5)
A partner org owns N tenants, sees aggregate usage and revenue, sets its own price book, and
gets a scoped admin console (the same code, permission-scoped to `ORG`). Platform billing meters
the partner; the partner bills its customers. Support tiers route to the partner first with
escalation to us.

---

## 5. SaaS architecture & monetization

### 5.1 Plans (illustrative)

| | Starter | Pro | Enterprise |
|---|---|---|---|
| Learners | 200 | 2,000 | Unlimited |
| Staff seats | 10 | 50 | Unlimited |
| Storage | 50 GB | 500 GB | Custom |
| AI tokens/mo | 1M | 10M | Custom |
| Live-class minutes | Bring your own | Bring your own | Bring your own or bundled |
| Custom domain | — | ✓ | ✓ |
| SSO / SCIM | — | OIDC | OIDC + SAML + SCIM |
| Assessment engine | Basic | Full | Full + proctoring |
| Report builder | — | ✓ | ✓ + scheduled |
| White-label | — | L2 | L3 |
| API + webhooks | Read-only | Full | Full + higher limits |
| Support | Email | Priority | Dedicated + SLA |

### 5.2 Metering and enforcement
Metered: active learners, storage GB, AI tokens, transcode minutes, live-class minutes, API
calls, SMS/WhatsApp messages. Written to `usage_records` hourly; aggregated nightly.
**Enforcement is create-blocking, never read-blocking** — a tenant over quota can always reach
its data. Warning at 80%, hard limit at 100% with an upgrade CTA, and a 7-day grace on the
learner count so a mid-term enrolment spike doesn't break a class.

### 5.3 Self-serve lifecycle
`Signup → 14-day trial (full Pro, no card) → guided onboarding checklist → conversion prompts
based on real usage → subscribe → dunning on failure (3 retries over 14 days, then read-only,
then 90-day archive) → cancel with a full data export.`
Expansion revenue comes from seats, storage and AI — all metered and visible to the tenant in
their own usage dashboard, because surprise invoices generate churn.

### 5.4 Growth surfaces built into the product
Certificate verification pages carry an "Issued via Akechi" mark (removable at L3) · the public
CMS site is SEO-optimized and fast · learner-shared certificates and course pages · a course
marketplace between tenants (P5, opt-in) · a partner/reseller program · a public API and webhooks
that make the platform the system of record competitors integrate *into*.

---

## 6. Long-term platform direction (beyond week 52)

1. **Extensibility platform** — custom fields + workflow builder + webhooks + a public API make
   most enterprise "we need X" requests configuration rather than roadmap. This is the single
   highest-leverage investment after the core.
2. **Marketplace** — tenant-authored courses, question banks, certificate templates, and
   integrations, with revenue share.
3. **Data residency** — region-pinned tenants (India, EU, US), enabled by the tenant→shard map
   designed in from day one.
4. **Offline-first mobile** — the Indian market has real bandwidth constraints; downloadable
   courses with background sync is a competitive moat, not a nice-to-have.
5. **Standards** — LTI 1.3 (to live inside a university's existing LMS), xAPI/SCORM,
   Open Badges 3.0, verifiable credentials.
6. **Vertical packs** — K-12, higher-ed, coaching/test-prep, and corporate L&D as configuration
   bundles (roles, fields, workflows, report packs) rather than forks of the codebase.

**The strategic guardrail:** every one of these must be reachable without forking the codebase
or breaking the single-backend, single-database, single-frontend model. The moment a customer
requirement forces a fork, we have made a design mistake — and the answer is almost always a
missing extensibility primitive, not a new deployment.
