<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The course marketplace (port of modules/marketplace): an institute offers a published course;
 * another asks for a copy, which `akechi:run-imports` makes as a DRAFT course in the importer's
 * own institute (structure and lesson text, never media, enrolments or price).
 */
class MarketplaceController extends Controller
{
    public function listings(Request $request): JsonResponse
    {
        $t = $this->auth($request)->tenantId;
        $rows = DB::table('marketplace_listings')->where(fn ($q) => $q->where('status', 'PUBLISHED')->orWhere('publisher_tenant_id', $t))
            ->orderByRaw('published_at IS NULL')->orderByDesc('published_at')->orderByDesc('created_at')->limit(200)->get();

        return response()->json(['items' => $rows->map(fn ($r) => self::presentListing($r, $t))->all()]);
    }

    public function publish(Request $request): JsonResponse
    {
        foreach (['title', 'summary'] as $k) {
            if (is_string($request->input($k))) {
                $request->merge([$k => trim($request->input($k))]);
            }
        }
        $dto = $request->validate(['courseId' => ['required', 'uuid'], 'title' => ['required', 'string', 'min:3', 'max:160'], 'summary' => ['sometimes', 'nullable', 'string', 'max:500']]);
        $auth = $this->auth($request);
        $course = $this->scoped($request, 'courses')->where('id', $dto['courseId'])->first() ?? throw ApiProblem::notFound('Course not found');
        if ($course->status !== 'PUBLISHED') {
            throw ApiProblem::badRequest('Only a published course can be offered to other institutes');
        }
        $lessonCount = DB::table('lessons as l')->join('units as u', 'u.id', '=', 'l.unit_id')->join('course_modules as m', 'm.id', '=', 'u.module_id')
            ->where('m.course_id', $course->id)->whereNull('l.deleted_at')->count();
        $now = CarbonImmutable::now();
        $where = ['publisher_tenant_id' => $auth->tenantId, 'course_id' => $course->id];
        $values = ['title' => $dto['title'], 'summary' => ($dto['summary'] ?? null) ?: null, 'lesson_count' => $lessonCount, 'status' => 'PUBLISHED',
            'published_at' => $now, 'updated_at' => $now];
        if (DB::table('marketplace_listings')->where($where)->exists()) {
            DB::table('marketplace_listings')->where($where)->update($values);
        } else {
            DB::table('marketplace_listings')->insert($where + $values + ['id' => (string) Str::uuid(),
                'publisher_name' => DB::table('tenants')->where('id', $auth->tenantId)->value('name') ?? 'An institute',
                'level' => $course->level, 'language' => $course->language, 'created_by' => $auth->userId, 'created_at' => $now]);
        }

        return response()->json(self::presentListing(DB::table('marketplace_listings')->where($where)->first(), $auth->tenantId), 201);
    }

    public function withdraw(Request $request, string $id): JsonResponse
    {
        $t = $this->auth($request)->tenantId;
        if (! DB::table('marketplace_listings')->where('id', $id)->where('publisher_tenant_id', $t)->exists()) {
            throw ApiProblem::notFound('Listing not found');
        }
        DB::table('marketplace_listings')->where('id', $id)->update(['status' => 'WITHDRAWN', 'updated_at' => CarbonImmutable::now()]);

        return response()->json(['withdrawn' => true]);
    }

    public function imports(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'marketplace_imports', false)->orderByDesc('created_at')->limit(25)->get();
        $titles = DB::table('marketplace_listings')->whereIn('id', $rows->pluck('listing_id'))->pluck('title', 'id');

        return response()->json(['items' => $rows->map(fn ($r) => self::presentImport($r, $titles[$r->listing_id] ?? 'A course'))->all()]);
    }

    public function requestImport(Request $request, string $id): JsonResponse
    {
        $auth = $this->auth($request);
        $listing = DB::table('marketplace_listings')->where('id', $id)->where('status', 'PUBLISHED')->first() ?? throw ApiProblem::notFound('Listing not found');
        if ($listing->publisher_tenant_id === $auth->tenantId) {
            throw ApiProblem::badRequest('That course is already yours');
        }
        if ($this->scoped($request, 'marketplace_imports', false)->where('listing_id', $id)->whereIn('status', ['PENDING', 'RUNNING'])->exists()) {
            throw ApiProblem::badRequest('That copy is already being made');
        }
        $importId = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('marketplace_imports')->insert(['id' => $importId, 'tenant_id' => $auth->tenantId, 'listing_id' => $id, 'requested_by' => $auth->userId,
            'status' => 'PENDING', 'created_at' => $now, 'updated_at' => $now]);

        return response()->json(self::presentImport(DB::table('marketplace_imports')->where('id', $importId)->first(), $listing->title), 201);
    }

    /** Copy a listed course into the importer's institute as a DRAFT. Returns the new course id. */
    public static function copyCourse(string $listingId, string $tenantId, ?string $actorId): string
    {
        $listing = DB::table('marketplace_listings')->where('id', $listingId)->first() ?? throw new \RuntimeException('That listing no longer exists');
        if ($listing->status !== 'PUBLISHED') {
            throw new \RuntimeException('That listing has been withdrawn');
        }
        $source = DB::table('courses')->where('id', $listing->course_id)->where('tenant_id', $listing->publisher_tenant_id)->whereNull('deleted_at')->first()
            ?? throw new \RuntimeException('The published course is no longer available');
        $slug = null;
        for ($i = 0; $i < 50 && $slug === null; $i++) {
            $candidate = $i === 0 ? $source->slug : "{$source->slug}-".($i + 1);
            if (! DB::table('courses')->where('tenant_id', $tenantId)->where('slug', $candidate)->exists()) {
                $slug = $candidate;
            }
        }
        if ($slug === null) {
            throw new \RuntimeException('Could not find a free slug for the copy');
        }

        return DB::transaction(function () use ($source, $tenantId, $actorId, $slug) {
            $now = CarbonImmutable::now();
            $courseId = (string) Str::uuid();
            DB::table('courses')->insert(['id' => $courseId, 'tenant_id' => $tenantId, 'title' => $source->title, 'slug' => $slug, 'summary' => $source->summary,
                'description' => $source->description, 'level' => $source->level, 'language' => $source->language, 'price_minor' => 0, 'currency' => $source->currency,
                'duration_minutes' => $source->duration_minutes, 'status' => 'DRAFT', 'self_enrolment' => false, 'custom_fields' => '{}', 'created_by' => $actorId,
                'created_at' => $now, 'updated_at' => $now]);
            foreach (DB::table('course_modules')->where('course_id', $source->id)->whereNull('deleted_at')->orderBy('position')->get() as $m) {
                $moduleId = (string) Str::uuid();
                DB::table('course_modules')->insert(['id' => $moduleId, 'tenant_id' => $tenantId, 'course_id' => $courseId, 'title' => $m->title, 'summary' => $m->summary,
                    'position' => $m->position, 'created_at' => $now, 'updated_at' => $now]);
                foreach (DB::table('units')->where('module_id', $m->id)->whereNull('deleted_at')->orderBy('position')->get() as $u) {
                    $unitId = (string) Str::uuid();
                    DB::table('units')->insert(['id' => $unitId, 'tenant_id' => $tenantId, 'module_id' => $moduleId, 'title' => $u->title, 'position' => $u->position,
                        'created_at' => $now, 'updated_at' => $now]);
                    foreach (DB::table('lessons')->where('unit_id', $u->id)->whereNull('deleted_at')->orderBy('position')->get() as $l) {
                        DB::table('lessons')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'unit_id' => $unitId, 'title' => $l->title, 'kind' => $l->kind,
                            'body' => $l->body, 'duration_minutes' => $l->duration_minutes, 'is_preview' => $l->is_preview, 'position' => $l->position,
                            'created_at' => $now, 'updated_at' => $now]);
                    }
                }
            }

            return $courseId;
        });
    }

    private static function presentListing(object $r, string $tenantId): array
    {
        return ['id' => $r->id, 'title' => $r->title, 'summary' => $r->summary, 'publisherName' => $r->publisher_name, 'level' => $r->level,
            'language' => $r->language, 'lessonCount' => (int) $r->lesson_count, 'status' => $r->status, 'publishedAt' => Iso::from($r->published_at),
            'isMine' => $r->publisher_tenant_id === $tenantId];
    }

    private static function presentImport(object $r, string $title): array
    {
        return ['id' => $r->id, 'listingId' => $r->listing_id, 'listingTitle' => $title, 'status' => $r->status, 'courseId' => $r->course_id,
            'error' => $r->error, 'createdAt' => Iso::from($r->created_at), 'finishedAt' => Iso::from($r->finished_at)];
    }
}
