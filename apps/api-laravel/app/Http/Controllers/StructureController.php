<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * A course's outline: modules → units → lessons, each ordered by `position` (0-based, append =
 * count of live siblings). Deletes are soft and cascade down the tree. Port of the NestJS
 * StructureController/StructureService.
 */
class StructureController extends Controller
{
    private const KINDS = 'VIDEO,TEXT,QUIZ,ASSIGNMENT,LIVE,FILE';

    /**
     * The live outline of a course, as arrays (shared with CourseController's version snapshot).
     *
     * @return list<array<string, mixed>>
     */
    public static function tree(Request $request, string $courseId, string $tenantId, bool $withBody = false): array
    {
        $modules = DB::table('course_modules')->where('tenant_id', $tenantId)->where('course_id', $courseId)
            ->whereNull('deleted_at')->orderBy('position')->get();
        $units = DB::table('units')->where('tenant_id', $tenantId)->whereIn('module_id', $modules->pluck('id'))
            ->whereNull('deleted_at')->orderBy('position')->get()->groupBy('module_id');
        $lessons = DB::table('lessons')->where('tenant_id', $tenantId)
            ->whereIn('unit_id', $units->flatten()->pluck('id'))->whereNull('deleted_at')->orderBy('position')->get()->groupBy('unit_id');

        return $modules->map(fn ($m) => [
            'id' => $m->id,
            'courseId' => $m->course_id,
            'title' => $m->title,
            'summary' => $m->summary,
            'position' => (int) $m->position,
            'units' => ($units[$m->id] ?? collect())->map(fn ($u) => [
                'id' => $u->id,
                'moduleId' => $u->module_id,
                'title' => $u->title,
                'position' => (int) $u->position,
                'lessons' => ($lessons[$u->id] ?? collect())->map(fn ($l) => self::lesson($l) + ($withBody ? ['body' => $l->body] : []))->values()->all(),
            ])->values()->all(),
        ])->values()->all();
    }

    public function show(Request $request, string $courseId): JsonResponse
    {
        $this->findOr404($request, 'courses', $courseId, 'Course not found');

        return response()->json(['courseId' => $courseId, 'modules' => self::tree($request, $courseId, $this->auth($request)->tenantId)]);
    }

    // ---- modules ----

    public function createModule(Request $request, string $courseId): JsonResponse
    {
        $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $dto = $request->validate(['title' => ['required', 'string', 'min:1', 'max:160'], 'summary' => ['nullable', 'string', 'max:500']]);
        $id = $this->insert($request, 'course_modules', [
            'course_id' => $courseId, 'title' => $dto['title'], 'summary' => $dto['summary'] ?? null,
            'position' => $this->scoped($request, 'course_modules')->where('course_id', $courseId)->count(),
        ]);

        return response()->json($this->presentModule($request, $id), 201);
    }

    public function updateModule(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'course_modules', $id, 'Module not found');
        $dto = $request->validate(['title' => ['sometimes', 'string', 'min:1', 'max:160'], 'summary' => ['sometimes', 'nullable', 'string', 'max:500']]);
        $this->touch($request, 'course_modules', $id, $dto);

        return response()->json($this->presentModule($request, $id));
    }

    public function deleteModule(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'course_modules', $id, 'Module not found');
        DB::transaction(function () use ($request, $id) {
            $now = CarbonImmutable::now();
            $unitIds = $this->scoped($request, 'units')->where('module_id', $id)->pluck('id');
            $this->scoped($request, 'lessons')->whereIn('unit_id', $unitIds)->update(['deleted_at' => $now]);
            $this->scoped($request, 'units')->where('module_id', $id)->update(['deleted_at' => $now]);
            $this->scoped($request, 'course_modules')->where('id', $id)->update(['deleted_at' => $now]);
        });

        return response()->json(null);
    }

    public function reorderModules(Request $request, string $courseId): JsonResponse
    {
        $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $this->reorder($request, 'course_modules', 'course_id', $courseId);

        return response()->json(['courseId' => $courseId, 'modules' => self::tree($request, $courseId, $this->auth($request)->tenantId)]);
    }

    // ---- units ----

    public function createUnit(Request $request, string $moduleId): JsonResponse
    {
        $this->findOr404($request, 'course_modules', $moduleId, 'Module not found');
        $dto = $request->validate(['title' => ['required', 'string', 'min:1', 'max:160']]);
        $id = $this->insert($request, 'units', [
            'module_id' => $moduleId, 'title' => $dto['title'],
            'position' => $this->scoped($request, 'units')->where('module_id', $moduleId)->count(),
        ]);

        return response()->json($this->presentUnit($request, $id), 201);
    }

    public function updateUnit(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'units', $id, 'Unit not found');
        $this->touch($request, 'units', $id, $request->validate(['title' => ['sometimes', 'string', 'min:1', 'max:160']]));

        return response()->json($this->presentUnit($request, $id));
    }

    public function deleteUnit(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'units', $id, 'Unit not found');
        DB::transaction(function () use ($request, $id) {
            $now = CarbonImmutable::now();
            $this->scoped($request, 'lessons')->where('unit_id', $id)->update(['deleted_at' => $now]);
            $this->scoped($request, 'units')->where('id', $id)->update(['deleted_at' => $now]);
        });

        return response()->json(null);
    }

    public function reorderUnits(Request $request, string $moduleId): JsonResponse
    {
        $this->findOr404($request, 'course_modules', $moduleId, 'Module not found');
        $this->reorder($request, 'units', 'module_id', $moduleId);

        return response()->json($this->presentModule($request, $moduleId));
    }

    // ---- lessons ----

    public function createLesson(Request $request, string $unitId): JsonResponse
    {
        $this->findOr404($request, 'units', $unitId, 'Unit not found');
        $dto = $request->validate($this->lessonRules(creating: true));
        $id = $this->insert($request, 'lessons', [
            'unit_id' => $unitId,
            'title' => $dto['title'],
            'kind' => $dto['kind'] ?? 'TEXT',
            'content_ref' => $dto['contentRef'] ?? null,
            'duration_minutes' => $dto['durationMinutes'] ?? null,
            'is_preview' => $dto['isPreview'] ?? false,
            'position' => $this->scoped($request, 'lessons')->where('unit_id', $unitId)->count(),
        ]);

        return response()->json(self::lesson($this->findOr404($request, 'lessons', $id, 'Lesson not found')), 201);
    }

    public function updateLesson(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'lessons', $id, 'Lesson not found');
        $dto = $request->validate($this->lessonRules(creating: false));
        $this->touch($request, 'lessons', $id, $this->columns($dto, [
            'title' => 'title', 'kind' => 'kind', 'contentRef' => 'content_ref', 'durationMinutes' => 'duration_minutes', 'isPreview' => 'is_preview',
        ]));

        return response()->json(self::lesson($this->findOr404($request, 'lessons', $id, 'Lesson not found')));
    }

    public function deleteLesson(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'lessons', $id, 'Lesson not found');
        $this->scoped($request, 'lessons')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);

        return response()->json(null);
    }

    public function reorderLessons(Request $request, string $unitId): JsonResponse
    {
        $this->findOr404($request, 'units', $unitId, 'Unit not found');
        $this->reorder($request, 'lessons', 'unit_id', $unitId);

        return response()->json($this->presentUnit($request, $unitId));
    }

    public function lessonContent(Request $request, string $id): JsonResponse
    {
        $lesson = $this->findOr404($request, 'lessons', $id, 'Lesson not found');

        return response()->json(['lessonId' => $lesson->id, 'body' => $lesson->body]);
    }

    public function updateLessonContent(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'lessons', $id, 'Lesson not found');
        $dto = $request->validate(['body' => ['present', 'nullable', 'string', 'max:50000']]);
        $this->touch($request, 'lessons', $id, ['body' => $dto['body']]);

        return response()->json(['lessonId' => $id, 'body' => $dto['body']]);
    }

    /** Append a whole outline (e.g. from the AI course builder) after the existing modules. */
    public function applyOutline(Request $request, string $courseId): JsonResponse
    {
        $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $dto = $request->validate([
            'outline.modules' => ['required', 'array', 'min:1', 'max:20'],
            'outline.modules.*.title' => ['required', 'string', 'min:1', 'max:160'],
            'outline.modules.*.units' => ['present', 'array', 'max:20'],
            'outline.modules.*.units.*.title' => ['required', 'string', 'min:1', 'max:160'],
            'outline.modules.*.units.*.lessons' => ['present', 'array', 'max:30'],
            'outline.modules.*.units.*.lessons.*.title' => ['required', 'string', 'min:1', 'max:160'],
            'outline.modules.*.units.*.lessons.*.kind' => ['required', 'in:'.self::KINDS],
        ]);

        DB::transaction(function () use ($request, $courseId, $dto) {
            $position = $this->scoped($request, 'course_modules')->where('course_id', $courseId)->count();
            foreach ($dto['outline']['modules'] as $module) {
                $moduleId = $this->insert($request, 'course_modules', ['course_id' => $courseId, 'title' => $module['title'], 'position' => $position++]);
                foreach ($module['units'] as $u => $unit) {
                    $unitId = $this->insert($request, 'units', ['module_id' => $moduleId, 'title' => $unit['title'], 'position' => $u]);
                    foreach ($unit['lessons'] as $l => $lesson) {
                        $this->insert($request, 'lessons', ['unit_id' => $unitId, 'title' => $lesson['title'], 'kind' => $lesson['kind'], 'position' => $l]);
                    }
                }
            }
        });

        return response()->json(['courseId' => $courseId, 'modules' => self::tree($request, $courseId, $this->auth($request)->tenantId)]);
    }

    // ---- helpers ----

    /** @return array<string, list<string>> */
    private function lessonRules(bool $creating): array
    {
        return [
            'title' => [$creating ? 'required' : 'sometimes', 'string', 'min:1', 'max:160'],
            'kind' => ['sometimes', 'in:'.self::KINDS],
            'contentRef' => ['sometimes', 'nullable', 'string', 'max:512'],
            'durationMinutes' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:100000'],
            'isPreview' => ['sometimes', 'boolean'],
        ];
    }

    /** @param array<string, string> $map */
    private function columns(array $dto, array $map): array
    {
        $out = [];
        foreach ($map as $key => $column) {
            if (array_key_exists($key, $dto)) {
                $out[$column] = $dto[$key];
            }
        }

        return $out;
    }

    private function insert(Request $request, string $table, array $values): string
    {
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table($table)->insert(['id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'created_at' => $now, 'updated_at' => $now] + $values);

        return $id;
    }

    private function touch(Request $request, string $table, string $id, array $values): void
    {
        $this->scoped($request, $table)->where('id', $id)->update($values + ['updated_at' => CarbonImmutable::now()]);
    }

    /** The body must list exactly the current live children, once each; their index becomes the position. */
    private function reorder(Request $request, string $table, string $parentColumn, string $parentId): void
    {
        $dto = $request->validate(['orderedIds' => ['required', 'array', 'min:1'], 'orderedIds.*' => ['uuid']]);
        $current = $this->scoped($request, $table)->where($parentColumn, $parentId)->pluck('id')->all();
        $given = $dto['orderedIds'];
        if (count($given) !== count(array_unique($given)) || count($given) !== count($current) || array_diff($given, $current)) {
            throw ApiProblem::badRequest('Reorder must list exactly the current children, once each');
        }
        DB::transaction(function () use ($request, $table, $given) {
            foreach ($given as $position => $id) {
                $this->scoped($request, $table)->where('id', $id)->update(['position' => $position, 'updated_at' => CarbonImmutable::now()]);
            }
        });
    }

    private function presentModule(Request $request, string $id): array
    {
        $m = $this->findOr404($request, 'course_modules', $id, 'Module not found');
        foreach (self::tree($request, $m->course_id, $this->auth($request)->tenantId) as $module) {
            if ($module['id'] === $id) {
                return $module;
            }
        }

        return [];
    }

    private function presentUnit(Request $request, string $id): array
    {
        $u = $this->findOr404($request, 'units', $id, 'Unit not found');

        return [
            'id' => $u->id,
            'moduleId' => $u->module_id,
            'title' => $u->title,
            'position' => (int) $u->position,
            'lessons' => $this->scoped($request, 'lessons')->where('unit_id', $id)->orderBy('position')->get()->map(fn ($l) => self::lesson($l))->all(),
        ];
    }

    /** @return array<string, mixed> */
    public static function lesson(object $l): array
    {
        return [
            'id' => $l->id,
            'unitId' => $l->unit_id,
            'title' => $l->title,
            'kind' => $l->kind,
            'contentRef' => $l->content_ref,
            'durationMinutes' => $l->duration_minutes === null ? null : (int) $l->duration_minutes,
            'isPreview' => (bool) $l->is_preview,
            'position' => (int) $l->position,
        ];
    }
}
