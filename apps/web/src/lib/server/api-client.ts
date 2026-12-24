import type {
  AccessReview,
  AiStatus,
  AuditChainVerification,
  AuditLogEntry,
  AuditLogPage,
  Batch,
  Branch,
  Branding,
  Delegation,
  Invitation,
  ListAuditLogsQuery,
  RestorePreview,
  Member,
  MemberList,
  LearnerDirectory,
  TeacherDirectory,
  MemberSession,
  PermissionCatalog,
  PermissionOverride,
  RoleAssignment,
  RoleSummary,
  DsrRequest,
  LegalHold,
  Plan,
  RetentionPolicy,
  Tenant,
  TenantDomain,
  TenantSettings,
  TenantUsage,
  UserSession,
  InviteCode,
  CatalogCourseDetail,
  CatalogList,
  ListQuestionsQuery,
  QuestionBank,
  AssessmentDetail,
  AssessmentList,
  ListAssessmentsQuery,
  Attempt,
  AttemptResultDetail,
  AttemptRegister,
  AttemptReview,
  ItemAnalysisReport,
  EvaluationQueue,
  LearnerAssessmentList,
  Assignment,
  AssignmentList,
  ListAssignmentsQuery,
  SubmissionList,
  LearnerAssignmentList,
  LiveSessionList,
  AttendanceRegister,
  RegularizationList,
  LearnerLiveSessionList,
  Gradebook,
  GradeScaleList,
  MyGradesList,
  ChildList,
  ChildDetail,
  GuardianLinkList,
  CertificateList,
  CertificateTemplate,
  CertificateVerification,
  FeePlan,
  Invoice,
  InvoiceList,
  TaxRateList,
  CouponList,
  ScholarshipList,
  CollectionsReport,
  PipelineList,
  PipelineSummary,
  LeadList,
  LeadDetail,
  ListLeadsQuery,
  TaskList,
  ListTasksQuery,
  AssignmentRuleList,
  ApplicationList,
  ListApplicationsQuery,
  AnalyticsDashboard,
  ReportList,
  ReportDefinitionDto,
  ReportEntityOptions,
  SiteSettings,
  SitePageList,
  SitePostList,
  AttachmentList,
  PublicSite,
  PublicSitePage,
  PublicSitePost,
  PublicSitePosts,
  Sitemap,
  JobPostList,
  JobApplicationList,
  PlacementDriveList,
  PlacementFunnel,
  InterviewList,
  FeatureFlagList,
  ApiKeyList,
  WebhookEndpointList,
  WebhookDeliveryList,
  JobConsole,
  PlatformStatus,
  SavedViewList,
  ExportJobList,
  StaffList,
  StaffProfile,
  LeaveOverview,
  LeaveTypeList,
  StaffRegister,
  HolidayList,
  HrSettings,
  LearnerRiskList,
  LearningPath,
  CustomFieldList,
  ApprovalRuleList,
  AttemptIntegrity,
  MarketplaceListingList,
  MarketplaceImportList,
  Soc2Evidence,
  MockInterview,
  MockInterviewList,
  ListInvoicesQuery,
  QuestionList,
  Category,
  Course,
  CourseList,
  ListCatalogQuery,
  CourseOutlineResult,
  CourseProgressAnalytics,
  CourseTree,
  CourseVersionDetail,
  CourseVersionDiff,
  CourseVersionSummary,
  CreateCategoryDto,
  CreateCourseDto,
  Enrollment,
  GenerateCourseOutlineDto,
  GenerateLessonContentDto,
  GenerateQuestionsDto,
  QuestionSetResult,
  LearnerCourse,
  LessonContentResult,
  InvitationPreview,
  ListCoursesQuery,
  LoginResult,
  OAuthProviderKey,
  RegisterableRole,
  ListNotificationDeliveriesQuery,
  ListNotificationsQuery,
  NotificationDelivery,
  NotificationDeliveryList,
  Me,
  MyEnrollment,
  NotificationList,
  NotificationPreferences,
  SearchResponse,
  SuggestResponse,
  SavedSearch,
  UnreadCount,
  UpdateNotificationDigestDto,
  UpdateNotificationPreferenceDto,
  StaffQuestion,
  UpdateCategoryDto,
  UpdateCourseDto,
} from '@akechi/contracts';

/**
 * Server-only client for talking to the NestJS API from the BFF.
 *
 * This is the ONLY place the browser's request is translated into a bearer-token
 * API call. Tokens live in the httpOnly session cookie and are attached here; they
 * never travel to client JavaScript (ADR 0003 / CLAUDE.md rule 4).
 */

// Shared with the proxy routes rather than declared again — a second copy of the base URL is how
// a deployment ends up with half the app pointing at the wrong API.
import { API_TIMEOUT_MS, API_URL } from './api-fetch';

/** Login can end authenticated (with tokens) or needing MFA / tenant selection. */
export type LoginResponse = LoginResult & {
  accessToken?: string;
  refreshToken?: string;
};

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /**
     * The API's per-field detail, when it sent any (`ProblemFilter` → `errors: [{field, message}]`).
     *
     * Carried because the routes that construct their own response out of an `ApiError` — the auth
     * flows, which cannot proxy the body since they turn tokens into a cookie — were the one place
     * a pipe was not a pipe: the field detail died here and the form got a sentence. Empty for the
     * transport failures constructed below, which belong to no field.
     */
    readonly fields: Array<{ field: string; message: string }> = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Note the shape difference from `apiFetch`, which the proxy routes use.
 *
 * A proxy forwards whatever the API said, so there a timeout becomes a 504 *Response* and travels
 * the normal path. Here the caller expects a parsed `T`, so there is nothing to hand back and the
 * failure has to be thrown — as an `ApiError`, because every caller narrows on that, and a raw
 * `TypeError` from `fetch` would sail past all of them into a crashed render.
 *
 * The timeout itself and its reasoning live in `api-fetch.ts`, so both paths cannot drift apart.
 */
async function call<T>(path: string, init: RequestInit & { bearer?: string } = {}): Promise<T> {
  const { bearer, headers, signal, ...rest } = init;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...rest,
      // A caller's own signal still wins; this only adds a ceiling where there was none.
      signal: signal ?? AbortSignal.timeout(API_TIMEOUT_MS),
      // The BFF is the trust boundary; never cache authenticated responses.
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        ...headers,
      },
    });
  } catch (err) {
    /*
      Reaching the API at all failed — it timed out, refused the connection, or DNS did not
      resolve. Mapped to an ApiError so it travels the same path as every other failure: callers
      already narrow on `instanceof ApiError`, and a raw TypeError from fetch would sail past all
      of them and surface as a render crash rather than as "the service is unavailable".

      504 for a timeout and 503 otherwise — the two statuses a gateway uses to say "not me".
    */
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new ApiError(
      timedOut ? 504 : 503,
      timedOut
        ? `The service did not respond within ${API_TIMEOUT_MS / 1000} seconds.`
        : 'The service is unavailable.',
    );
  }

  const text = await res.text();

  /*
    Not every response is JSON, however much the API intends to be. A 502 from a reverse proxy, a
    504 from a load balancer or an HTML error page from a container platform all arrive here as
    markup, and a bare `JSON.parse` threw `SyntaxError: Unexpected token '<'` — which is not an
    `ApiError`, so it escaped every caller's narrowing and reached the user as a crashed render
    instead of the status the infrastructure was trying to report.
  */
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      if (!res.ok)
        throw new ApiError(res.status, res.statusText || 'The service returned an unreadable response.');
      throw new ApiError(502, 'The service returned an unreadable response.');
    }
  }

  if (!res.ok) {
    // problem+json puts the human sentence in `title` and any elaboration in `detail`
    // (see apps/api/src/common/filters). `title` used to be missing from this chain, so
    // every API message — "This reset link is invalid or has expired" and the rest —
    // reached the user as the bare HTTP status text instead.
    const field = (key: 'detail' | 'title' | 'message'): string | undefined => {
      if (!body || typeof body !== 'object') return undefined;
      const value = (body as Record<string, unknown>)[key];
      return typeof value === 'string' ? value : undefined;
    };

    throw new ApiError(
      res.status,
      field('detail') ?? field('title') ?? field('message') ?? res.statusText,
      problemFields(body),
    );
  }

  // The API wraps success payloads in a `{ data, meta }` envelope.
  if (body && typeof body === 'object' && 'data' in body) {
    return (body as { data: T }).data;
  }
  return body as T;
}

/** The `errors[]` array off a problem+json body, with anything malformed dropped rather than trusted. */
function problemFields(body: unknown): Array<{ field: string; message: string }> {
  if (!body || typeof body !== 'object') return [];
  const errors = (body as { errors?: unknown }).errors;
  if (!Array.isArray(errors)) return [];
  return errors.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const { field, message } = entry as { field?: unknown; message?: unknown };
    return typeof field === 'string' && typeof message === 'string' ? [{ field, message }] : [];
  });
}

export const apiClient = {
  login(email: string, password: string): Promise<LoginResponse> {
    return call<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  selectTenant(email: string, password: string, tenantId: string): Promise<LoginResponse> {
    return call<LoginResponse>('/auth/select-tenant', {
      method: 'POST',
      body: JSON.stringify({ email, password, tenantId }),
    });
  },

  switchTenant(accessToken: string, tenantId: string): Promise<TokenPair> {
    return call<TokenPair>('/auth/switch-tenant', {
      method: 'POST',
      bearer: accessToken,
      body: JSON.stringify({ tenantId }),
    });
  },

  refresh(refreshToken: string): Promise<TokenPair> {
    return call<TokenPair>('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
  },

  me(accessToken: string): Promise<Me> {
    return call<Me>('/auth/me', { method: 'GET', bearer: accessToken });
  },

  logout(accessToken: string): Promise<{ signedOut: boolean }> {
    return call<{ signedOut: boolean }>('/auth/logout', {
      method: 'POST',
      bearer: accessToken,
    });
  },

  /** Second factor for a login that came back `mfa_required`. Returns the same union as login. */
  verifyMfa(challengeId: string, code: string): Promise<LoginResponse> {
    return call<LoginResponse>('/auth/mfa/verify', {
      method: 'POST',
      body: JSON.stringify({ challengeId, code }),
    });
  },

  // ---- Password reset ----

  /**
   * Always resolves for any syntactically valid address — the API refuses to confirm
   * whether an account exists, and the BFF must not add that signal back by surfacing a
   * different outcome for unknown emails.
   */
  forgotPassword(email: string): Promise<{ sent: boolean }> {
    return call<{ sent: boolean }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  resetPassword(token: string, password: string): Promise<{ reset: boolean }> {
    return call<{ reset: boolean }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    });
  },

  // ---- Invitations ----

  /** Describe an invitation link (public). Throws 401 for an invalid, expired or used token. */
  previewInvitation(token: string): Promise<InvitationPreview> {
    return call<InvitationPreview>('/auth/invitations/lookup', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  },

  /**
   * `name`/`password` are omitted when the invited address already has an account — see
   * `acceptInvitationSchema`. `createdAccount` says which path the server took, and so
   * whether the password just set can be used to sign in.
   */
  acceptInvitation(
    token: string,
    name?: string,
    password?: string,
  ): Promise<{ accepted: boolean; userId: string; tenantId: string; createdAccount: boolean }> {
    return call<{ accepted: boolean; userId: string; tenantId: string; createdAccount: boolean }>(
      '/auth/invitations/accept',
      { method: 'POST', body: JSON.stringify({ token, name, password }) },
    );
  },

  // ---- Self-service sign-up (FR-IDN-1) ----

  /**
   * The roles this tenant's sign-up page may offer, resolved from the host like login.
   *
   * `host` is the *browser's* host (`req.headers.get('host')` on the incoming Next.js
   * request) — this call itself always goes to the one fixed internal `API_URL`, so
   * without it the API would see its own address instead of the tenant the visitor is
   * actually on. Forwarded as `X-Forwarded-Host`, which `TenantMiddleware` trusts for
   * exactly this reason (see its own comment for why that is safe).
   */
  registerableRoles(host?: string): Promise<{ roles: RegisterableRole[] }> {
    return call<{ roles: RegisterableRole[] }>('/auth/registerable-roles', {
      method: 'GET',
      headers: host ? { 'x-forwarded-host': host } : {},
    });
  },

  register(
    email: string,
    password: string,
    name: string,
    phone: string,
    roleKey: string,
    host?: string,
  ): Promise<{ registered: boolean; userId: string; tenantId: string }> {
    return call<{ registered: boolean; userId: string; tenantId: string }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, name, phone, roleKey }),
      headers: host ? { 'x-forwarded-host': host } : {},
    });
  },

  // ---- OAuth ----

  /** Which providers are configured; an empty list means the sign-in page shows no buttons. */
  oauthProviders(): Promise<{ providers: OAuthProviderKey[] }> {
    return call<{ providers: OAuthProviderKey[] }>('/auth/oauth/providers', { method: 'GET' });
  },

  /**
   * Trade the one-time code from the OAuth redirect for the session tokens. This is the
   * server-to-server half of the handoff — the reason the tokens are never in a URL.
   */
  exchangeOAuthCode(code: string): Promise<TokenPair & { tenantId: string; returnUrl: string | null }> {
    return call<TokenPair & { tenantId: string; returnUrl: string | null }>('/auth/oauth/exchange', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  },

  /** The signed-in user's own sessions (devices). `isCurrent` marks the one making the call. */
  listSessions(accessToken: string): Promise<UserSession[]> {
    return call<UserSession[]>('/auth/sessions', { method: 'GET', bearer: accessToken });
  },

  // ---- Authorization admin (E3) ----

  /** The whole catalog, grouped by module — the shape the role editor's matrix renders. */
  listPermissions(accessToken: string): Promise<PermissionCatalog> {
    return call<PermissionCatalog>('/authz/permissions', { method: 'GET', bearer: accessToken });
  },

  listRoles(accessToken: string): Promise<RoleSummary[]> {
    return call<RoleSummary[]>('/authz/roles', { method: 'GET', bearer: accessToken });
  },

  getRole(accessToken: string, roleId: string): Promise<RoleSummary> {
    return call<RoleSummary>(`/authz/roles/${roleId}`, { method: 'GET', bearer: accessToken });
  },

  listAssignments(
    accessToken: string,
    filters: { userId?: string; roleId?: string } = {},
  ): Promise<RoleAssignment[]> {
    const params = new URLSearchParams();
    if (filters.userId) params.set('userId', filters.userId);
    if (filters.roleId) params.set('roleId', filters.roleId);
    const qs = params.toString();
    return call<RoleAssignment[]>(`/authz/assignments${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  listOverrides(accessToken: string, userId?: string): Promise<PermissionOverride[]> {
    return call<PermissionOverride[]>(`/authz/overrides${userId ? `?userId=${userId}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  listDelegations(accessToken: string, userId?: string): Promise<Delegation[]> {
    return call<Delegation[]>(`/authz/delegations${userId ? `?userId=${userId}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /** Effective permissions for one person: roles, grants, denies, and where each came from. */
  reviewAccess(accessToken: string, userId: string): Promise<AccessReview> {
    return call<AccessReview>(`/authz/review/${userId}`, { method: 'GET', bearer: accessToken });
  },

  // ---- People directory ----

  listMembers(accessToken: string, query: { q?: string; limit?: number } = {}): Promise<MemberList> {
    const params = new URLSearchParams();
    if (query.q) params.set('q', query.q);
    if (query.limit) params.set('limit', String(query.limit));
    const qs = params.toString();
    return call<MemberList>(`/users${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  getMember(accessToken: string, userId: string): Promise<Member> {
    return call<Member>(`/users/${userId}`, { method: 'GET', bearer: accessToken });
  },

  /** The learner directory (`/students`) — people with the student role, and what they are on. */
  listLearners(accessToken: string, query: { q?: string } = {}): Promise<LearnerDirectory> {
    const qs = query.q ? `?q=${encodeURIComponent(query.q)}` : '';
    return call<LearnerDirectory>(`/users/students${qs}`, { method: 'GET', bearer: accessToken });
  },

  /** The teacher directory (`/teachers`) — people who teach, and what they have authored. */
  listTeachers(accessToken: string, query: { q?: string } = {}): Promise<TeacherDirectory> {
    const qs = query.q ? `?q=${encodeURIComponent(query.q)}` : '';
    return call<TeacherDirectory>(`/users/teachers${qs}`, { method: 'GET', bearer: accessToken });
  },

  /** Someone else's live sessions in this institute (`identity.session.view`). */
  listMemberSessions(accessToken: string, userId: string): Promise<MemberSession[]> {
    return call<MemberSession[]>(`/users/${userId}/sessions`, { method: 'GET', bearer: accessToken });
  },

  /**
   * A short-lived token that acts as another member. No refresh token comes back — an
   * impersonation session expires rather than rolling forward.
   */
  impersonate(
    accessToken: string,
    userId: string,
  ): Promise<{
    accessToken: string;
    expiresAt: string;
    actingAs: { id: string; name: string; email: string };
  }> {
    return call<{
      accessToken: string;
      expiresAt: string;
      actingAs: { id: string; name: string; email: string };
    }>(`/users/${userId}/impersonate`, { method: 'POST', bearer: accessToken });
  },

  // ---- Audit (E4) ----

  listAuditLogs(accessToken: string, query: ListAuditLogsQuery = {}): Promise<AuditLogPage> {
    const params = new URLSearchParams();
    for (const key of ['actorId', 'entityType', 'entityId', 'cursor'] as const) {
      const value = query[key];
      if (value) params.set(key, value);
    }
    if (query.limit) params.set('limit', String(query.limit));
    const qs = params.toString();
    return call<AuditLogPage>(`/audit-logs${qs ? `?${qs}` : ''}`, { method: 'GET', bearer: accessToken });
  },

  /** Recompute the hash chain. `valid: false` names the first row that does not verify. */
  verifyAuditChain(accessToken: string): Promise<AuditChainVerification> {
    return call<AuditChainVerification>('/audit-logs/verify', { method: 'GET', bearer: accessToken });
  },

  /** What restoring an entry would change — read-only, so the operator sees the diff first. */
  previewAuditRestore(accessToken: string, id: string): Promise<RestorePreview> {
    return call<RestorePreview>(`/audit-logs/${id}/restore`, { method: 'GET', bearer: accessToken });
  },

  restoreFromAudit(accessToken: string, id: string): Promise<RestorePreview> {
    return call<RestorePreview>(`/audit-logs/${id}/restore`, { method: 'POST', bearer: accessToken });
  },

  auditEntityHistory(accessToken: string, entityType: string, entityId: string): Promise<AuditLogEntry[]> {
    return call<AuditLogEntry[]>(`/audit-logs/${entityType}/${entityId}/history`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  // ---- Tenant settings (E1) ----

  getTenant(accessToken: string): Promise<Tenant> {
    return call<Tenant>('/tenants/current', { method: 'GET', bearer: accessToken });
  },

  /**
   * Regional settings and plan usage are separate reads because they are separately
   * permissioned (`tenant.settings.view`, `tenant.usage.view`). The settings page calls each
   * and renders only the panels that answered, which is why a 403 here must stay a 403 rather
   * than being folded into the tenant read.
   */
  getTenantSettings(accessToken: string): Promise<TenantSettings> {
    return call<TenantSettings>('/tenants/current/settings', { method: 'GET', bearer: accessToken });
  },

  getTenantUsage(accessToken: string): Promise<TenantUsage> {
    return call<TenantUsage>('/tenants/current/usage', { method: 'GET', bearer: accessToken });
  },

  listPlans(accessToken: string): Promise<Plan[]> {
    return call<Plan[]>('/plans', { method: 'GET', bearer: accessToken });
  },

  // ---- Compliance (E4) ----

  listRetentionPolicies(accessToken: string): Promise<RetentionPolicy[]> {
    return call<RetentionPolicy[]>('/compliance/retention', { method: 'GET', bearer: accessToken });
  },

  listLegalHolds(accessToken: string, includeReleased = false): Promise<LegalHold[]> {
    const query = includeReleased ? '?includeReleased=true' : '';
    return call<LegalHold[]>(`/compliance/holds${query}`, { method: 'GET', bearer: accessToken });
  },

  listDsrRequests(accessToken: string): Promise<DsrRequest[]> {
    return call<DsrRequest[]>('/compliance/dsr', { method: 'GET', bearer: accessToken });
  },

  getBranding(accessToken: string): Promise<Branding> {
    return call<Branding>('/tenants/current/branding', { method: 'GET', bearer: accessToken });
  },

  listDomains(accessToken: string): Promise<TenantDomain[]> {
    return call<TenantDomain[]>('/tenants/current/domains', { method: 'GET', bearer: accessToken });
  },

  listBranches(accessToken: string): Promise<Branch[]> {
    return call<Branch[]>('/tenants/current/branches', { method: 'GET', bearer: accessToken });
  },

  // ---- Invitations (C2) ----

  listInvitations(accessToken: string): Promise<Invitation[]> {
    return call<Invitation[]>('/invitations', { method: 'GET', bearer: accessToken });
  },

  /** Returns the raw token as well as the id, so the admin screen can offer a copyable link. */
  createInvitation(
    accessToken: string,
    email: string,
    roleKey: string,
  ): Promise<{ invitationId: string; token: string }> {
    return call<{ invitationId: string; token: string }>('/invitations', {
      method: 'POST',
      bearer: accessToken,
      body: JSON.stringify({ email, roleKey }),
    });
  },

  revokeInvitation(accessToken: string, id: string): Promise<{ revoked: boolean }> {
    return call<{ revoked: boolean }>(`/invitations/${id}`, { method: 'DELETE', bearer: accessToken });
  },

  /** Sign out of every device, including this one. */
  logoutAll(accessToken: string): Promise<{ signedOut: boolean }> {
    return call<{ signedOut: boolean }>('/auth/logout-all', { method: 'POST', bearer: accessToken });
  },

  // ---- Courses (E6) ----

  listCourses(accessToken: string, query: Partial<ListCoursesQuery> = {}): Promise<CourseList> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
    }
    const qs = params.toString();
    return call<CourseList>(`/courses${qs ? `?${qs}` : ''}`, { method: 'GET', bearer: accessToken });
  },

  /**
   * The learner catalog (E8.8) — published courses only, and the API decides that, not this
   * client. Filtering happens server-side from the URL's own params, so a shared link reproduces
   * exactly what the sharer saw (minus their enrolment flags, which are resolved per reader).
   */
  catalog(accessToken: string, query: Partial<ListCatalogQuery> = {}): Promise<CatalogList> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
    }
    const qs = params.toString();
    return call<CatalogList>(`/catalog${qs ? `?${qs}` : ''}`, { method: 'GET', bearer: accessToken });
  },

  catalogCourse(accessToken: string, courseId: string): Promise<CatalogCourseDetail> {
    return call<CatalogCourseDetail>(`/catalog/${courseId}`, { method: 'GET', bearer: accessToken });
  },

  /** Question banks (E13.1). Every one of these responses carries the answer key — staff only. */
  listQuestionBanks(accessToken: string): Promise<QuestionBank[]> {
    return call<QuestionBank[]>('/question-banks', { method: 'GET', bearer: accessToken });
  },

  getQuestionBank(accessToken: string, id: string): Promise<QuestionBank> {
    return call<QuestionBank>(`/question-banks/${id}`, { method: 'GET', bearer: accessToken });
  },

  listQuestions(
    accessToken: string,
    bankId: string,
    query: Partial<ListQuestionsQuery> = {},
  ): Promise<QuestionList> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
    }
    const qs = params.toString();
    return call<QuestionList>(`/question-banks/${bankId}/questions${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /** Assessments (E13.2) — papers over the bank. Staff-facing; the learner view arrives in E13.3. */
  listAssessments(accessToken: string, query: Partial<ListAssessmentsQuery> = {}): Promise<AssessmentList> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
    }
    const qs = params.toString();
    return call<AssessmentList>(`/assessments${qs ? `?${qs}` : ''}`, { method: 'GET', bearer: accessToken });
  },

  getAssessment(accessToken: string, id: string): Promise<AssessmentDetail> {
    return call<AssessmentDetail>(`/assessments/${id}`, { method: 'GET', bearer: accessToken });
  },

  /** The learner side of assessment (E13.3): the papers set for me, and one sitting. */
  listLearnerAssessments(accessToken: string): Promise<LearnerAssessmentList> {
    return call<LearnerAssessmentList>(`/learn/assessments`, { method: 'GET', bearer: accessToken });
  },

  getAttempt(accessToken: string, id: string): Promise<Attempt> {
    return call<Attempt>(`/attempts/${id}`, { method: 'GET', bearer: accessToken });
  },

  /** Evaluation (E13.4): the marker's queue, one attempt to mark, and a learner's own result. */
  evaluationQueue(accessToken: string, assessmentId: string): Promise<EvaluationQueue> {
    return call<EvaluationQueue>(`/assessments/${assessmentId}/evaluation-queue`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  attemptForMarking(accessToken: string, attemptId: string): Promise<AttemptResultDetail> {
    return call<AttemptResultDetail>(`/attempts/${attemptId}/evaluation`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /**
   * The register (`assess.attempt.view`): every sitting of a paper, named. Distinct from the
   * marking queue, which is anonymised and shows only what is still unmarked.
   */
  attemptRegister(accessToken: string, assessmentId: string): Promise<AttemptRegister> {
    return call<AttemptRegister>(`/assessments/${assessmentId}/attempts`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  attemptReview(accessToken: string, attemptId: string): Promise<AttemptReview> {
    return call<AttemptReview>(`/attempts/${attemptId}/review`, { method: 'GET', bearer: accessToken });
  },

  /** How each question on a paper behaved (FR-ASM-11). Same authority as reading the results. */
  itemAnalysis(accessToken: string, assessmentId: string): Promise<ItemAnalysisReport> {
    return call<ItemAnalysisReport>(`/assessments/${assessmentId}/item-analysis`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  ownAttemptResult(accessToken: string, attemptId: string): Promise<AttemptResultDetail> {
    return call<AttemptResultDetail>(`/learn/attempts/${attemptId}/result`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /**
   * Assignments (E14): the staff list and detail, the grading queue, and a learner’s own list.
   * `listCourseAssignments` rather than `listAssignments`, which has meant *role* assignments here
   * since E3 — two different things called the same word, and the older one has the callers.
   */
  listCourseAssignments(
    accessToken: string,
    query: Partial<ListAssignmentsQuery> = {},
  ): Promise<AssignmentList> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
    }
    const qs = params.toString();
    return call<AssignmentList>('/assignments' + (qs ? '?' + qs : ''), {
      method: 'GET',
      bearer: accessToken,
    });
  },

  getAssignment(accessToken: string, id: string): Promise<Assignment> {
    return call<Assignment>('/assignments/' + id, { method: 'GET', bearer: accessToken });
  },

  assignmentSubmissions(accessToken: string, id: string): Promise<SubmissionList> {
    return call<SubmissionList>('/assignments/' + id + '/submissions', {
      method: 'GET',
      bearer: accessToken,
    });
  },

  listLearnerAssignments(accessToken: string): Promise<LearnerAssignmentList> {
    return call<LearnerAssignmentList>('/learn/assignments', { method: 'GET', bearer: accessToken });
  },

  /** Live classes (E15). The staff schedule 403s for a learner, which is how the page tells them apart. */
  listLiveSessions(accessToken: string, params: { page?: number } = {}): Promise<LiveSessionList> {
    // The endpoint has always paged at 20; this call site just never asked for a second page, so a
    // school with a full timetable could not see past the first twenty classes it had scheduled.
    return call<LiveSessionList>(`/live/sessions${queryString(params)}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  listLearnerLiveSessions(accessToken: string): Promise<LearnerLiveSessionList> {
    return call<LearnerLiveSessionList>('/learn/live', { method: 'GET', bearer: accessToken });
  },

  /** The gradebook (E16): the staff grid for one course, and a learner’s own line everywhere. */
  getGradebook(accessToken: string, courseId: string): Promise<Gradebook> {
    return call<Gradebook>('/courses/' + courseId + '/gradebook', { method: 'GET', bearer: accessToken });
  },

  myGrades(accessToken: string): Promise<MyGradesList> {
    return call<MyGradesList>('/learn/grades', { method: 'GET', bearer: accessToken });
  },

  /** Pricing rules (FR-FIN-2): tax rates, coupon codes and per-learner awards. */
  taxRates(accessToken: string): Promise<TaxRateList> {
    return call<TaxRateList>('/finance/tax-rates', { method: 'GET', bearer: accessToken });
  },

  coupons(accessToken: string): Promise<CouponList> {
    return call<CouponList>('/finance/coupons', { method: 'GET', bearer: accessToken });
  },

  scholarships(accessToken: string): Promise<ScholarshipList> {
    return call<ScholarshipList>('/finance/scholarships', { method: 'GET', bearer: accessToken });
  },

  /** Collections, tax and outstanding ageing (FR-FIN-5). */
  collectionsReport(
    accessToken: string,
    query: { from?: string; to?: string; courseId?: string } = {},
  ): Promise<CollectionsReport> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
    const suffix = params.toString();
    return call<CollectionsReport>(`/finance/reports/collections${suffix ? `?${suffix}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /** The whole course's attendance at once (FR-ATT-1/2), with the minimum-attendance rule. */
  attendanceRegister(accessToken: string, courseId: string): Promise<AttendanceRegister> {
    return call<AttendanceRegister>(`/courses/${courseId}/attendance`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /** Attendance corrections awaiting a decision (FR-ATT-3). */
  regularizations(
    accessToken: string,
    query: { courseId?: string; status?: string } = {},
  ): Promise<RegularizationList> {
    const params = new URLSearchParams();
    if (query.courseId) params.set('courseId', query.courseId);
    if (query.status) params.set('status', query.status);
    const suffix = params.toString();
    return call<RegularizationList>(`/live/regularizations${suffix ? `?${suffix}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /** A learner's own corrections. Resolved from the session — it takes no user id. */
  myRegularizations(accessToken: string): Promise<RegularizationList> {
    return call<RegularizationList>('/learn/regularizations', { method: 'GET', bearer: accessToken });
  },

  /** The institute's letter/GPA scales (FR-GRD-1). */
  gradeScales(accessToken: string): Promise<GradeScaleList> {
    return call<GradeScaleList>('/grade-scales', { method: 'GET', bearer: accessToken });
  },

  /**
   * The parent portal (FR-IDN-13). Neither call takes a learner id from anywhere the browser
   * chose: the children come from the session's own guardian links, and the detail call is
   * refused for any learner not on that list.
   */
  myChildren(accessToken: string): Promise<ChildList> {
    return call<ChildList>('/family/children', { method: 'GET', bearer: accessToken });
  },

  myChild(accessToken: string, learnerId: string): Promise<ChildDetail> {
    return call<ChildDetail>('/family/children/' + learnerId, { method: 'GET', bearer: accessToken });
  },

  /** Who is recorded as a learner's guardian — staff side, `identity.guardian.view`. */
  listGuardians(accessToken: string, learnerId: string): Promise<GuardianLinkList> {
    return call<GuardianLinkList>('/users/' + learnerId + '/guardians', {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /** Certificates (E17). `verifyCertificate` takes no bearer: it is the one public API route. */
  listCertificates(accessToken: string): Promise<CertificateList> {
    return call<CertificateList>('/certificates', { method: 'GET', bearer: accessToken });
  },

  listCertificateTemplates(accessToken: string): Promise<CertificateTemplate[]> {
    return call<CertificateTemplate[]>('/certificate-templates', { method: 'GET', bearer: accessToken });
  },

  myCertificates(accessToken: string): Promise<CertificateList> {
    return call<CertificateList>('/learn/certificates', { method: 'GET', bearer: accessToken });
  },

  verifyCertificate(code: string): Promise<CertificateVerification> {
    return call<CertificateVerification>('/certificates/verify/' + encodeURIComponent(code), {
      method: 'GET',
    });
  },

  /** Finance (E18): the ledger for staff, and a learner’s own bills. */
  listInvoices(accessToken: string, query: Partial<ListInvoicesQuery> = {}): Promise<InvoiceList> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
    }
    const qs = params.toString();
    return call<InvoiceList>('/finance/invoices' + (qs ? '?' + qs : ''), {
      method: 'GET',
      bearer: accessToken,
    });
  },

  listFeePlans(accessToken: string): Promise<FeePlan[]> {
    return call<FeePlan[]>('/finance/fee-plans', { method: 'GET', bearer: accessToken });
  },

  myInvoices(accessToken: string): Promise<Invoice[]> {
    return call<Invoice[]>('/learn/invoices', { method: 'GET', bearer: accessToken });
  },

  getCourse(accessToken: string, id: string): Promise<Course> {
    return call<Course>(`/courses/${id}`, { method: 'GET', bearer: accessToken });
  },

  getCourseTree(accessToken: string, id: string): Promise<CourseTree> {
    return call<CourseTree>(`/courses/${id}/structure`, { method: 'GET', bearer: accessToken });
  },

  createCourse(accessToken: string, dto: CreateCourseDto): Promise<Course> {
    return call<Course>('/courses', { method: 'POST', bearer: accessToken, body: JSON.stringify(dto) });
  },

  updateCourse(accessToken: string, id: string, dto: UpdateCourseDto): Promise<Course> {
    return call<Course>(`/courses/${id}`, {
      method: 'PATCH',
      bearer: accessToken,
      body: JSON.stringify(dto),
    });
  },

  transitionCourse(accessToken: string, id: string, action: string, body?: string): Promise<Course> {
    return call<Course>(`/courses/${id}/${action}`, { method: 'POST', bearer: accessToken, body });
  },

  deleteCourse(accessToken: string, id: string): Promise<{ deleted: boolean }> {
    return call<{ deleted: boolean }>(`/courses/${id}`, { method: 'DELETE', bearer: accessToken });
  },

  // ---- Search (E10) ----

  search(accessToken: string, q: string, limit?: number): Promise<SearchResponse> {
    const params = new URLSearchParams({ q });
    if (limit) params.set('limit', String(limit));
    return call<SearchResponse>(`/search?${params.toString()}`, { method: 'GET', bearer: accessToken });
  },

  /** Typeahead (E10.4) — the same permission trim as `search`, projected to titles. */
  suggest(accessToken: string, q: string, limit?: number): Promise<SuggestResponse> {
    const params = new URLSearchParams({ q });
    if (limit) params.set('limit', String(limit));
    return call<SuggestResponse>(`/search/suggest?${params.toString()}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  // ---- Saved searches (E10.5) ----

  listSavedSearches(accessToken: string): Promise<SavedSearch[]> {
    return call<SavedSearch[]>('/saved-searches', { method: 'GET', bearer: accessToken });
  },

  createSavedSearch(accessToken: string, body: string): Promise<SavedSearch> {
    return call<SavedSearch>('/saved-searches', { method: 'POST', bearer: accessToken, body });
  },

  updateSavedSearch(accessToken: string, id: string, body: string): Promise<SavedSearch> {
    return call<SavedSearch>(`/saved-searches/${id}`, { method: 'PATCH', bearer: accessToken, body });
  },

  deleteSavedSearch(accessToken: string, id: string): Promise<void> {
    return call<void>(`/saved-searches/${id}`, { method: 'DELETE', bearer: accessToken });
  },

  // ---- Notifications (E11.1) ----

  listNotifications(
    accessToken: string,
    query: Partial<ListNotificationsQuery> = {},
  ): Promise<NotificationList> {
    const params = new URLSearchParams();
    if (query.limit) params.set('limit', String(query.limit));
    if (query.cursor) params.set('cursor', query.cursor);
    if (query.unread) params.set('unread', 'true');
    const qs = params.toString();
    return call<NotificationList>(`/notifications${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /**
   * The badge count, and — with `waitFor` — the long-poll that keeps it live (E11.9, ADR 0012).
   *
   * `waitFor` was missing here, and that single omission broke the feature in the most expensive
   * way available. The client polls in a `while` loop that assumes the server holds the request;
   * the API implements exactly that hold. This function sat between them and dropped the query
   * parameter, so the API always took its plain-read branch, answered instantly, and the client's
   * loop spun as fast as the network allowed: **843 requests per minute per open tab**, measured,
   * against the ~2.4 the 25-second hold is designed to produce.
   *
   * The timeout override is not optional. `API_TIMEOUT_MS` is 15s and the hold is up to 25s, so
   * passing `waitFor` without raising the ceiling would trade the hot loop for a guaranteed 504
   * every 15 seconds — which the client reads as "long-polling is unavailable" and answers by
   * falling back to a 60s interval. The feature would still be off, just quietly.
   */
  unreadNotificationCount(accessToken: string, waitFor?: number): Promise<UnreadCount> {
    if (waitFor === undefined) {
      return call<UnreadCount>('/notifications/unread-count', { method: 'GET', bearer: accessToken });
    }
    return call<UnreadCount>(`/notifications/unread-count?waitFor=${waitFor}`, {
      method: 'GET',
      bearer: accessToken,
      // Comfortably past the API's 25s hold, so the ceiling belongs to the server's deadline
      // rather than to this client's.
      signal: AbortSignal.timeout(30_000),
    });
  },

  markNotificationRead(accessToken: string, id: string): Promise<UnreadCount> {
    return call<UnreadCount>(`/notifications/${id}/read`, { method: 'POST', bearer: accessToken });
  },

  markAllNotificationsRead(accessToken: string): Promise<UnreadCount> {
    return call<UnreadCount>('/notifications/read-all', { method: 'POST', bearer: accessToken });
  },

  getNotificationPreferences(accessToken: string): Promise<NotificationPreferences> {
    return call<NotificationPreferences>('/notifications/preferences', {
      method: 'GET',
      bearer: accessToken,
    });
  },

  updateNotificationPreference(
    accessToken: string,
    dto: UpdateNotificationPreferenceDto,
  ): Promise<NotificationPreferences> {
    return call<NotificationPreferences>('/notifications/preferences', {
      method: 'PUT',
      bearer: accessToken,
      body: JSON.stringify(dto),
    });
  },

  /** Set how often email arrives (E11.8). Returns the whole settings object. */
  updateNotificationDigest(
    accessToken: string,
    dto: UpdateNotificationDigestDto,
  ): Promise<NotificationPreferences> {
    return call<NotificationPreferences>('/notifications/preferences/digest', {
      method: 'PUT',
      bearer: accessToken,
      body: JSON.stringify(dto),
    });
  },

  // ---- Notification delivery log (E11.6, admin) ----

  listNotificationDeliveries(
    accessToken: string,
    query: Partial<ListNotificationDeliveriesQuery> = {},
  ): Promise<NotificationDeliveryList> {
    const params = new URLSearchParams();
    if (query.limit) params.set('limit', String(query.limit));
    if (query.cursor) params.set('cursor', query.cursor);
    if (query.status) params.set('status', query.status);
    const qs = params.toString();
    return call<NotificationDeliveryList>(`/notifications/deliveries${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  retryNotificationDelivery(accessToken: string, id: string): Promise<NotificationDelivery> {
    return call<NotificationDelivery>(`/notifications/deliveries/${id}/retry`, {
      method: 'POST',
      bearer: accessToken,
    });
  },

  // ---- Categories (E6.4) ----

  listCategories(accessToken: string): Promise<Category[]> {
    return call<Category[]>('/categories', { method: 'GET', bearer: accessToken });
  },

  createCategory(accessToken: string, dto: CreateCategoryDto): Promise<Category> {
    return call<Category>('/categories', { method: 'POST', bearer: accessToken, body: JSON.stringify(dto) });
  },

  updateCategory(accessToken: string, id: string, dto: UpdateCategoryDto): Promise<Category> {
    return call<Category>(`/categories/${id}`, {
      method: 'PATCH',
      bearer: accessToken,
      body: JSON.stringify(dto),
    });
  },

  deleteCategory(accessToken: string, id: string): Promise<{ deleted: boolean }> {
    return call<{ deleted: boolean }>(`/categories/${id}`, { method: 'DELETE', bearer: accessToken });
  },

  // ---- Enrollments (E8.1) ----

  listEnrollments(accessToken: string, courseId: string): Promise<Enrollment[]> {
    return call<Enrollment[]>(`/courses/${courseId}/enrollments`, { method: 'GET', bearer: accessToken });
  },

  // ---- Batches (E8.2) ----

  listBatches(accessToken: string, courseId: string): Promise<Batch[]> {
    return call<Batch[]>(`/courses/${courseId}/batches`, { method: 'GET', bearer: accessToken });
  },

  // ---- Invite codes (E8.3) ----

  listInvites(accessToken: string, courseId: string): Promise<InviteCode[]> {
    return call<InviteCode[]>(`/courses/${courseId}/invites`, { method: 'GET', bearer: accessToken });
  },

  /** Deep-copy a course's outline into a new draft (E6); needs `course.course.create`. */
  duplicateCourse(accessToken: string, courseId: string): Promise<Course> {
    return call<Course>(`/courses/${courseId}/duplicate`, { method: 'POST', bearer: accessToken });
  },

  // ---- Version history (E6) ----

  /** Published-snapshot history of a course; the API refuses (403) without `course.course.view`. */
  listCourseVersions(accessToken: string, courseId: string): Promise<CourseVersionSummary[]> {
    return call<CourseVersionSummary[]>(`/courses/${courseId}/versions`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /** One version with its full snapshot outline. */
  getCourseVersion(accessToken: string, courseId: string, version: number): Promise<CourseVersionDetail> {
    return call<CourseVersionDetail>(`/courses/${courseId}/versions/${version}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /** Restore a course's outline + metadata to a past version; needs `course.course.update` (DRAFT only). */
  restoreCourseVersion(accessToken: string, courseId: string, version: number): Promise<Course> {
    return call<Course>(`/courses/${courseId}/versions/${version}/restore`, {
      method: 'POST',
      bearer: accessToken,
    });
  },

  /** Structural diff between two published versions (from → against); needs `course.course.view`. */
  diffCourseVersions(
    accessToken: string,
    courseId: string,
    from: number,
    against: number,
  ): Promise<CourseVersionDiff> {
    return call<CourseVersionDiff>(`/courses/${courseId}/versions/${from}/diff/${against}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  // ---- Progress analytics (E7) ----

  /** Staff course analytics; the API refuses (403) without `learn.enrollment.view`. */
  getCourseAnalytics(accessToken: string, courseId: string): Promise<CourseProgressAnalytics> {
    return call<CourseProgressAnalytics>(`/courses/${courseId}/analytics`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /** The signed-in learner's own courses — the API scopes this by the token's user id. */
  myEnrollments(accessToken: string): Promise<MyEnrollment[]> {
    return call<MyEnrollment[]>('/me/enrollments', { method: 'GET', bearer: accessToken });
  },

  /** The learner course player view — the API refuses (403) if the caller is not enrolled. */
  getLearnerCourse(accessToken: string, courseId: string): Promise<LearnerCourse> {
    return call<LearnerCourse>(`/learn/courses/${courseId}`, { method: 'GET', bearer: accessToken });
  },

  /** Staff Q&A inbox (E9.5) — questions across the tenant; the API refuses (403) without `learn.qa.moderate`. */
  staffQuestions(accessToken: string, status: 'open' | 'all'): Promise<StaffQuestion[]> {
    return call<StaffQuestion[]>(`/learn/qa/questions?status=${status}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  // ---- AI (E12) ----

  /**
   * Whether AI features should be offered at all. `available:false` is a normal answer —
   * no provider configured, or the tenant's monthly token budget is spent — and the UI
   * hides the affordance rather than rendering a button that would 503 (docs/13 rule 6).
   */
  getAiStatus(accessToken: string): Promise<AiStatus> {
    return call<AiStatus>('/ai/status', { method: 'GET', bearer: accessToken });
  },

  /** Suggest a course outline. Draft-only: the API writes nothing to any course. */
  generateCourseOutline(accessToken: string, dto: GenerateCourseOutlineDto): Promise<CourseOutlineResult> {
    return call<CourseOutlineResult>('/ai/generate/course-outline', {
      method: 'POST',
      bearer: accessToken,
      body: JSON.stringify(dto),
    });
  },

  /** Suggest a lesson's written content (E12.3). Draft-only: saving is a separate, permissioned call. */
  generateLessonContent(accessToken: string, dto: GenerateLessonContentDto): Promise<LessonContentResult> {
    return call<LessonContentResult>('/ai/generate/lesson-content', {
      method: 'POST',
      bearer: accessToken,
      body: JSON.stringify(dto),
    });
  },

  /** Suggest bank questions (E12.4). Draft-only: adding one is `assess.question.create`. */
  generateQuestions(accessToken: string, dto: GenerateQuestionsDto): Promise<QuestionSetResult> {
    return call<QuestionSetResult>('/ai/generate/questions', {
      method: 'POST',
      bearer: accessToken,
      body: JSON.stringify(dto),
    });
  },

  // ---- CRM and admissions (E19) ----

  /** The institute's pipelines and their stages, with live counts per column. */
  crmPipelines(accessToken: string): Promise<PipelineList> {
    return call<PipelineList>('/crm/pipelines', { method: 'GET', bearer: accessToken });
  },

  /** Column counts plus the conversion rate over *closed* enquiries. */
  crmPipelineSummary(accessToken: string, pipelineId: string): Promise<PipelineSummary> {
    return call<PipelineSummary>(`/crm/pipelines/${pipelineId}/summary`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  crmLeads(accessToken: string, query: Partial<ListLeadsQuery> = {}): Promise<LeadList> {
    return call<LeadList>('/crm/leads' + queryString(query), { method: 'GET', bearer: accessToken });
  },

  crmLead(accessToken: string, id: string): Promise<LeadDetail> {
    return call<LeadDetail>(`/crm/leads/${id}`, { method: 'GET', bearer: accessToken });
  },

  /** The follow-up inbox (FR-CRM-4). Overdue and due-today counts come back with the page. */
  crmTasks(accessToken: string, query: Partial<ListTasksQuery> = {}): Promise<TaskList> {
    return call<TaskList>('/crm/tasks' + queryString(query), { method: 'GET', bearer: accessToken });
  },

  crmAssignmentRules(accessToken: string): Promise<AssignmentRuleList> {
    return call<AssignmentRuleList>('/crm/assignment-rules', { method: 'GET', bearer: accessToken });
  },

  crmApplications(accessToken: string, query: Partial<ListApplicationsQuery> = {}): Promise<ApplicationList> {
    return call<ApplicationList>('/crm/applications' + queryString(query), {
      method: 'GET',
      bearer: accessToken,
    });
  },

  // ---- analytics and reports (E20) ----

  /** Widgets the caller may see. A widget they may not is absent, not blanked. */
  analyticsDashboard(accessToken: string): Promise<AnalyticsDashboard> {
    return call<AnalyticsDashboard>('/analytics/dashboard', { method: 'GET', bearer: accessToken });
  },

  reports(accessToken: string): Promise<ReportList> {
    return call<ReportList>('/reports', { method: 'GET', bearer: accessToken });
  },

  report(accessToken: string, id: string): Promise<ReportDefinitionDto> {
    return call<ReportDefinitionDto>(`/reports/${id}`, { method: 'GET', bearer: accessToken });
  },

  /** The reportable subjects, already trimmed to this caller's grants by the API. */
  reportEntities(accessToken: string): Promise<ReportEntityOptions> {
    return call<ReportEntityOptions>('/reports/entities', { method: 'GET', bearer: accessToken });
  },

  // ---- public website (E21) ----

  siteSettings(accessToken: string): Promise<SiteSettings> {
    return call<SiteSettings>('/cms/site', { method: 'GET', bearer: accessToken });
  },

  sitePages(accessToken: string): Promise<SitePageList> {
    return call<SitePageList>('/cms/pages', { method: 'GET', bearer: accessToken });
  },

  sitePosts(accessToken: string): Promise<SitePostList> {
    return call<SitePostList>('/cms/posts', { method: 'GET', bearer: accessToken });
  },

  siteGallery(accessToken: string): Promise<AttachmentList> {
    return call<AttachmentList>('/cms/gallery', { method: 'GET', bearer: accessToken });
  },

  /**
   * The public site, read with **no session at all** — these routes are `@Public()` on the API
   * and are what a stranger's browser is ultimately served. No bearer is attached, deliberately:
   * if one were, a bug here could publish something the world cannot otherwise see.
   */
  publicSite(slug: string): Promise<PublicSite> {
    return call<PublicSite>(`/public/institutes/${encodeURIComponent(slug)}/site`);
  },

  publicSitePage(slug: string, pageSlug: string): Promise<PublicSitePage> {
    return call<PublicSitePage>(
      `/public/institutes/${encodeURIComponent(slug)}/site/pages/${encodeURIComponent(pageSlug)}`,
    );
  },

  publicSitePosts(slug: string, kind?: string): Promise<PublicSitePosts> {
    return call<PublicSitePosts>(
      `/public/institutes/${encodeURIComponent(slug)}/site/posts${kind ? `?kind=${kind}` : ''}`,
    );
  },

  publicSitePost(slug: string, postSlug: string): Promise<PublicSitePost> {
    return call<PublicSitePost>(
      `/public/institutes/${encodeURIComponent(slug)}/site/posts/${encodeURIComponent(postSlug)}`,
    );
  },

  publicSitemap(slug: string): Promise<Sitemap> {
    return call<Sitemap>(`/public/institutes/${encodeURIComponent(slug)}/site/sitemap`);
  },

  // ---- placements and interviews (E22) ----

  /** Openings. The API trims this to open roles for a learner and everything for the cell. */
  jobPosts(accessToken: string): Promise<JobPostList> {
    return call<JobPostList>('/placement/jobs', { method: 'GET', bearer: accessToken });
  },

  placementDrives(accessToken: string): Promise<PlacementDriveList> {
    return call<PlacementDriveList>('/placement/drives', { method: 'GET', bearer: accessToken });
  },

  /** Everyone's applications, or the caller's own — the API decides from their grants. */
  jobApplications(accessToken: string, jobPostId?: string): Promise<JobApplicationList> {
    return call<JobApplicationList>(`/placement/applications${jobPostId ? `?jobPostId=${jobPostId}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  placementFunnel(accessToken: string, jobPostId?: string): Promise<PlacementFunnel> {
    return call<PlacementFunnel>(`/placement/funnel${jobPostId ? `?jobPostId=${jobPostId}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /** `mine` is the panellist's own diary rather than the institute's whole schedule. */
  interviews(accessToken: string, mine = false): Promise<InterviewList> {
    return call<InterviewList>(`/interviews${mine ? '?mine=1' : ''}`, { method: 'GET', bearer: accessToken });
  },

  // ---- platform operations (E23) ----

  featureFlags(accessToken: string): Promise<FeatureFlagList> {
    return call<FeatureFlagList>('/platform/flags', { method: 'GET', bearer: accessToken });
  },

  /** Never includes a secret — the plaintext existed once, at creation. */
  apiKeys(accessToken: string): Promise<ApiKeyList> {
    return call<ApiKeyList>('/platform/api-keys', { method: 'GET', bearer: accessToken });
  },

  webhookEndpoints(accessToken: string): Promise<WebhookEndpointList> {
    return call<WebhookEndpointList>('/platform/webhooks', { method: 'GET', bearer: accessToken });
  },

  webhookDeliveries(accessToken: string, endpointId?: string): Promise<WebhookDeliveryList> {
    return call<WebhookDeliveryList>(
      `/platform/webhook-deliveries${endpointId ? `?endpointId=${endpointId}` : ''}`,
      { method: 'GET', bearer: accessToken },
    );
  },

  /** Real counts from real tables; nothing here is a simulated gauge. */
  jobConsole(accessToken: string): Promise<JobConsole> {
    return call<JobConsole>('/platform/jobs', { method: 'GET', bearer: accessToken });
  },

  /** The public status page — no session, because the people who need it cannot sign in. */
  platformStatus(): Promise<PlatformStatus> {
    return call<PlatformStatus>('/public/status');
  },

  // ---- saved views and exports (E24) ----

  savedViews(accessToken: string, entity: string): Promise<SavedViewList> {
    return call<SavedViewList>(`/views?entity=${encodeURIComponent(entity)}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  exportJobs(accessToken: string): Promise<ExportJobList> {
    return call<ExportJobList>('/exports', { method: 'GET', bearer: accessToken });
  },

  // ---- HR (E25) ----

  staffList(accessToken: string, includeExited = false): Promise<StaffList> {
    return call<StaffList>(`/hr/staff${includeExited ? '?includeExited=true' : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /** The reader's own employment record. `null` is a real answer — an admin need not be staff. */
  myStaffRecord(accessToken: string): Promise<StaffProfile | null> {
    return call<StaffProfile | null>('/hr/staff/me', { method: 'GET', bearer: accessToken });
  },

  /**
   * The whole leave screen in one read: balances, own history, and whatever is waiting on this
   * reader's decision. The queue is empty for somebody who cannot approve — the API decides that,
   * not the screen.
   */
  leaveOverview(accessToken: string, year?: number): Promise<LeaveOverview> {
    return call<LeaveOverview>(`/hr/leave${year ? `?year=${year}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  leaveTypes(accessToken: string): Promise<LeaveTypeList> {
    return call<LeaveTypeList>('/hr/leave-types', { method: 'GET', bearer: accessToken });
  },

  staffRegister(accessToken: string, date: string): Promise<StaffRegister> {
    return call<StaffRegister>(`/hr/register?date=${encodeURIComponent(date)}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  holidays(accessToken: string, year: number): Promise<HolidayList> {
    return call<HolidayList>(`/hr/holidays?year=${year}`, { method: 'GET', bearer: accessToken });
  },

  hrSettings(accessToken: string): Promise<HrSettings> {
    return call<HrSettings>('/hr/settings', { method: 'GET', bearer: accessToken });
  },

  // ---- learner insight (E26) ----

  /** Staff-only, and sensitive: a judgement about named learners, with the facts behind it. */
  learnerRisks(accessToken: string, band?: string): Promise<LearnerRiskList> {
    return call<LearnerRiskList>(`/risk${band ? `?band=${band}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  /** The caller's own path. There is no variant that names somebody else. */
  myLearningPath(accessToken: string): Promise<LearningPath> {
    return call<LearningPath>('/learn/path', { method: 'GET', bearer: accessToken });
  },

  mockInterviews(accessToken: string): Promise<MockInterviewList> {
    return call<MockInterviewList>('/practice/interviews', { method: 'GET', bearer: accessToken });
  },

  mockInterview(accessToken: string, id: string): Promise<MockInterview> {
    return call<MockInterview>(`/practice/interviews/${id}`, { method: 'GET', bearer: accessToken });
  },

  // ---- custom fields and approval chains (E27) ----

  /** The definitions a form renders from — the same ones the API compiles its validation from. */
  customFields(accessToken: string, entity?: string): Promise<CustomFieldList> {
    return call<CustomFieldList>(`/platform/custom-fields${entity ? `?entity=${entity}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },

  // ---- integrity signals and the marketplace (E28) ----

  /** The marker's view of a sitting. A separate key from reading the answers. */
  attemptIntegrity(accessToken: string, attemptId: string): Promise<AttemptIntegrity> {
    return call<AttemptIntegrity>(`/attempts/${attemptId}/integrity`, { method: 'GET', bearer: accessToken });
  },

  marketplaceListings(accessToken: string): Promise<MarketplaceListingList> {
    return call<MarketplaceListingList>('/marketplace/listings', { method: 'GET', bearer: accessToken });
  },

  marketplaceImports(accessToken: string): Promise<MarketplaceImportList> {
    return call<MarketplaceImportList>('/marketplace/imports', { method: 'GET', bearer: accessToken });
  },

  /** Controls with a number behind them, and the ones this application cannot measure at all. */
  soc2Evidence(accessToken: string): Promise<Soc2Evidence> {
    return call<Soc2Evidence>('/compliance/evidence', { method: 'GET', bearer: accessToken });
  },

  approvalRules(accessToken: string, subject?: string): Promise<ApprovalRuleList> {
    return call<ApprovalRuleList>(`/workflow/rules${subject ? `?subject=${subject}` : ''}`, {
      method: 'GET',
      bearer: accessToken,
    });
  },
};

/** Serialise a query object, dropping anything unset — an empty filter must not become `?q=`. */
function queryString(query: Record<string, string | number | boolean | undefined | null>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const suffix = params.toString();
  return suffix ? `?${suffix}` : '';
}
