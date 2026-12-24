<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use App\Support\Permission;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Global search and saved searches (modules/search). This port searches the live tables, like
 * NestJS's `SEARCH_DRIVER=postgres`: there is no external engine, so `/search/reindex` has
 * nothing to rebuild. Staff (course.course.view) see every course; a learner only the published
 * courses they are enrolled in. People and batches join the results when the caller may list them.
 */
class SearchController extends Controller
{
    public function search(Request $request): JsonResponse
    {
        [$q, $limit] = $this->query($request, 2, 25, 10, 'Type at least 2 characters');
        $staff = $this->may($request, 'course.course.view');
        $results = [...$this->content($request, $staff, $q, $limit), ...$this->directory($request, $q, $limit)];

        return response()->json(['query' => $q, 'scope' => $staff ? 'staff' : 'learner', 'results' => array_slice($results, 0, $limit)]);
    }

    public function suggest(Request $request): JsonResponse
    {
        [$q, $limit] = $this->query($request, 1, 10, 5, 'Type at least 1 character');
        $staff = $this->may($request, 'course.course.view');
        $fetch = min($limit * 3, 25);
        $seen = [];
        foreach ([...$this->content($request, $staff, $q, $fetch), ...$this->directory($request, $q, $fetch)] as $r) {
            $key = mb_strtolower($r['title']);
            $seen[$key] ??= ['text' => $r['title'], 'type' => $r['type']];
            if (count($seen) >= $limit) {
                break;
            }
        }

        return response()->json(['query' => $q, 'scope' => $staff ? 'staff' : 'learner', 'suggestions' => array_values($seen)]);
    }

    public function reindex(Request $request): JsonResponse
    {
        throw ApiProblem::badRequest('No external search engine is configured (this server searches live data and needs no reindex)');
    }

    /** @return array{0: string, 1: int} */
    private function query(Request $request, int $min, int $maxLimit, int $default, string $tooShort): array
    {
        $q = trim((string) $request->query('q', ''));
        if (mb_strlen($q) < $min || mb_strlen($q) > 100) {
            throw \Illuminate\Validation\ValidationException::withMessages(['q' => mb_strlen($q) < $min ? $tooShort : 'Keep the search under 100 characters']);
        }
        $limit = $request->query('limit', $default);
        if (! is_numeric($limit) || (int) $limit != $limit || $limit < 1 || $limit > $maxLimit) {
            throw \Illuminate\Validation\ValidationException::withMessages(['limit' => "Limit must be between 1 and {$maxLimit}"]);
        }

        return [$q, (int) $limit];
    }

    private function may(Request $request, string $key): bool
    {
        $auth = $this->auth($request);

        return Permission::allows($key, $auth->grants, $auth->denies);
    }

    private static function like(string $q): string
    {
        return '%'.addcslashes($q, '%_\\').'%';
    }

    private function content(Request $request, bool $staff, string $q, int $limit): array
    {
        $t = $this->auth($request)->tenantId;
        $me = $this->auth($request)->userId;
        $like = self::like($q);
        $enrolled = fn ($w, string $courseCol) => $w->where('c.status', 'PUBLISHED')->whereExists(fn ($e) => $e->from('enrollments as en')
            ->whereColumn('en.course_id', $courseCol)->where('en.user_id', $me)->whereNull('en.deleted_at'));

        $courses = DB::table('courses as c')->where('c.tenant_id', $t)->whereNull('c.deleted_at')
            ->where(fn ($w) => $w->where('c.title', 'like', $like)->orWhere('c.summary', 'like', $like))
            ->when(! $staff, fn ($w) => $enrolled($w, 'c.id'))
            ->orderByDesc('c.updated_at')->limit($limit)->get(['c.id', 'c.title', 'c.summary', 'c.status']);
        $lessons = DB::table('lessons as l')->join('units as u', 'u.id', '=', 'l.unit_id')->join('course_modules as m', 'm.id', '=', 'u.module_id')
            ->join('courses as c', 'c.id', '=', 'm.course_id')->where('l.tenant_id', $t)
            ->whereNull('l.deleted_at')->whereNull('u.deleted_at')->whereNull('m.deleted_at')->whereNull('c.deleted_at')
            ->where('l.title', 'like', $like)->when(! $staff, fn ($w) => $enrolled($w, 'c.id'))
            ->orderByDesc('l.updated_at')->limit($limit)
            ->get(['l.id', 'l.title', 'u.title as unit_title', 'm.title as module_title', 'c.id as course_id', 'c.title as course_title', 'c.status']);

        return array_slice([
            ...$courses->map(fn ($c) => ['type' => 'course', 'id' => $c->id, 'title' => $c->title, 'subtitle' => $c->summary, 'courseId' => $c->id, 'courseStatus' => $c->status])->all(),
            ...$lessons->map(fn ($l) => ['type' => 'lesson', 'id' => $l->id, 'title' => $l->title, 'subtitle' => "{$l->course_title} · {$l->module_title} · {$l->unit_title}",
                'courseId' => $l->course_id, 'courseStatus' => $l->status])->all(),
        ], 0, $limit);
    }

    private function directory(Request $request, string $q, int $limit): array
    {
        $t = $this->auth($request)->tenantId;
        $like = self::like($q);
        $out = [];
        if ($this->may($request, 'identity.user.view')) {
            $people = DB::table('user_tenant_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')
                ->where('m.tenant_id', $t)->where('m.status', 'ACTIVE')->whereNull('m.deleted_at')->whereNull('u.deleted_at')
                ->where(fn ($w) => $w->where('u.name', 'like', $like)->orWhere('u.email', 'like', $like))
                ->orderByDesc('m.joined_at')->limit($limit)->get(['u.id', 'u.name', 'u.email']);
            foreach ($people as $p) {
                $out[] = ['type' => 'person', 'id' => $p->id, 'title' => $p->name, 'subtitle' => $p->email, 'courseId' => null, 'courseStatus' => null];
            }
        }
        if ($this->may($request, 'learn.batch.view')) {
            $batches = DB::table('batches as b')->join('courses as c', 'c.id', '=', 'b.course_id')->where('b.tenant_id', $t)->whereNull('b.deleted_at')
                ->where('b.name', 'like', $like)->orderByDesc('b.created_at')->limit($limit)->get(['b.id', 'b.name', 'c.id as course_id', 'c.title', 'c.status']);
            foreach ($batches as $b) {
                $out[] = ['type' => 'batch', 'id' => $b->id, 'title' => $b->name, 'subtitle' => $b->title, 'courseId' => $b->course_id, 'courseStatus' => $b->status];
            }
        }

        return $out;
    }

    // ---- saved searches ----------------------------------------------------------------

    public function saved(Request $request): JsonResponse
    {
        $me = $this->auth($request)->userId;
        $rows = $this->scoped($request, 'saved_searches')->where(fn ($w) => $w->where('user_id', $me)->orWhere('visibility', 'SHARED'))
            ->orderByDesc('created_at')->get();
        $names = DB::table('users')->whereIn('id', $rows->pluck('user_id')->reject(fn ($u) => $u === $me)->unique())->pluck('name', 'id');

        return response()->json($rows->map(fn ($r) => $this->presentSaved($request, $r, $names))->all());
    }

    public function storeSaved(Request $request): JsonResponse
    {
        $dto = $this->savedInput($request, true);
        $me = $this->auth($request)->userId;
        $mine = $this->scoped($request, 'saved_searches')->where('user_id', $me)->get(['id', 'name']);
        if ($mine->count() >= 50) {
            throw ApiProblem::badRequest('You can keep at most 50 saved searches');
        }
        if ($mine->contains(fn ($s) => self::sameName($s->name, $dto['name']))) {
            throw ApiProblem::conflict('You already have a saved search with that name');
        }
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('saved_searches')->insert(['id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'user_id' => $me, 'name' => $dto['name'],
            'query' => $dto['query'], 'visibility' => $dto['visibility'] ?? 'PRIVATE', 'created_at' => $now, 'updated_at' => $now]);

        return response()->json($this->presentSaved($request, $this->scoped($request, 'saved_searches')->where('id', $id)->first(), collect()), 201);
    }

    public function updateSaved(Request $request, string $id): JsonResponse
    {
        $row = $this->ownSaved($request, $id);
        $dto = $this->savedInput($request, false);
        if (! $dto) {
            throw \Illuminate\Validation\ValidationException::withMessages(['body' => 'Nothing to change']);
        }
        if (isset($dto['name']) && $this->scoped($request, 'saved_searches')->where('user_id', $row->user_id)->where('id', '<>', $id)->get(['name'])
            ->contains(fn ($s) => self::sameName($s->name, $dto['name']))) {
            throw ApiProblem::conflict('You already have a saved search with that name');
        }
        $this->scoped($request, 'saved_searches')->where('id', $id)->update($dto + ['updated_at' => CarbonImmutable::now()]);

        return response()->json($this->presentSaved($request, $this->scoped($request, 'saved_searches')->where('id', $id)->first(), collect()));
    }

    public function destroySaved(Request $request, string $id): \Illuminate\Http\Response
    {
        $this->ownSaved($request, $id);
        $this->scoped($request, 'saved_searches')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);

        return response()->noContent(); // @HttpCode(204), the one route NestJS gives no body that way
    }

    private function savedInput(Request $request, bool $creating): array
    {
        foreach (['name', 'query'] as $k) {
            if (is_string($request->input($k))) {
                $request->merge([$k => trim($request->input($k))]);
            }
        }
        $req = $creating ? 'required' : 'sometimes';

        return $request->validate([
            'name' => [$req, 'string', 'min:1', 'max:80'],
            'query' => [$req, 'string', 'min:2', 'max:100'],
            'visibility' => ['sometimes', 'in:PRIVATE,SHARED'],
        ], ['name.required' => 'Give this search a name', 'query.min' => 'Type at least 2 characters']);
    }

    private function ownSaved(Request $request, string $id): object
    {
        $me = $this->auth($request)->userId;
        $row = $this->scoped($request, 'saved_searches')->where('id', $id)->where(fn ($w) => $w->where('user_id', $me)->orWhere('visibility', 'SHARED'))->first();
        if (! $row) {
            throw ApiProblem::notFound('Saved search not found');
        }
        if ($row->user_id !== $me) {
            throw ApiProblem::forbidden('This saved search belongs to someone else');
        }

        return $row;
    }

    private static function sameName(string $a, string $b): bool
    {
        $norm = fn (string $s) => mb_strtolower(preg_replace('/\s+/u', ' ', trim($s)));

        return $norm($a) === $norm($b);
    }

    private function presentSaved(Request $request, object $r, $names): array
    {
        $isMine = $r->user_id === $this->auth($request)->userId;

        return ['id' => $r->id, 'name' => $r->name, 'query' => $r->query, 'visibility' => $r->visibility, 'isMine' => $isMine,
            'ownerName' => $isMine ? null : ($names[$r->user_id] ?? null), 'createdAt' => Iso::from($r->created_at)];
    }
}
