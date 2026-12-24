/**
 * Navigation registry — the single source of truth for what appears in the sidebar.
 *
 * Every entry declares the permission required to see it. The sidebar component
 * filters entries using the `<Can>` / `useCan` hook, so adding a nav item here is
 * sufficient — no role-name branching anywhere (docs/03-ARCHITECTURE.md §7.1).
 *
 * Rule 12: permission strings live in registries, never inline in components.
 */

export interface NavItem {
  key: string;
  href: string;
  /** i18n key under the `nav` namespace */
  labelKey: string;
  /** Lucide icon name */
  icon: string;
  /** Permission required to see this item. Null = visible to all authenticated users. */
  permission: string | null;
  /** Sub-items (one level deep) */
  children?: NavItem[];
}

export interface NavSection {
  key: string;
  items: NavItem[];
}

export const navigation: NavSection[] = [
  {
    key: 'main',
    items: [
      {
        key: 'dashboard',
        href: '/dashboard',
        labelKey: 'nav.dashboard',
        icon: 'LayoutDashboard',
        permission: null,
      },
      {
        key: 'courses',
        href: '/courses',
        labelKey: 'nav.courses',
        icon: 'BookOpen',
        permission: 'course.catalog.view',
      },
      {
        key: 'learn',
        href: '/learn',
        labelKey: 'nav.learn',
        icon: 'GraduationCap',
        permission: 'learn.course.access',
      },
      // The staff side: papers and how they are built. The old value here was
      // `assessment.paper.view` — a key that is in no catalog, so it matched nothing
      // and this entry was invisible to everyone but a `*` holder. A nav permission must be a real
      // catalogued key or the gate is an accident rather than a decision.
      {
        key: 'assessments',
        href: '/assessments',
        labelKey: 'nav.assessments',
        icon: 'ClipboardCheck',
        permission: 'assess.assessment.view',
      },
      // The learner's own side of assessment (E13.3): the papers set for them, and their sittings.
      // A separate entry rather than a shared one, because the two audiences never overlap — a
      // learner holds no `assess.assessment.*` key and staff hold no `assess.attempt.*` key.
      {
        key: 'my-assessments',
        href: '/learn/assessments',
        labelKey: 'nav.myAssessments',
        icon: 'ClipboardCheck',
        permission: 'assess.attempt.own',
      },
      {
        key: 'my-assignments',
        href: '/learn/assignments',
        labelKey: 'nav.myAssignments',
        icon: 'FileEdit',
        permission: 'assign.submission.create',
      },
      {
        key: 'my-grades',
        href: '/gradebook',
        labelKey: 'nav.myGrades',
        icon: 'Table',
        permission: 'grade.grade.own',
      },
      {
        key: 'my-certificates',
        href: '/certificates',
        labelKey: 'nav.myCertificates',
        icon: 'Award',
        permission: 'cert.certificate.own',
      },
      {
        key: 'my-invoices',
        href: '/finance',
        labelKey: 'nav.myInvoices',
        icon: 'Table',
        permission: 'finance.invoice.own',
      },
      // The learner's door into the same /live page. `live.session.view` is the institute's
      // whole schedule and belongs to staff; `live.session.join` is what a learner holds.
      {
        key: 'my-live',
        href: '/live',
        labelKey: 'nav.myLive',
        icon: 'Video',
        permission: 'live.session.join',
      },
      // E26, both the learner's own. The path is a reading of their own record; practice is
      // private rehearsal. Neither has a staff-facing twin, deliberately.
      {
        key: 'my-path',
        href: '/learn/path',
        labelKey: 'nav.myPath',
        icon: 'Target',
        permission: 'learn.path.own',
      },
      {
        key: 'practice',
        href: '/learn/practice',
        labelKey: 'nav.practice',
        icon: 'MessageSquare',
        permission: 'ai.interview.practice',
      },
      // The parent's only destination. `learn.progress.view` is also held by teachers and academic
      // heads, who reach the same page and correctly get the empty state — they hold no guardian
      // links. Hence the neutral label: "My children" in a teacher's sidebar would be a mislabel,
      // and minting a parent-only key to avoid it would be a key granted for navigation rather
      // than for authority.
      {
        key: 'family',
        href: '/family',
        labelKey: 'nav.family',
        icon: 'Users',
        permission: 'learn.progress.view',
      },
      {
        key: 'assignments',
        href: '/assignments',
        labelKey: 'nav.assignments',
        icon: 'FileEdit',
        permission: 'assign.assignment.view',
      },
      { key: 'live', href: '/live', labelKey: 'nav.live', icon: 'Video', permission: 'live.session.view' },
      // The course register (FR-ATT-1/2/3). Gated on `live.attendance.view` rather than
      // `session.view`: a learner sees their own attendance on their class list, and this page
      // is the whole cohort's.
      {
        key: 'attendance',
        href: '/attendance',
        labelKey: 'nav.attendance',
        icon: 'ClipboardCheck',
        permission: 'live.attendance.view',
      },
      { key: 'settings', href: '/settings', labelKey: 'nav.settings', icon: 'Settings', permission: null },
    ],
  },
  {
    key: 'manage',
    items: [
      {
        key: 'manage-courses',
        href: '/admin/courses',
        labelKey: 'nav.manageCourses',
        icon: 'BookOpen',
        permission: 'course.course.view',
      },
      {
        key: 'question-banks',
        href: '/admin/question-banks',
        labelKey: 'nav.questionBanks',
        icon: 'ClipboardCheck',
        permission: 'assess.question.view',
      },
      {
        key: 'manage-categories',
        href: '/admin/categories',
        labelKey: 'nav.categories',
        icon: 'Table',
        permission: 'course.category.view',
      },
      {
        key: 'batches',
        href: '/batches',
        labelKey: 'nav.batches',
        icon: 'Users',
        permission: 'learn.batch.view',
      },
      {
        key: 'qa-inbox',
        href: '/qa',
        labelKey: 'nav.qaInbox',
        icon: 'MessageSquare',
        permission: 'learn.qa.moderate',
      },
      {
        key: 'gradebook',
        href: '/gradebook',
        labelKey: 'nav.gradebook',
        icon: 'Table',
        permission: 'grade.grade.view',
      },
      {
        key: 'students',
        href: '/students',
        labelKey: 'nav.students',
        icon: 'UserCheck',
        permission: 'identity.user.view',
      },
      {
        key: 'teachers',
        href: '/teachers',
        labelKey: 'nav.teachers',
        icon: 'Presentation',
        permission: 'identity.user.view',
      },
      {
        key: 'certificates',
        href: '/certificates',
        labelKey: 'nav.certificates',
        icon: 'Award',
        permission: 'cert.certificate.view',
      },
      // Who may be falling behind (E26). Under "manage" rather than "business" because it is a
      // teaching screen: the audience is whoever runs the class, not whoever runs the institute.
      { key: 'risk', href: '/risk', labelKey: 'nav.risk', icon: 'Target', permission: 'analytics.risk.view' },
      // Courses other institutes have shared (E28). Under "manage" because taking one is a
      // decision about what will be taught, not a browsing activity.
      {
        key: 'marketplace',
        href: '/marketplace',
        labelKey: 'nav.marketplace',
        icon: 'BookOpen',
        permission: 'marketplace.listing.view',
      },
    ],
  },
  {
    key: 'business',
    items: [
      { key: 'crm', href: '/crm', labelKey: 'nav.crm', icon: 'Target', permission: 'crm.lead.view' },
      // Applications and the pipeline editor are their own destinations rather than tabs on the
      // board: they are gated on different keys, and a nav entry a role cannot open is the exact
      // defect the 2026-07-27 sweep went looking for.
      {
        key: 'crm-applications',
        href: '/crm/applications',
        labelKey: 'nav.applications',
        icon: 'FileEdit',
        permission: 'crm.application.view',
      },
      {
        key: 'finance',
        href: '/finance',
        labelKey: 'nav.finance',
        icon: 'IndianRupee',
        permission: 'finance.invoice.view',
      },
      // Pricing is what money is charged *by*; reports are what it did. Both under finance, but
      // pricing is gated on `invoice.create` (the person who raises bills) rather than on `view`.
      {
        key: 'finance-pricing',
        href: '/finance/pricing',
        labelKey: 'nav.pricing',
        icon: 'IndianRupee',
        permission: 'finance.invoice.create',
      },
      {
        key: 'finance-reports',
        href: '/finance/reports',
        labelKey: 'nav.financeReports',
        icon: 'Table',
        permission: 'finance.invoice.view',
      },
      {
        key: 'interviews',
        href: '/interviews',
        labelKey: 'nav.interviews',
        icon: 'MessageSquare',
        permission: 'interview.interview.view',
      },
      {
        key: 'placements',
        href: '/placements',
        labelKey: 'nav.placements',
        icon: 'Briefcase',
        permission: 'placement.job.view',
      },
      {
        key: 'reports',
        href: '/reports',
        labelKey: 'nav.reports',
        icon: 'BarChart3',
        permission: 'analytics.dashboard.view',
      },
      // Exports are their own destination rather than a button on each list: a file outlives the
      // screen that asked for it, so it needs somewhere to be collected from.
      {
        key: 'exports',
        href: '/exports',
        labelKey: 'nav.exports',
        icon: 'Table',
        permission: 'data.export.view',
      },
    ],
  },
  {
    key: 'people',
    items: [
      // HR (E25). Three destinations rather than one with tabs, because they are gated on three
      // different keys: a teacher holds only the middle one, and a nav entry a role cannot open
      // is the defect the 2026-07-27 sweep went looking for.
      {
        key: 'hr-staff',
        href: '/hr/staff',
        labelKey: 'nav.staff',
        icon: 'Users',
        permission: 'hr.staff.view',
      },
      // `hr.leave.own` rather than an approval key: this is everybody's own leave screen, and the
      // approval queue on it is empty for anybody who cannot decide.
      {
        key: 'hr-leave',
        href: '/hr/leave',
        labelKey: 'nav.leave',
        icon: 'ClipboardCheck',
        permission: 'hr.leave.own',
      },
      {
        key: 'hr-register',
        href: '/hr/register',
        labelKey: 'nav.staffRegister',
        icon: 'UserCheck',
        permission: 'hr.attendance.view',
      },
    ],
  },
  {
    key: 'admin',
    items: [
      {
        key: 'admin',
        href: '/admin',
        labelKey: 'nav.admin',
        icon: 'Settings',
        permission: 'tenant.tenant.view',
        children: [
          {
            key: 'admin-users',
            href: '/admin/users',
            labelKey: 'admin.users',
            icon: 'Users',
            permission: 'identity.user.view',
          },
          {
            key: 'admin-invitations',
            href: '/admin/invitations',
            labelKey: 'admin.invitations',
            icon: 'UserCheck',
            permission: 'identity.invitation.view',
          },
          {
            key: 'admin-roles',
            href: '/admin/roles',
            labelKey: 'admin.roles',
            icon: 'Shield',
            permission: 'authz.role.view',
          },
          {
            key: 'admin-branding',
            href: '/admin/branding',
            labelKey: 'admin.branding',
            icon: 'Palette',
            permission: 'tenant.branding.view',
          },
          // Listed under `grade.grade.manage` rather than `view`: everyone who can open a gradebook
          // can *see* a scale, but only the people who can change one need it in the sidebar.
          {
            key: 'admin-grade-scales',
            href: '/admin/grade-scales',
            labelKey: 'admin.gradeScales',
            icon: 'Table',
            permission: 'grade.grade.manage',
          },
          // The public website (E21). Gated on `cms.site.view` rather than a page key: an
          // institute that has not started authoring still needs the door to the settings panel,
          // and that panel is what turns the site on.
          {
            key: 'admin-site',
            href: '/admin/site',
            labelKey: 'admin.site',
            icon: 'Globe',
            permission: 'cms.site.view',
          },
          {
            key: 'admin-audit',
            href: '/admin/audit',
            labelKey: 'admin.audit',
            icon: 'ScrollText',
            permission: 'audit.log.view',
          },
          {
            key: 'admin-compliance',
            href: '/admin/compliance',
            labelKey: 'admin.compliance',
            icon: 'ShieldCheck',
            permission: 'audit.compliance.view',
          },
          // The evidence pack (E28): the same key as the rest of compliance, because it is a
          // reading of the controls that screen configures.
          {
            key: 'admin-evidence',
            href: '/admin/evidence',
            labelKey: 'admin.evidence',
            icon: 'ScrollText',
            permission: 'audit.compliance.view',
          },
          {
            key: 'admin-deliveries',
            href: '/admin/deliveries',
            labelKey: 'admin.deliveries',
            icon: 'Bell',
            permission: 'notification.delivery.view',
          },
          // Extra fields and approval chains (E27). Gated on the field key rather than the
          // workflow one because the chain panel is itself behind `<Can>` — an institute that
          // grants one without the other still gets a screen with something on it.
          {
            key: 'admin-fields',
            href: '/admin/fields',
            labelKey: 'admin.fields',
            icon: 'Table',
            permission: 'platform.fields.view',
          },
          {
            key: 'admin-platform',
            href: '/admin/platform',
            labelKey: 'admin.platform',
            icon: 'Settings',
            permission: 'platform.flag.view',
          },
          {
            key: 'admin-webhooks',
            href: '/admin/webhooks',
            labelKey: 'admin.webhooks',
            icon: 'Webhook',
            permission: 'platform.webhook.view',
          },
        ],
      },
    ],
  },
];
