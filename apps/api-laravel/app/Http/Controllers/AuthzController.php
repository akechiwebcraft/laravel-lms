<?php

namespace App\Http\Controllers;

use App\Services\GrantsService;
use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Support\Str;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** `/authz/*` — the permission catalogue, roles, assignments, overrides and delegations (port of modules/authz). */
class AuthzController extends Controller
{
    public function permissions(): JsonResponse
    {
        $modules = [];
        $rows = DB::table('permissions')->orderBy('module')->orderBy('key')->get();
        foreach ($rows as $p) {
            $modules[$p->module][] = array_filter([
                'key' => $p->key,
                'description' => $p->description,
                'sensitive' => $p->sensitive ? true : null,
                'system' => $p->is_system ? true : null,
            ], fn ($v) => $v !== null);
        }

        return response()->json(['modules' => (object) $modules, 'total' => $rows->count()]);
    }

    public function roles(Request $request): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $roles = DB::table('roles')->where('tenant_id', $tenantId)->whereNull('deleted_at')->orderBy('name')->get();

        return response()->json($roles->map(fn ($r) => $this->present($r, $tenantId))->all());
    }

    public function role(Request $request, string $roleId): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $role = DB::table('roles')->where('id', $roleId)->where('tenant_id', $tenantId)->first();
        if (! $role) {
            throw ApiProblem::notFound('Role not found');
        }

        return response()->json($this->present($role, $tenantId));
    }

    /** @return array<string, mixed> */
    private function present(object $r, string $tenantId): array
    {
        return [
            'id' => $r->id,
            'tenantId' => $r->tenant_id,
            'key' => $r->key,
            'name' => $r->name,
            'description' => $r->description,
            'isSystem' => (bool) $r->is_system,
            'createdAt' => Iso::from($r->created_at),
            'updatedAt' => Iso::from($r->updated_at),
            'deletedAt' => Iso::from($r->deleted_at),
            'permissions' => DB::table('role_permissions')->where('role_id', $r->id)->orderBy('permission_key')
                ->pluck('permission_key')->map(fn ($k) => ['permissionKey' => $k])->all(),
            '_count' => ['assignments' => DB::table('user_roles')->where('role_id', $r->id)->where('tenant_id', $tenantId)->count()],
        ];
    }

    // ---- role editing -------------------------------------------------------------------------

    public function storeRole(Request $request): JsonResponse
    {
        $dto = $request->validate(['key' => ['required', 'string', 'min:2', 'max:80', 'regex:/^[a-z0-9]+(-[a-z0-9]+)*$/'],
            'name' => ['required', 'string', 'min:2', 'max:120'], 'description' => ['sometimes', 'string', 'max:300'],
            'permissions' => ['sometimes', 'array'], 'permissions.*' => ['string']]);

        return response()->json($this->createRole($request, $dto['key'], $dto['name'], $dto['description'] ?? null, $dto['permissions'] ?? []), 201);
    }

    public function fromTemplate(Request $request): JsonResponse
    {
        $dto = $request->validate(['templateKey' => ['required', 'string', 'min:1']]);
        $template = collect(self::templates())->firstWhere('key', $dto['templateKey']) ?? throw ApiProblem::notFound("Template \"{$dto['templateKey']}\" not found");

        return response()->json($this->createRole($request, $template['key'], $template['name'], $template['description'], $this->expand($template['grants'])), 201);
    }

    public function cloneRole(Request $request, string $roleId): JsonResponse
    {
        $dto = $request->validate(['newKey' => ['required', 'string', 'min:2', 'max:80', 'regex:/^[a-z0-9]+(-[a-z0-9]+)*$/'], 'newName' => ['required', 'string', 'min:2', 'max:120']]);
        $source = $this->roleOr404($request, $roleId);
        $keys = DB::table('role_permissions')->where('role_id', $source->id)->pluck('permission_key')->all();

        return response()->json($this->createRole($request, $dto['newKey'], $dto['newName'], "Cloned from {$source->name}", $keys), 201);
    }

    public function updateRole(Request $request, string $roleId): JsonResponse
    {
        $dto = $request->validate(['name' => ['sometimes', 'string', 'min:2', 'max:120'], 'description' => ['sometimes', 'string', 'max:300'],
            'permissions' => ['sometimes', 'array'], 'permissions.*' => ['string']]);
        $tenantId = $this->auth($request)->tenantId;
        $role = $this->roleOr404($request, $roleId);
        if ($role->is_system) {
            throw ApiProblem::forbidden('System roles cannot be modified');
        }
        DB::transaction(function () use ($dto, $roleId, $tenantId) {
            $fields = array_intersect_key($dto, array_flip(['name', 'description']));
            if ($fields) {
                DB::table('roles')->where('id', $roleId)->update($fields + ['updated_at' => now()]);
            }
            if (array_key_exists('permissions', $dto)) {
                $this->assertKnown($dto['permissions']);
                DB::table('role_permissions')->where('role_id', $roleId)->delete();
                DB::table('role_permissions')->insert(array_map(fn ($k) => ['role_id' => $roleId, 'permission_key' => $k], array_values(array_unique($dto['permissions']))));
                app(GrantsService::class)->bumpRoleMembers($roleId, $tenantId);
            }
        });

        return response()->json($this->present($this->roleOr404($request, $roleId), $tenantId));
    }

    public function destroyRole(Request $request, string $roleId): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $role = $this->roleOr404($request, $roleId);
        if ($role->is_system) {
            throw ApiProblem::forbidden('System roles cannot be deleted');
        }
        if (DB::table('user_roles')->where('tenant_id', $tenantId)->where('role_id', $roleId)->exists()) {
            throw ApiProblem::conflict('Remove all assignments before deleting a role');
        }
        DB::table('roles')->where('id', $roleId)->update(['deleted_at' => now(), 'updated_at' => now()]);

        return response()->json(['deleted' => true]);
    }

    // ---- assignments, overrides, delegations ----------------------------------------------------

    public function assignments(Request $request): JsonResponse
    {
        $q = $request->validate(['userId' => ['sometimes', 'uuid'], 'roleId' => ['sometimes', 'uuid']]);

        return response()->json($this->assignmentRows($this->auth($request)->tenantId, $q['userId'] ?? null, $q['roleId'] ?? null));
    }

    public function assign(Request $request): JsonResponse
    {
        $dto = $request->validate(['userId' => ['required', 'uuid'], 'roleId' => ['required', 'uuid'], 'scopeType' => ['sometimes', 'in:GLOBAL,ORG,TENANT,BRANCH,DEPARTMENT,COURSE,BATCH,RECORD'],
            'scopeId' => ['sometimes', 'uuid'], 'expiresAt' => ['sometimes', 'date']]);
        $auth = $this->auth($request);
        $this->roleOr404($request, $dto['roleId']);
        $scopeType = $dto['scopeType'] ?? 'TENANT';
        $scopeId = $dto['scopeId'] ?? $auth->tenantId;
        $expires = isset($dto['expiresAt']) ? CarbonImmutable::parse($dto['expiresAt'])->utc() : null;
        $where = ['tenant_id' => $auth->tenantId, 'user_id' => $dto['userId'], 'role_id' => $dto['roleId'], 'scope_type' => $scopeType, 'scope_id' => $scopeId];
        $existing = DB::table('user_roles')->where($where)->value('id');
        if ($existing) {
            DB::table('user_roles')->where('id', $existing)->update(['expires_at' => $expires, 'granted_by' => $auth->userId]);
        } else {
            $existing = (string) Str::uuid();
            DB::table('user_roles')->insert($where + ['id' => $existing, 'granted_by' => $auth->userId, 'expires_at' => $expires]);
        }
        app(GrantsService::class)->bump($dto['userId'], $auth->tenantId);

        return response()->json(self::presentAssignment(DB::table('user_roles')->where('id', $existing)->first()), 201);
    }

    public function revokeAssignment(Request $request, string $assignmentId): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $row = DB::table('user_roles')->where('tenant_id', $tenantId)->where('id', $assignmentId)->first() ?? throw ApiProblem::notFound('Assignment not found');
        DB::table('user_roles')->where('id', $assignmentId)->delete();
        app(GrantsService::class)->bump($row->user_id, $tenantId);

        return response()->json(['revoked' => true]);
    }

    public function overrides(Request $request): JsonResponse
    {
        $q = $request->validate(['userId' => ['sometimes', 'uuid']]);

        return response()->json($this->overrideRows($this->auth($request)->tenantId, $q['userId'] ?? null));
    }

    public function storeOverride(Request $request): JsonResponse
    {
        $dto = $request->validate(['userId' => ['required', 'uuid'], 'permissionKey' => ['required', 'string', 'min:5'], 'effect' => ['required', 'in:ALLOW,DENY'],
            'reason' => ['sometimes', 'string', 'max:300'], 'scopeType' => ['sometimes', 'in:GLOBAL,ORG,TENANT,BRANCH,DEPARTMENT,COURSE,BATCH,RECORD'],
            'scopeId' => ['sometimes', 'uuid'], 'expiresAt' => ['sometimes', 'date']]);
        $auth = $this->auth($request);
        if (! DB::table('permissions')->where('key', $dto['permissionKey'])->exists()) {
            throw ApiProblem::conflict("Unknown permission key: {$dto['permissionKey']}");
        }
        $id = (string) Str::uuid();
        DB::table('user_permission_overrides')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'user_id' => $dto['userId'], 'permission_key' => $dto['permissionKey'],
            'effect' => $dto['effect'], 'reason' => $dto['reason'] ?? null, 'granted_by' => $auth->userId, 'scope_type' => $dto['scopeType'] ?? 'TENANT',
            'scope_id' => $dto['scopeId'] ?? null, 'expires_at' => isset($dto['expiresAt']) ? CarbonImmutable::parse($dto['expiresAt'])->utc() : null, 'created_at' => now()]);
        app(GrantsService::class)->bump($dto['userId'], $auth->tenantId);

        return response()->json(self::presentOverride(DB::table('user_permission_overrides')->where('id', $id)->first()), 201);
    }

    public function destroyOverride(Request $request, string $overrideId): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $row = DB::table('user_permission_overrides')->where('tenant_id', $tenantId)->where('id', $overrideId)->first() ?? throw ApiProblem::notFound('Override not found');
        DB::table('user_permission_overrides')->where('id', $overrideId)->delete();
        app(GrantsService::class)->bump($row->user_id, $tenantId);

        return response()->json(['deleted' => true]);
    }

    public function delegations(Request $request): JsonResponse
    {
        $q = $request->validate(['userId' => ['sometimes', 'uuid']]);
        $userId = $q['userId'] ?? null;
        $rows = DB::table('permission_delegations')->where('tenant_id', $this->auth($request)->tenantId)->whereNull('revoked_at')->where('ends_at', '>', now())
            ->when($userId, fn ($w) => $w->where(fn ($o) => $o->where('delegator_id', $userId)->orWhere('delegate_id', $userId)))
            ->orderByDesc('created_at')->get();

        return response()->json($rows->map(fn ($d) => self::presentDelegation($d))->all());
    }

    public function storeDelegation(Request $request): JsonResponse
    {
        $dto = $request->validate(['delegateId' => ['required', 'uuid'], 'reason' => ['sometimes', 'string', 'max:300'], 'endsAt' => ['required', 'date']]);
        $auth = $this->auth($request);
        if ($dto['delegateId'] === $auth->userId) {
            throw ApiProblem::conflict('Cannot delegate to yourself');
        }
        $ends = CarbonImmutable::parse($dto['endsAt'])->utc();
        if ($ends->lte(CarbonImmutable::now())) {
            throw ApiProblem::conflict('endsAt must be in the future');
        }
        $id = (string) Str::uuid();
        DB::table('permission_delegations')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'delegator_id' => $auth->userId, 'delegate_id' => $dto['delegateId'],
            'reason' => $dto['reason'] ?? null, 'starts_at' => now(), 'ends_at' => $ends, 'created_at' => now()]);
        app(GrantsService::class)->bump($dto['delegateId'], $auth->tenantId);

        return response()->json(self::presentDelegation(DB::table('permission_delegations')->where('id', $id)->first()), 201);
    }

    public function revokeDelegation(Request $request, string $delegationId): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $row = DB::table('permission_delegations')->where('tenant_id', $tenantId)->where('id', $delegationId)->first() ?? throw ApiProblem::notFound('Delegation not found');
        if ($row->revoked_at) {
            throw ApiProblem::conflict('Delegation already revoked');
        }
        DB::table('permission_delegations')->where('id', $delegationId)->update(['revoked_at' => now()]);
        app(GrantsService::class)->bump($row->delegate_id, $tenantId);

        return response()->json(['revoked' => true]);
    }

    /** Everything that decides what one person may do here, in one answer. */
    public function review(Request $request, string $userId): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $grants = app(GrantsService::class);
        $resolved = $grants->resolve($userId, $tenantId);
        $now = CarbonImmutable::now();
        $delegators = DB::table('permission_delegations')->where('tenant_id', $tenantId)->where('delegate_id', $userId)->whereNull('revoked_at')
            ->where('starts_at', '<=', $now)->where('ends_at', '>', $now)->pluck('delegator_id')->all();
        $assignments = DB::table('user_roles as ur')->join('roles as r', 'r.id', '=', 'ur.role_id')->where('ur.tenant_id', $tenantId)
            ->whereIn('ur.user_id', [$userId, ...$delegators])->whereNull('r.deleted_at')
            ->where(fn ($q) => $q->whereNull('ur.expires_at')->orWhere('ur.expires_at', '>', $now))->get(['ur.role_id', 'ur.scope_type', 'ur.scope_id']);
        $perms = DB::table('role_permissions')->whereIn('role_id', $assignments->pluck('role_id'))->get()->groupBy('role_id');
        $scoped = [];
        foreach ($assignments as $a) {
            foreach ($perms[$a->role_id] ?? [] as $p) {
                $scoped[] = ['permissionKey' => $p->permission_key, 'scopeType' => $a->scope_type, 'scopeId' => $a->scope_id];
            }
        }

        return response()->json(['userId' => $userId, 'tenantId' => $tenantId, 'roles' => $resolved['roles'], 'effectiveGrants' => $resolved['grants'],
            'effectiveDenies' => $resolved['denies'], 'scopedGrants' => $scoped, 'version' => $resolved['version'],
            'assignments' => $this->assignmentRows($tenantId, $userId, null), 'overrides' => $this->overrideRows($tenantId, $userId)]);
    }

    // ---- helpers ------------------------------------------------------------------------------

    private function createRole(Request $request, string $key, string $name, ?string $description, array $permissions): array
    {
        $this->assertKnown($permissions);
        $tenantId = $this->auth($request)->tenantId;
        if (DB::table('roles')->where('tenant_id', $tenantId)->where('key', $key)->whereNull('deleted_at')->exists()) {
            throw ApiProblem::conflict("A role with key \"{$key}\" already exists");
        }
        $id = (string) Str::uuid();
        DB::transaction(function () use ($id, $tenantId, $key, $name, $description, $permissions) {
            DB::table('roles')->insert(['id' => $id, 'tenant_id' => $tenantId, 'key' => $key, 'name' => $name, 'description' => $description,
                'is_system' => 0, 'created_at' => now(), 'updated_at' => now()]);
            DB::table('role_permissions')->insert(array_map(fn ($k) => ['role_id' => $id, 'permission_key' => $k], array_values(array_unique($permissions))));
        });

        return $this->present(DB::table('roles')->where('id', $id)->first(), $tenantId);
    }

    private function roleOr404(Request $request, string $roleId): object
    {
        return DB::table('roles')->where('id', $roleId)->where('tenant_id', $this->auth($request)->tenantId)->whereNull('deleted_at')->first()
            ?? throw ApiProblem::notFound('Role not found');
    }

    private function assertKnown(array $keys): void
    {
        $known = DB::table('permissions')->whereIn('key', $keys)->pluck('key')->all();
        $unknown = array_values(array_diff($keys, $known));
        if ($unknown) {
            throw ApiProblem::conflict('Unknown permission key(s): '.implode(', ', $unknown));
        }
    }

    /** Template grants may use `*` and `module.*` (authz.service expandWildcards). */
    private function expand(array $patterns): array
    {
        $all = DB::table('permissions')->pluck('key')->all();
        $out = [];
        foreach ($patterns as $p) {
            if ($p === '*') {
                $out = array_merge($out, $all);
            } elseif (str_ends_with($p, '.*')) {
                $prefix = substr($p, 0, -2).'.';
                $out = array_merge($out, array_filter($all, fn ($k) => str_starts_with($k, $prefix)));
            } elseif (in_array($p, $all, true)) {
                $out[] = $p;
            }
        }

        return array_values(array_unique($out));
    }

    /** Snapshot of packages/authz ROLE_TEMPLATES; regenerate it when the catalogue changes. */
    private static function templates(): array
    {
        return json_decode((string) file_get_contents(resource_path('authz/role_templates.json')), true);
    }

    private function assignmentRows(string $tenantId, ?string $userId, ?string $roleId): array
    {
        return DB::table('user_roles as ur')->join('roles as r', 'r.id', '=', 'ur.role_id')->join('users as u', 'u.id', '=', 'ur.user_id')
            ->where('ur.tenant_id', $tenantId)->when($userId, fn ($q, $v) => $q->where('ur.user_id', $v))->when($roleId, fn ($q, $v) => $q->where('ur.role_id', $v))
            ->orderByDesc('ur.created_at')->get(['ur.*', 'r.key as role_key', 'r.name as role_name', 'u.email as user_email', 'u.name as user_name'])
            ->map(fn ($a) => self::presentAssignment($a) + ['role' => ['id' => $a->role_id, 'key' => $a->role_key, 'name' => $a->role_name],
                'user' => ['id' => $a->user_id, 'email' => $a->user_email, 'name' => $a->user_name]])->all();
    }

    private function overrideRows(string $tenantId, ?string $userId): array
    {
        return DB::table('user_permission_overrides')->where('tenant_id', $tenantId)->when($userId, fn ($q, $v) => $q->where('user_id', $v))
            ->orderByDesc('created_at')->get()->map(fn ($o) => self::presentOverride($o))->all();
    }

    private static function presentAssignment(object $a): array
    {
        return ['id' => $a->id, 'tenantId' => $a->tenant_id, 'userId' => $a->user_id, 'roleId' => $a->role_id, 'scopeType' => $a->scope_type,
            'scopeId' => $a->scope_id, 'grantedBy' => $a->granted_by, 'expiresAt' => Iso::from($a->expires_at), 'createdAt' => Iso::from($a->created_at)];
    }

    private static function presentOverride(object $o): array
    {
        return ['id' => $o->id, 'tenantId' => $o->tenant_id, 'userId' => $o->user_id, 'permissionKey' => $o->permission_key, 'effect' => $o->effect,
            'scopeType' => $o->scope_type, 'scopeId' => $o->scope_id, 'reason' => $o->reason, 'grantedBy' => $o->granted_by,
            'expiresAt' => Iso::from($o->expires_at), 'createdAt' => Iso::from($o->created_at)];
    }

    private static function presentDelegation(object $d): array
    {
        return ['id' => $d->id, 'tenantId' => $d->tenant_id, 'delegatorId' => $d->delegator_id, 'delegateId' => $d->delegate_id, 'reason' => $d->reason,
            'startsAt' => Iso::from($d->starts_at), 'endsAt' => Iso::from($d->ends_at), 'revokedAt' => Iso::from($d->revoked_at), 'createdAt' => Iso::from($d->created_at)];
    }
}
