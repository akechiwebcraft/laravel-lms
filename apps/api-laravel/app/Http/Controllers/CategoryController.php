<?php

namespace App\Http\Controllers;

use App\Support\Slug;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** `/categories` — how an institute groups its courses. */
class CategoryController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'categories')->orderBy('position')->orderBy('name')->get();

        return response()->json($rows->map(fn ($c) => $this->present($request, $c))->all());
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return response()->json($this->present($request, $this->findOr404($request, 'categories', $id, 'Category not found')));
    }

    public function store(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'name' => ['required', 'string', 'min:1', 'max:120'],
            'description' => ['nullable', 'string', 'max:500'],
        ], ['name.required' => 'Give the category a name', 'name.min' => 'Give the category a name']);
        $tenantId = $this->auth($request)->tenantId;

        $base = Slug::make($dto['name']) ?: 'category';
        $slug = $base;
        for ($n = 2; DB::table('categories')->where('tenant_id', $tenantId)->where('slug', $slug)->exists(); $n++) {
            $slug = "{$base}-{$n}";
        }
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('categories')->insert([
            'id' => $id, 'tenant_id' => $tenantId, 'name' => $dto['name'], 'slug' => $slug,
            'description' => $dto['description'] ?? null,
            'position' => $this->scoped($request, 'categories')->count(),
            'created_at' => $now, 'updated_at' => $now,
        ]);

        return response()->json($this->present($request, $this->findOr404($request, 'categories', $id, 'Category not found')), 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'categories', $id, 'Category not found');
        $dto = $request->validate([
            'name' => ['sometimes', 'string', 'min:1', 'max:120'],
            'description' => ['sometimes', 'nullable', 'string', 'max:500'],
        ]);
        $this->scoped($request, 'categories')->where('id', $id)->update($dto + ['updated_at' => CarbonImmutable::now()]);

        return response()->json($this->present($request, $this->findOr404($request, 'categories', $id, 'Category not found')));
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'categories', $id, 'Category not found');
        $this->scoped($request, 'categories')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);

        return response()->json(null);
    }

    /** @return array<string, mixed> */
    private function present(Request $request, object $c): array
    {
        return [
            'id' => $c->id,
            'name' => $c->name,
            'slug' => $c->slug,
            'description' => $c->description,
            'position' => (int) $c->position,
            'courseCount' => $this->scoped($request, 'courses')->where('category_id', $c->id)->count(),
        ];
    }
}
