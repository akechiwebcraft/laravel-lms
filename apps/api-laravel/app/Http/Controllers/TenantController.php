<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * `/tenants/current/*` — the caller's institute, taken from the token and never from the request
 * (port of modules/tenant and QuotaService::usage).
 */
class TenantController extends Controller
{
    private const DEFAULT_BRANDING = ['logo_url' => null, 'favicon_url' => null, 'brand_color' => '#5B5BD6', 'accent_color' => '#12A594', 'radius' => 10, 'login_copy' => null];

    public function current(Request $request): JsonResponse
    {
        return response()->json($this->present($this->tenant($request)));
    }

    public function update(Request $request): JsonResponse
    {
        $dto = $request->validate(['name' => ['sometimes', 'string', 'min:2', 'max:120'], 'locale' => ['sometimes', 'string'],
            'timezone' => ['sometimes', 'string'], 'currency' => ['sometimes', 'string', 'size:3']]);
        $t = $this->tenant($request);
        $this->write($t->id, self::columns($dto));

        return response()->json($this->present($this->tenant($request)));
    }

    public function settings(Request $request): JsonResponse
    {
        return response()->json(self::settingsOf($this->tenant($request)));
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $dto = $request->validate(['locale' => ['sometimes', 'string', 'min:2', 'max:35'], 'timezone' => ['sometimes', 'string', 'min:1', 'max:64'],
            'currency' => ['sometimes', 'string', 'regex:/^[A-Z]{3}$/'], 'academicYearStartMonth' => ['sometimes', 'integer', 'min:1', 'max:12']],
            ['currency.regex' => 'Use a three-letter ISO 4217 code']);
        $t = $this->tenant($request);
        $this->write($t->id, self::columns($dto));

        return response()->json(self::settingsOf($this->tenant($request)));
    }

    public function changeStatus(Request $request): JsonResponse
    {
        $dto = $request->validate(['status' => ['required', 'in:TRIAL,ACTIVE,SUSPENDED,ARCHIVED'], 'reason' => ['sometimes', 'nullable', 'string', 'max:500']]);
        $t = $this->tenant($request);
        if ($t->status === $dto['status']) {
            return response()->json($this->present($t));
        }
        $this->write($t->id, ['status' => $dto['status'], 'status_reason' => $dto['reason'] ?? null, 'status_changed_at' => now()]);
        if (in_array($dto['status'], ['SUSPENDED', 'ARCHIVED'], true)) {
            $revoked = DB::table('sessions')->where('tenant_id', $t->id)->whereNull('revoked_at')
                ->update(['revoked_at' => now(), 'revoked_reason' => 'Institute '.strtolower($dto['status'])]);
            Log::warning("Tenant {$t->id} → {$dto['status']}; revoked {$revoked} session(s). Reason: ".($dto['reason'] ?? 'none given'));
        }

        return response()->json($this->present($this->tenant($request)));
    }

    public function usage(Request $request): JsonResponse
    {
        $t = $this->tenant($request);
        $plan = DB::table('plans')->where('key', $t->plan_key)->first();
        $seats = DB::table('user_tenant_memberships')->where('tenant_id', $t->id)->where('status', 'ACTIVE')->whereNull('deleted_at')->count();
        $courses = DB::table('courses')->where('tenant_id', $t->id)->whereNull('deleted_at')->count();
        $storage = (int) DB::table('media_assets')->where('tenant_id', $t->id)->whereNull('deleted_at')->where('source', 'UPLOAD')->sum('size_bytes')
            + (int) DB::table('attachments')->where('tenant_id', $t->id)->whereNull('deleted_at')->sum('size_bytes');
        // The AI module is not ported, so nothing has spent tokens through this API.
        $aiTokens = DB::getSchemaBuilder()->hasTable('ai_usage')
            ? (int) DB::table('ai_usage')->where('tenant_id', $t->id)->where('created_at', '>=', CarbonImmutable::now()->startOfMonth())->sum(DB::raw('tokens_in + tokens_out'))
            : 0;
        $quota = fn (int $used, $limit) => ['used' => $used, 'limit' => $limit === null ? null : (int) $limit, 'exceeded' => $limit !== null && $used > (int) $limit];

        return response()->json(['planKey' => $plan->key ?? 'unknown', 'planName' => $plan->name ?? 'No plan',
            'seats' => $quota($seats, $plan?->max_seats), 'courses' => $quota($courses, $plan?->max_courses),
            'storageBytes' => $quota($storage, $plan?->storage_bytes), 'aiTokens' => $quota($aiTokens, $plan?->ai_tokens_per_month)]);
    }

    public function branding(Request $request): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $row = DB::table('tenant_branding')->where('tenant_id', $tenantId)->first();

        return response()->json(self::presentBranding($tenantId, $row ?? (object) (self::DEFAULT_BRANDING + ['updated_at' => now()])));
    }

    public function updateBranding(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'logoUrl' => ['sometimes', 'nullable', 'url'], 'faviconUrl' => ['sometimes', 'nullable', 'url'],
            'brandColor' => ['sometimes', 'regex:/^#[0-9a-fA-F]{6}$/'], 'accentColor' => ['sometimes', 'regex:/^#[0-9a-fA-F]{6}$/'],
            'radius' => ['sometimes', 'integer', 'min:0', 'max:24'], 'loginCopy' => ['sometimes', 'nullable', 'string', 'max:300'],
        ]);
        $t = $this->tenant($request);
        $values = self::columns($dto);
        $existing = DB::table('tenant_branding')->where('tenant_id', $t->id)->exists();
        if ($existing) {
            DB::table('tenant_branding')->where('tenant_id', $t->id)->update($values + ['updated_at' => now()]);
        } else {
            DB::table('tenant_branding')->insert($values + self::DEFAULT_BRANDING + ['tenant_id' => $t->id, 'updated_at' => now()]);
        }

        return response()->json(self::presentBranding($t->id, DB::table('tenant_branding')->where('tenant_id', $t->id)->first()));
    }

    public function domains(Request $request): JsonResponse
    {
        return response()->json(DB::table('tenant_domains')->where('tenant_id', $this->auth($request)->tenantId)->orderBy('created_at')->get()
            ->map(fn ($d) => self::presentDomain($d))->all());
    }

    public function addDomain(Request $request): JsonResponse
    {
        $dto = $request->validate(['host' => ['required', 'string', 'min:4', 'max:253', 'regex:/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/'],
            'isPrimary' => ['sometimes', 'boolean']], ['host.regex' => 'Enter a valid hostname']);
        $id = (string) Str::uuid();
        DB::table('tenant_domains')->insert(['id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'host' => strtolower($dto['host']),
            'is_primary' => ($dto['isPrimary'] ?? false) ? 1 : 0, 'verify_token' => null, 'created_at' => now()]);

        return response()->json(self::presentDomain(DB::table('tenant_domains')->where('id', $id)->first()), 201);
    }

    public function removeDomain(Request $request, string $domainId): JsonResponse
    {
        $row = DB::table('tenant_domains')->where('tenant_id', $this->auth($request)->tenantId)->where('id', $domainId)->first()
            ?? throw ApiProblem::notFound('Domain not found');
        DB::table('tenant_domains')->where('id', $domainId)->delete();

        return response()->json(self::presentDomain($row));
    }

    public function branches(Request $request): JsonResponse
    {
        return response()->json($this->scoped($request, 'branches')->orderBy('created_at')->get()->map(fn ($b) => self::presentBranch($b))->all());
    }

    public function storeBranch(Request $request): JsonResponse
    {
        $dto = $request->validate(['name' => ['required', 'string', 'min:1', 'max:120'], 'code' => ['required', 'string', 'min:1', 'max:40', 'regex:/^[A-Z0-9_-]+$/i'],
            'timezone' => ['sometimes', 'string']]);
        $id = (string) Str::uuid();
        DB::table('branches')->insert(['id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'name' => $dto['name'], 'code' => $dto['code'],
            'timezone' => $dto['timezone'] ?? null, 'created_at' => now()]);

        return response()->json(self::presentBranch(DB::table('branches')->where('id', $id)->first()), 201);
    }

    public function updateBranch(Request $request, string $branchId): JsonResponse
    {
        $dto = $request->validate(['name' => ['sometimes', 'string', 'min:1', 'max:120'], 'timezone' => ['sometimes', 'string']]);
        $this->findOr404($request, 'branches', $branchId, 'Branch not found');
        if ($dto) {
            DB::table('branches')->where('id', $branchId)->update(self::columns($dto));
        }

        return response()->json(self::presentBranch(DB::table('branches')->where('id', $branchId)->first()));
    }

    public function deleteBranch(Request $request, string $branchId): JsonResponse
    {
        $this->findOr404($request, 'branches', $branchId, 'Branch not found');
        DB::table('branches')->where('id', $branchId)->update(['deleted_at' => now()]);

        return response()->json(self::presentBranch(DB::table('branches')->where('id', $branchId)->first()));
    }

    // ---- helpers ------------------------------------------------------------------------------

    private function tenant(Request $request): object
    {
        return DB::table('tenants')->where('id', $this->auth($request)->tenantId)->whereNull('deleted_at')->first()
            ?? throw ApiProblem::notFound('Tenant not found');
    }

    private function write(string $tenantId, array $values): void
    {
        if ($values) {
            DB::table('tenants')->where('id', $tenantId)->update($values + ['updated_at' => now()]);
        }
    }

    private static function columns(array $dto): array
    {
        $out = [];
        foreach ($dto as $key => $value) {
            $out[Str::snake($key)] = $value;
        }

        return $out;
    }

    private function present(object $t): array
    {
        return ['id' => $t->id, 'slug' => $t->slug, 'name' => $t->name, 'status' => $t->status, 'planKey' => $t->plan_key, 'locale' => $t->locale,
            'timezone' => $t->timezone, 'currency' => $t->currency, 'academicYearStartMonth' => (int) $t->academic_year_start_month,
            'statusReason' => $t->status_reason, 'statusChangedAt' => Iso::from($t->status_changed_at), 'isDemo' => (bool) $t->is_demo,
            'customFields' => (object) (json_decode($t->custom_fields ?? '{}', true) ?: []),
            'createdAt' => Iso::from($t->created_at), 'updatedAt' => Iso::from($t->updated_at), 'deletedAt' => Iso::from($t->deleted_at)];
    }

    private static function settingsOf(object $t): array
    {
        return ['locale' => $t->locale, 'timezone' => $t->timezone, 'currency' => $t->currency, 'academicYearStartMonth' => (int) $t->academic_year_start_month];
    }

    private static function presentBranding(string $tenantId, object $b): array
    {
        return ['tenantId' => $tenantId, 'logoUrl' => $b->logo_url, 'faviconUrl' => $b->favicon_url, 'brandColor' => $b->brand_color,
            'accentColor' => $b->accent_color, 'radius' => (int) $b->radius, 'loginCopy' => $b->login_copy, 'updatedAt' => Iso::from($b->updated_at)];
    }

    private static function presentDomain(object $d): array
    {
        return ['id' => $d->id, 'tenantId' => $d->tenant_id, 'host' => $d->host, 'isPrimary' => (bool) $d->is_primary,
            'verifiedAt' => Iso::from($d->verified_at), 'verifyToken' => $d->verify_token, 'createdAt' => Iso::from($d->created_at)];
    }

    private static function presentBranch(object $b): array
    {
        return ['id' => $b->id, 'tenantId' => $b->tenant_id, 'name' => $b->name, 'code' => $b->code, 'timezone' => $b->timezone,
            'createdAt' => Iso::from($b->created_at), 'deletedAt' => Iso::from($b->deleted_at)];
    }
}
