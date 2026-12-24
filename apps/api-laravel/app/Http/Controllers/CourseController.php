<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use App\Support\Slug;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * `/courses` — the course catalogue an institute authors: CRUD, the review/publish lifecycle
 * and published-version snapshots. Port of the NestJS CourseController/CourseService.
 */
class CourseController extends Controller
{
    /** Allowed lifecycle moves (packages/contracts/src/course/lifecycle.ts). */
    private const TRANSITIONS = [
        'submit' => [['DRAFT'], 'IN_REVIEW'],
        'approve' => [['IN_REVIEW'], 'PUBLISHED'],
        'reject' => [['IN_REVIEW'], 'DRAFT'],
        'publish' => [['DRAFT'], 'PUBLISHED'],
        'unpublish' => [['PUBLISHED'], 'DRAFT'],
        'archive' => [['DRAFT', 'IN_REVIEW', 'PUBLISHED'], 'ARCHIVED'],
        'restore' => [['ARCHIVED'], 'DRAFT'],
    ];

    private const LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];

    private const STATUSES = ['DRAFT', 'IN_REVIEW', 'PUBLISHED', 'ARCHIVED'];

    public function index(Request $request): JsonResponse
    {
        $q = $request->validate([
            'status' => ['nullable', 'in:'.implode(',', self::STATUSES)],
            'level' => ['nullable', 'in:'.implode(',', self::LEVELS)],
            'categoryId' => ['nullable', 'uuid'],
            'q' => ['nullable', 'string', 'max:160'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);
        $page = (int) ($q['page'] ?? 1);
        $pageSize = (int) ($q['pageSize'] ?? 20);

        $query = $this->courses($request)
            ->when($q['status'] ?? null, fn ($w, $v) => $w->where('c.status', $v))
            ->when($q['level'] ?? null, fn ($w, $v) => $w->where('c.level', $v))
            ->when($q['categoryId'] ?? null, fn ($w, $v) => $w->where('c.category_id', $v))
            ->when($q['q'] ?? null, function ($w, $v) {
                $like = '%'.addcslashes($v, '%_\\').'%';
                $w->where(fn ($x) => $x->where('c.title', 'like', $like)->orWhere('c.summary', 'like', $like));
            });

        $total = (clone $query)->count();
        $items = $query->orderByDesc('c.updated_at')->offset(($page - 1) * $pageSize)->limit($pageSize)->get();

        return response()->json([
            'items' => $items->map(fn ($c) => self::present($c))->all(),
            'page' => $page,
            'pageSize' => $pageSize,
            'total' => $total,
        ]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return response()->json(self::present($this->course($request, $id)));
    }

    public function store(Request $request): JsonResponse
    {
        $dto = $this->validated($request, creating: true);
        $tenantId = $this->auth($request)->tenantId;
        $this->assertCourseQuota($tenantId);
        $this->assertCategory($request, $dto['categoryId'] ?? null);
        $this->assertEnrolmentPolicy($dto['priceMinor'], $dto['selfEnrolment']);

        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('courses')->insert([
            'id' => $id,
            'tenant_id' => $tenantId,
            'category_id' => $dto['categoryId'] ?? null,
            'title' => $dto['title'],
            'slug' => $this->uniqueSlug($tenantId, $dto['title']),
            'summary' => $dto['summary'] ?? null,
            'description' => $dto['description'] ?? null,
            'level' => $dto['level'],
            'language' => $dto['language'],
            'price_minor' => $dto['priceMinor'],
            'currency' => $dto['currency'],
            'duration_minutes' => $dto['durationMinutes'] ?? null,
            'access_days' => $dto['accessDays'] ?? null,
            'self_enrolment' => $dto['selfEnrolment'],
            'custom_fields' => json_encode((object) ($dto['customFields'] ?? [])),
            'created_by' => $this->auth($request)->userId,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        return response()->json(self::present($this->course($request, $id)), 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $existing = $this->course($request, $id);
        $dto = $this->validated($request, creating: false);
        if (! empty($dto['categoryId'])) {
            $this->assertCategory($request, $dto['categoryId']);
        }
        $this->assertEnrolmentPolicy($dto['priceMinor'] ?? (int) $existing->price_minor, $dto['selfEnrolment'] ?? (bool) $existing->self_enrolment);

        $map = ['title' => 'title', 'summary' => 'summary', 'description' => 'description', 'level' => 'level',
            'language' => 'language', 'priceMinor' => 'price_minor', 'currency' => 'currency',
            'durationMinutes' => 'duration_minutes', 'accessDays' => 'access_days', 'categoryId' => 'category_id',
            'selfEnrolment' => 'self_enrolment'];
        $set = [];
        foreach ($map as $key => $column) {
            if (array_key_exists($key, $dto)) {
                $set[$column] = $dto[$key];
            }
        }
        if (array_key_exists('customFields', $dto)) {
            $set['custom_fields'] = json_encode((object) ($dto['customFields'] ?? []));
        }
        $set['updated_at'] = CarbonImmutable::now();

        DB::transaction(function () use ($request, $id, $set, $dto, $existing) {
            $this->scoped($request, 'courses')->where('id', $id)->update($set + ['version' => DB::raw('version + 1')]);
            // A changed access window moves every live enrolment's expiry with it.
            if (array_key_exists('accessDays', $dto) && ($dto['accessDays'] ?? null) !== $existing->access_days) {
                $days = $dto['accessDays'] ?? null;
                $this->scoped($request, 'enrollments')->where('course_id', $id)->update([
                    'expires_at' => $days === null ? null : DB::raw('DATE_ADD(enrolled_at, INTERVAL '.(int) $days.' DAY)'),
                    'updated_at' => CarbonImmutable::now(),
                ]);
            }
        });

        return response()->json(self::present($this->course($request, $id)));
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $this->course($request, $id);
        $this->scoped($request, 'courses')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);

        return response()->json(null);
    }

    public function transition(Request $request, string $id): JsonResponse
    {
        $action = (string) $request->route('action'); // set per route in routes/api.php
        $course = $this->course($request, $id);
        [$from, $to] = self::TRANSITIONS[$action];
        if (! in_array($course->status, $from, true)) {
            throw ApiProblem::badRequest("Cannot {$action} a course that is {$course->status}");
        }
        $this->scoped($request, 'courses')->where('id', $id)
            ->update(['status' => $to, 'version' => DB::raw('version + 1'), 'updated_at' => CarbonImmutable::now()]);

        // Going live freezes a numbered snapshot of the course and its outline.
        if (in_array($action, ['approve', 'publish'], true)) {
            $this->snapshot($request, $id);
        }

        return response()->json(self::present($this->course($request, $id)));
    }

    public function versions(Request $request, string $id): JsonResponse
    {
        $this->course($request, $id);
        $rows = $this->scoped($request, 'course_versions', false)->where('course_id', $id)->orderByDesc('version_number')->get();

        return response()->json($rows->map(fn ($v) => self::versionSummary($v))->all());
    }

    public function version(Request $request, string $id, int $version): JsonResponse
    {
        $this->course($request, $id);
        $row = $this->scoped($request, 'course_versions', false)->where('course_id', $id)->where('version_number', $version)->first();
        if (! $row) {
            throw ApiProblem::notFound('Version not found');
        }

        return response()->json(self::versionSummary($row) + ['snapshot' => json_decode($row->snapshot)]);
    }

    // ---- phase 4c: duplicate, version diff and restore --------------------------------------

    /** Course-wide completion, per lesson (learn/analytics.service). Staff only via learn.enrollment.view. */
    public function analytics(Request $request, string $courseId): JsonResponse
    {
        $course = $this->course($request, $courseId);
        $t = $this->auth($request)->tenantId;
        // Like the NestJS query, only the lesson's own deletedAt is checked: deleting a module or
        // unit soft-deletes its lessons too.
        $lessons = DB::table('lessons as l')->join('units as u', 'u.id', '=', 'l.unit_id')->join('course_modules as m', 'm.id', '=', 'u.module_id')
            ->where('l.tenant_id', $t)->where('m.course_id', $courseId)->whereNull('l.deleted_at')
            ->orderBy('m.position')->orderBy('u.position')->orderBy('l.position')
            ->get(['l.id', 'l.title', 'm.title as module_title', 'u.title as unit_title']);
        $live = DB::table('enrollments')->where('tenant_id', $t)->where('course_id', $courseId)->whereNull('deleted_at');
        $done = DB::table('lesson_progress as p')->join('enrollments as e', 'e.id', '=', 'p.enrollment_id')
            ->where('p.tenant_id', $t)->where('p.status', 'COMPLETED')->whereNull('e.deleted_at')->whereIn('p.lesson_id', $lessons->pluck('id'))
            ->groupBy('p.lesson_id')->selectRaw('p.lesson_id, count(*) n')->pluck('n', 'lesson_id');

        return response()->json([
            'courseId' => $course->id,
            'courseTitle' => $course->title,
            'totalEnrolled' => (clone $live)->count(),
            'completedCount' => (clone $live)->where('status', 'COMPLETED')->count(),
            'lessonCount' => $lessons->count(),
            'lessons' => $lessons->map(fn ($l) => ['lessonId' => $l->id, 'title' => $l->title, 'moduleTitle' => $l->module_title,
                'unitTitle' => $l->unit_title, 'completedCount' => (int) ($done[$l->id] ?? 0)])->all(),
        ]);
    }

    /** Deep-copy a course's live outline into a new draft "Copy of …" (course-duplication.service). */
    public function duplicate(Request $request, string $id): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $this->assertCourseQuota($tenantId);
        $source = $this->course($request, $id);
        $tree = StructureController::tree($request, $id, $tenantId);
        $copyId = (string) Str::uuid();
        $title = "Copy of {$source->title}";
        DB::transaction(function () use ($request, $source, $tree, $copyId, $title, $tenantId) {
            $now = CarbonImmutable::now();
            DB::table('courses')->insert([
                'id' => $copyId, 'tenant_id' => $tenantId, 'category_id' => $source->category_id, 'title' => $title,
                'slug' => $this->uniqueSlug($tenantId, $title), 'summary' => $source->summary, 'description' => $source->description,
                'level' => $source->level, 'language' => $source->language, 'price_minor' => $source->price_minor,
                'currency' => $source->currency, 'duration_minutes' => $source->duration_minutes, 'access_days' => $source->access_days,
                'custom_fields' => '{}', 'created_by' => $this->auth($request)->userId, 'created_at' => $now, 'updated_at' => $now,
            ]);
            // NestJS copies the outline without lesson bodies (the duplicate is a fresh draft).
            $this->insertOutline($tenantId, $copyId, array_map(fn ($m) => $m + ['units' => array_map(
                fn ($u) => $u + ['lessons' => array_map(fn ($l) => $l + ['body' => null], $u['lessons'])], $m['units'])], $tree));
        });

        return response()->json(self::present($this->course($request, $copyId)), 201);
    }

    public function versionDiff(Request $request, string $id, int $version, int $against): JsonResponse
    {
        $this->course($request, $id);
        $snap = fn (int $n) => $this->scoped($request, 'course_versions', false)->where('course_id', $id)->where('version_number', $n)->value('snapshot');
        [$a, $b] = [$snap($version), $snap($against)];
        if (! $a || ! $b) {
            throw ApiProblem::notFound('Version not found');
        }

        return response()->json(self::diffVersions(json_decode($a, true), json_decode($b, true), $version, $against));
    }

    /** Put a draft course back to a past version: settings, and the outline rebuilt (course-version.service). */
    public function restoreVersion(Request $request, string $id, int $version): JsonResponse
    {
        $course = $this->course($request, $id);
        if ($course->status !== 'DRAFT') {
            throw ApiProblem::conflict('Only a draft course can be restored to a past version. Move it to draft first.');
        }
        $row = $this->scoped($request, 'course_versions', false)->where('course_id', $id)->where('version_number', $version)->value('snapshot');
        if (! $row) {
            throw ApiProblem::notFound('Version not found');
        }
        $snapshot = json_decode($row, true);
        $c = $snapshot['course'];
        $tenantId = $this->auth($request)->tenantId;
        // A category deleted since the snapshot is dropped rather than resurrected.
        $categoryId = $c['categoryId'] && $this->scoped($request, 'categories')->where('id', $c['categoryId'])->exists() ? $c['categoryId'] : null;
        DB::transaction(function () use ($request, $id, $c, $categoryId, $snapshot, $tenantId) {
            $now = CarbonImmutable::now();
            $this->scoped($request, 'courses')->where('id', $id)->update([
                'title' => $c['title'], 'summary' => $c['summary'], 'description' => $c['description'], 'level' => $c['level'],
                'language' => $c['language'], 'price_minor' => (int) $c['priceMinor'], 'currency' => $c['currency'],
                'duration_minutes' => $c['durationMinutes'], 'category_id' => $categoryId,
                'custom_fields' => json_encode((object) ($c['customFields'] ?? []), JSON_UNESCAPED_UNICODE),
                'version' => DB::raw('version + 1'), 'updated_at' => $now,
            ]);
            $moduleIds = $this->scoped($request, 'course_modules')->where('course_id', $id)->pluck('id');
            $unitIds = $this->scoped($request, 'units')->whereIn('module_id', $moduleIds)->pluck('id');
            $this->scoped($request, 'lessons')->whereIn('unit_id', $unitIds)->update(['deleted_at' => $now]);
            $this->scoped($request, 'units')->whereIn('id', $unitIds)->update(['deleted_at' => $now]);
            $this->scoped($request, 'course_modules')->whereIn('id', $moduleIds)->update(['deleted_at' => $now]);
            $this->insertOutline($tenantId, $id, $snapshot['modules'] ?? []);
        });

        return response()->json(self::present($this->course($request, $id)), 201);
    }

    /** @param list<array<string, mixed>> $modules  snapshot- or tree-shaped modules */
    private function insertOutline(string $tenantId, string $courseId, array $modules): void
    {
        $now = CarbonImmutable::now();
        foreach ($modules as $m) {
            $moduleId = (string) Str::uuid();
            DB::table('course_modules')->insert(['id' => $moduleId, 'tenant_id' => $tenantId, 'course_id' => $courseId, 'title' => $m['title'],
                'summary' => $m['summary'] ?? null, 'position' => $m['position'], 'created_at' => $now, 'updated_at' => $now]);
            foreach ($m['units'] as $u) {
                $unitId = (string) Str::uuid();
                DB::table('units')->insert(['id' => $unitId, 'tenant_id' => $tenantId, 'module_id' => $moduleId, 'title' => $u['title'],
                    'position' => $u['position'], 'created_at' => $now, 'updated_at' => $now]);
                foreach ($u['lessons'] as $l) {
                    DB::table('lessons')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'unit_id' => $unitId, 'title' => $l['title'],
                        'kind' => $l['kind'], 'content_ref' => $l['contentRef'], 'body' => $l['body'] ?? null, 'duration_minutes' => $l['durationMinutes'],
                        'is_preview' => (bool) $l['isPreview'], 'position' => $l['position'], 'created_at' => $now, 'updated_at' => $now]);
                }
            }
        }
    }

    /** Port of diffCourseVersions (packages/contracts/src/course/version.schema.ts). */
    public static function diffVersions(array $from, array $to, int $fromVersion, int $toVersion): array
    {
        $str = fn ($v) => $v === null ? null : (is_bool($v) ? ($v ? 'true' : 'false') : (string) $v);
        $quote = fn (?string $v) => $v === null ? '∅' : "“{$v}”";
        $value = fn ($v) => $v === null ? null : (is_string($v) ? $v : (is_bool($v) ? ($v ? 'true' : 'false') : (is_int($v) || is_float($v) ? (string) $v : json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES))));
        $meta = [];
        foreach (['title', 'slug', 'summary', 'description', 'level', 'language', 'priceMinor', 'currency', 'durationMinutes', 'categoryId'] as $f) {
            [$a, $b] = [$str($from['course'][$f] ?? null), $str($to['course'][$f] ?? null)];
            if ($a !== $b) {
                $meta[] = ['field' => $f, 'from' => $a, 'to' => $b];
            }
        }
        $ca = (array) ($from['course']['customFields'] ?? []);
        $cb = (array) ($to['course']['customFields'] ?? []);
        $keys = array_unique([...array_keys($ca), ...array_keys($cb)]);
        sort($keys, SORT_STRING);
        foreach ($keys as $k) {
            [$a, $b] = [$value($ca[$k] ?? null), $value($cb[$k] ?? null)];
            if ($a !== $b) {
                $meta[] = ['field' => (string) $k, 'from' => $a, 'to' => $b];
            }
        }

        $out = [];
        $align = function (array $a, array $b, string $label, string $prefix, callable $modified) use (&$out, $quote) {
            for ($i = 0, $n = max(count($a), count($b)); $i < $n; $i++) {
                [$l, $r] = [$a[$i] ?? null, $b[$i] ?? null];
                $path = ($prefix === '' ? '' : "{$prefix} › ")."{$label} ".$quote(($r ?? $l)['title']);
                if ($l && ! $r) {
                    $out[] = ['path' => $path, 'change' => 'removed', 'detail' => ''];
                } elseif (! $l && $r) {
                    $out[] = ['path' => $path, 'change' => 'added', 'detail' => ''];
                } else {
                    $modified($l, $r, $path);
                }
            }
        };
        $lessons = function ($l, $r, $path) use (&$out, $quote) {
            $bits = [];
            if ($l['title'] !== $r['title']) {
                $bits[] = "title: {$quote($l['title'])} → {$quote($r['title'])}";
            }
            if ($l['kind'] !== $r['kind']) {
                $bits[] = "kind: {$l['kind']} → {$r['kind']}";
            }
            if (($l['contentRef'] ?? null) !== ($r['contentRef'] ?? null)) {
                $bits[] = 'content reference changed';
            }
            [$lb, $rb] = [$l['body'] ?? null, $r['body'] ?? null];
            if ($lb !== $rb) {
                $bits[] = $lb === null ? 'reading added' : ($rb === null ? 'reading removed' : 'reading edited');
            }
            if (($l['durationMinutes'] ?? null) !== ($r['durationMinutes'] ?? null)) {
                $bits[] = 'duration: '.($l['durationMinutes'] ?? '∅').' → '.($r['durationMinutes'] ?? '∅');
            }
            if ((bool) $l['isPreview'] !== (bool) $r['isPreview']) {
                $bits[] = 'preview: '.($l['isPreview'] ? 'true' : 'false').' → '.($r['isPreview'] ? 'true' : 'false');
            }
            if ($bits) {
                $out[] = ['path' => $path, 'change' => 'modified', 'detail' => implode('; ', $bits)];
            }
        };
        $align($from['modules'] ?? [], $to['modules'] ?? [], 'Module', '', function ($l, $r, $path) use (&$out, $quote, $align, $lessons) {
            $bits = [];
            if ($l['title'] !== $r['title']) {
                $bits[] = "title: {$quote($l['title'])} → {$quote($r['title'])}";
            }
            if (($l['summary'] ?? null) !== ($r['summary'] ?? null)) {
                $bits[] = 'summary changed';
            }
            if ($bits) {
                $out[] = ['path' => $path, 'change' => 'modified', 'detail' => implode('; ', $bits)];
            }
            $align($l['units'], $r['units'], 'Unit', $path, function ($lu, $ru, $upath) use (&$out, $quote, $align, $lessons) {
                if ($lu['title'] !== $ru['title']) {
                    $out[] = ['path' => $upath, 'change' => 'modified', 'detail' => "title: {$quote($lu['title'])} → {$quote($ru['title'])}"];
                }
                $align($lu['lessons'], $ru['lessons'], 'Lesson', $upath, $lessons);
            });
        });

        return ['fromVersion' => $fromVersion, 'toVersion' => $toVersion, 'metadata' => $meta, 'outline' => $out, 'identical' => ! $meta && ! $out];
    }

    // ---- helpers ------------------------------------------------------------------------

    private function courses(Request $request)
    {
        return DB::table('courses as c')
            ->leftJoin('categories as cat', 'cat.id', '=', 'c.category_id')
            ->where('c.tenant_id', $this->auth($request)->tenantId)
            ->whereNull('c.deleted_at')
            ->select('c.*', 'cat.name as category_name');
    }

    private function course(Request $request, string $id): object
    {
        $course = $this->courses($request)->where('c.id', $id)->first();
        if (! $course) {
            throw ApiProblem::notFound('Course not found');
        }

        return $course;
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, bool $creating): array
    {
        $req = $creating ? 'required' : 'sometimes';
        $dto = $request->validate([
            'title' => [$req, 'string', 'min:3', 'max:160'],
            'summary' => ['sometimes', 'nullable', 'string', 'max:280'],
            'description' => ['sometimes', 'nullable', 'string', 'max:20000'],
            'level' => ['sometimes', 'in:'.implode(',', self::LEVELS)],
            'language' => ['sometimes', 'string', 'min:2', 'max:10'],
            'priceMinor' => ['sometimes', 'integer', 'min:0'],
            'currency' => ['sometimes', 'string', 'size:3'],
            'durationMinutes' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:100000'],
            'accessDays' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:3650'],
            'categoryId' => ['sometimes', 'nullable', 'uuid'],
            'selfEnrolment' => ['sometimes', 'boolean'],
            'customFields' => ['sometimes', 'array'],
        ], [
            'title.min' => 'Give the course a title of at least 3 characters',
            'accessDays.min' => 'Access must last at least 1 day — leave it empty for no limit',
            'accessDays.max' => 'Access can last at most 3650 days',
        ]);

        return $creating
            ? $dto + ['level' => 'BEGINNER', 'language' => 'en', 'priceMinor' => 0, 'currency' => 'INR', 'selfEnrolment' => false]
            : $dto;
    }

    private function assertCategory(Request $request, ?string $categoryId): void
    {
        if ($categoryId && ! $this->scoped($request, 'categories')->where('id', $categoryId)->exists()) {
            throw ApiProblem::badRequest('Category not found');
        }
    }

    private function assertEnrolmentPolicy(int $priceMinor, bool $selfEnrolment): void
    {
        if ($selfEnrolment && $priceMinor > 0) {
            throw ApiProblem::badRequest('A paid course cannot be open for self-enrolment yet — set the price to 0 or enrol learners yourself');
        }
    }

    private function assertCourseQuota(string $tenantId): void
    {
        $plan = DB::table('tenants as t')->join('plans as p', 'p.key', '=', 't.plan_key')->where('t.id', $tenantId)->first(['p.name', 'p.max_courses']);
        if (! $plan || $plan->max_courses === null) {
            return;
        }
        $used = DB::table('courses')->where('tenant_id', $tenantId)->whereNull('deleted_at')->count();
        if ($used >= $plan->max_courses) {
            throw ApiProblem::forbidden("Your {$plan->name} plan allows {$plan->max_courses} courses. You are using {$used}. Upgrade the plan to add more.");
        }
    }

    private function uniqueSlug(string $tenantId, string $title): string
    {
        $base = Slug::make($title) ?: 'course';
        $candidate = $base;
        // Soft-deleted rows still hold their slug under the (tenant, slug) unique key.
        for ($n = 2; DB::table('courses')->where('tenant_id', $tenantId)->where('slug', $candidate)->exists(); $n++) {
            $candidate = "{$base}-{$n}";
        }

        return $candidate;
    }

    private function snapshot(Request $request, string $courseId): void
    {
        $course = $this->course($request, $courseId);
        $tree = StructureController::tree($request, $courseId, $this->auth($request)->tenantId, withBody: true);
        $snapshot = [
            'course' => [
                'title' => $course->title, 'slug' => $course->slug, 'summary' => $course->summary,
                'description' => $course->description, 'level' => $course->level, 'language' => $course->language,
                'priceMinor' => (int) $course->price_minor, 'currency' => trim($course->currency),
                'durationMinutes' => $course->duration_minutes === null ? null : (int) $course->duration_minutes,
                'categoryId' => $course->category_id, 'customFields' => json_decode($course->custom_fields ?? '{}') ?: new \stdClass,
            ],
            'modules' => array_map(fn ($m) => [
                'title' => $m['title'], 'summary' => $m['summary'], 'position' => $m['position'],
                'units' => array_map(fn ($u) => [
                    'title' => $u['title'], 'position' => $u['position'],
                    'lessons' => array_map(fn ($l) => [
                        'title' => $l['title'], 'kind' => $l['kind'], 'contentRef' => $l['contentRef'], 'body' => $l['body'],
                        'durationMinutes' => $l['durationMinutes'], 'isPreview' => $l['isPreview'], 'position' => $l['position'],
                    ], $u['lessons']),
                ], $m['units']),
            ], $tree),
        ];
        $units = array_sum(array_map(fn ($m) => count($m['units']), $tree));
        $lessons = array_sum(array_map(fn ($m) => array_sum(array_map(fn ($u) => count($u['lessons']), $m['units'])), $tree));

        DB::transaction(function () use ($request, $courseId, $snapshot, $tree, $units, $lessons) {
            $next = (int) DB::table('course_versions')->where('course_id', $courseId)->lockForUpdate()->max('version_number') + 1;
            DB::table('course_versions')->insert([
                'id' => (string) Str::uuid(),
                'tenant_id' => $this->auth($request)->tenantId,
                'course_id' => $courseId,
                'version_number' => $next,
                'snapshot' => json_encode($snapshot, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                'module_count' => count($tree),
                'unit_count' => $units,
                'lesson_count' => $lessons,
                'created_by' => $this->auth($request)->userId,
                'created_at' => CarbonImmutable::now(),
            ]);
        });
    }

    /** @return array<string, mixed> */
    public static function present(object $c): array
    {
        return [
            'id' => $c->id,
            'title' => $c->title,
            'slug' => $c->slug,
            'summary' => $c->summary,
            'description' => $c->description,
            'level' => $c->level,
            'language' => $c->language,
            'status' => $c->status,
            'priceMinor' => (int) $c->price_minor,
            'currency' => trim($c->currency),
            'durationMinutes' => $c->duration_minutes === null ? null : (int) $c->duration_minutes,
            'accessDays' => $c->access_days === null ? null : (int) $c->access_days,
            'categoryId' => $c->category_id,
            'categoryName' => $c->category_name ?? null,
            'selfEnrolment' => (bool) $c->self_enrolment,
            'customFields' => json_decode($c->custom_fields ?? '{}') ?: new \stdClass,
            'createdAt' => Iso::from($c->created_at),
            'updatedAt' => Iso::from($c->updated_at),
        ];
    }

    /** @return array<string, mixed> */
    private static function versionSummary(object $v): array
    {
        return [
            'id' => $v->id,
            'versionNumber' => (int) $v->version_number,
            'moduleCount' => (int) $v->module_count,
            'unitCount' => (int) $v->unit_count,
            'lessonCount' => (int) $v->lesson_count,
            'createdAt' => Iso::from($v->created_at),
            'createdBy' => $v->created_by,
        ];
    }
}
