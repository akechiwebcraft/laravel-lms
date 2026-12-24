<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\HandlesAttachments;
use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * The institute's public website (port of modules/cms): site settings, pages, posts (post, news,
 * event) and a gallery, edited under `/cms/*` and served read-only at
 * `/public/institutes/{slug}/site/*`. Nothing is public until the site is published, the item is
 * PUBLISHED, and the platform's `public-site` flag is on for the institute.
 */
class CmsController extends Controller
{
    use HandlesAttachments;

    private const BODY_MAX = 50000;

    private const SLUG = ['required', 'string', 'max:120', 'regex:/^[a-z0-9]+(?:-[a-z0-9]+)*$/'];

    private const SLUG_MESSAGE = ['slug.regex' => 'Use lower-case letters, numbers and dashes'];

    // ---- settings ----------------------------------------------------------------------------

    public function settings(Request $request): JsonResponse
    {
        return response()->json(self::presentSettings($this->site($request)));
    }

    public function saveSettings(Request $request): JsonResponse
    {
        $this->trimInputs($request, ['tagline', 'about', 'contactEmail', 'contactPhone', 'address', 'seoTitle', 'seoDesc']);
        $dto = $request->validate([
            'isPublished' => ['sometimes', 'boolean'],
            'tagline' => ['sometimes', 'nullable', 'string', 'max:200'],
            'about' => ['sometimes', 'nullable', 'string', 'max:'.self::BODY_MAX],
            'contactEmail' => ['sometimes', 'nullable', 'string', function ($a, $v, $fail) {
                if ($v !== '' && ! filter_var($v, FILTER_VALIDATE_EMAIL)) {
                    $fail('Enter a valid email address');
                }
            }],
            'contactPhone' => ['sometimes', 'nullable', 'string', 'max:40'],
            'address' => ['sometimes', 'nullable', 'string', 'max:500'],
            'socialLinks' => ['sometimes', 'array'],
            'socialLinks.*' => ['string', 'max:500', 'url', 'starts_with:http'],
            'seoTitle' => ['sometimes', 'nullable', 'string', 'max:120'],
            'seoDesc' => ['sometimes', 'nullable', 'string', 'max:300'],
        ]);
        $values = ['is_published' => (bool) ($dto['isPublished'] ?? false), 'tagline' => $dto['tagline'] ?? null, 'about' => $dto['about'] ?? null,
            'contact_email' => ($dto['contactEmail'] ?? null) ?: null, 'contact_phone' => $dto['contactPhone'] ?? null, 'address' => $dto['address'] ?? null,
            'social_links' => json_encode((object) array_map('trim', $dto['socialLinks'] ?? [])), 'seo_title' => $dto['seoTitle'] ?? null,
            'seo_description' => $dto['seoDesc'] ?? null, 'updated_at' => CarbonImmutable::now()];
        $this->ensureSite($request);
        $this->scoped($request, 'site_settings', false)->update($values);

        return response()->json(self::presentSettings($this->site($request)));
    }

    // ---- gallery -----------------------------------------------------------------------------

    public function gallery(Request $request): JsonResponse
    {
        $site = $this->site($request);

        return response()->json(['items' => $site ? ($this->attachmentsFor($request, 'SITE', [$site->id])[$site->id] ?? []) : []]);
    }

    public function addImage(Request $request): JsonResponse
    {
        $caption = $this->caption($request);
        if (! $request->file('file')) {
            throw ApiProblem::badRequest('No file was uploaded (expected form field "file")');
        }
        if ($caption === null) {
            throw ApiProblem::badRequest('A description is required for this image — it is what a screen reader announces in place of the picture');
        }
        $site = $this->ensureSite($request);
        $id = $this->storeAttachment($request, 'SITE', $site->id, $caption);

        return response()->json($this->image($request, $site->id, $id), 201);
    }

    public function setImageCaption(Request $request, string $id): JsonResponse
    {
        $site = $this->requireImage($request, $id);
        $caption = $this->caption($request);
        if ($caption === null) {
            throw ApiProblem::badRequest('A description is required for this image');
        }
        DB::table('attachments')->where('id', $id)->update(['caption' => $caption]);

        return response()->json($this->image($request, $site->id, $id));
    }

    public function removeImage(Request $request, string $id): JsonResponse
    {
        $site = $this->requireImage($request, $id);
        $this->removeAttachment($this->attachmentOf($request, 'SITE', $site->id, $id, 'Image not found'));

        return response()->json(['deleted' => true]);
    }

    private function caption(Request $request): ?string
    {
        $dto = $request->validate(['caption' => ['sometimes', 'nullable', 'string', 'max:300']]);

        return trim((string) ($dto['caption'] ?? '')) ?: null;
    }

    private function requireImage(Request $request, string $id): object
    {
        $site = $this->site($request);
        if (! $site) {
            throw ApiProblem::notFound('Image not found');
        }
        $this->attachmentOf($request, 'SITE', $site->id, $id, 'Image not found');

        return $site;
    }

    private function image(Request $request, string $siteId, string $id): array
    {
        return collect($this->attachmentsFor($request, 'SITE', [$siteId])[$siteId] ?? [])->firstWhere('id', $id);
    }

    // ---- pages -------------------------------------------------------------------------------

    public function pages(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'site_pages')->orderBy('position')->orderBy('title')->get();

        return response()->json(['items' => $rows->map(fn ($r) => self::presentPage($r))->all()]);
    }

    public function page(Request $request, string $id): JsonResponse
    {
        return response()->json(self::presentPage($this->findOr404($request, 'site_pages', $id, 'Page not found')));
    }

    public function storePage(Request $request): JsonResponse
    {
        $dto = $this->pageDto($request);
        $this->slugFree($request, 'site_pages', $dto['slug'], null, 'page');
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('site_pages')->insert(self::pageColumns($dto) + ['id' => $id, 'tenant_id' => $auth->tenantId, 'status' => 'DRAFT',
            'created_by' => $auth->userId, 'created_at' => $now, 'updated_at' => $now]);

        return response()->json(self::presentPage($this->findOr404($request, 'site_pages', $id, 'Page not found')), 201);
    }

    public function updatePage(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'site_pages', $id, 'Page not found');
        $dto = $this->pageDto($request);
        $this->slugFree($request, 'site_pages', $dto['slug'], $id, 'page');
        $this->scoped($request, 'site_pages')->where('id', $id)->update(self::pageColumns($dto) + ['updated_at' => CarbonImmutable::now()]);

        return response()->json(self::presentPage($this->findOr404($request, 'site_pages', $id, 'Page not found')));
    }

    public function publishPage(Request $request, string $id): JsonResponse
    {
        $row = $this->publish($request, 'site_pages', $id, 'Page not found');
        if ($row->status === 'PUBLISHED') {
            PlatformController::publishWebhook($row->tenant_id, 'cms.page.published', ['pageId' => $row->id, 'slug' => $row->slug, 'title' => $row->title]);
        }

        return response()->json(self::presentPage($row), 201);
    }

    public function destroyPage(Request $request, string $id): JsonResponse
    {
        return $this->softDelete($request, 'site_pages', $id, 'Page not found');
    }

    private function pageDto(Request $request): array
    {
        $this->trimInputs($request, ['slug', 'title', 'seoTitle', 'seoDesc']);
        $dto = $request->validate([
            'slug' => self::SLUG,
            'title' => ['required', 'string', 'min:1', 'max:200'],
            'body' => ['sometimes', 'nullable', 'string', 'max:'.self::BODY_MAX],
            'showInNav' => ['sometimes', 'boolean'],
            'position' => ['sometimes', 'integer', 'min:0', 'max:999'],
            'seoTitle' => ['sometimes', 'nullable', 'string', 'max:120'],
            'seoDesc' => ['sometimes', 'nullable', 'string', 'max:300'],
        ], self::SLUG_MESSAGE);

        return $dto + ['showInNav' => true, 'position' => 0];
    }

    private static function pageColumns(array $dto): array
    {
        return ['slug' => $dto['slug'], 'title' => $dto['title'], 'body' => $dto['body'] ?? null, 'show_in_nav' => (bool) $dto['showInNav'],
            'position' => (int) $dto['position'], 'seo_title' => $dto['seoTitle'] ?? null, 'seo_description' => $dto['seoDesc'] ?? null];
    }

    // ---- posts -------------------------------------------------------------------------------

    public function posts(Request $request): JsonResponse
    {
        $kind = $this->kind($request);
        $rows = $this->scoped($request, 'site_posts')->when($kind, fn ($q) => $q->where('kind', $kind))
            ->orderByRaw('published_at IS NULL')->orderByDesc('published_at')->orderByDesc('updated_at')->get();

        return response()->json(['items' => $rows->map(fn ($r) => self::presentPost($r))->all()]);
    }

    public function post(Request $request, string $id): JsonResponse
    {
        return response()->json(self::presentPost($this->findOr404($request, 'site_posts', $id, 'Post not found')));
    }

    public function storePost(Request $request): JsonResponse
    {
        $dto = $this->postDto($request);
        $this->slugFree($request, 'site_posts', $dto['slug'], null, 'post');
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('site_posts')->insert(self::postColumns($dto) + ['id' => $id, 'tenant_id' => $auth->tenantId, 'status' => 'DRAFT',
            'author_id' => $auth->userId, 'created_at' => $now, 'updated_at' => $now]);

        return response()->json(self::presentPost($this->findOr404($request, 'site_posts', $id, 'Post not found')), 201);
    }

    public function updatePost(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'site_posts', $id, 'Post not found');
        $dto = $this->postDto($request);
        $this->slugFree($request, 'site_posts', $dto['slug'], $id, 'post');
        $this->scoped($request, 'site_posts')->where('id', $id)->update(self::postColumns($dto) + ['updated_at' => CarbonImmutable::now()]);

        return response()->json(self::presentPost($this->findOr404($request, 'site_posts', $id, 'Post not found')));
    }

    public function publishPost(Request $request, string $id): JsonResponse
    {
        return response()->json(self::presentPost($this->publish($request, 'site_posts', $id, 'Post not found')), 201);
    }

    public function destroyPost(Request $request, string $id): JsonResponse
    {
        return $this->softDelete($request, 'site_posts', $id, 'Post not found');
    }

    private function postDto(Request $request): array
    {
        $this->trimInputs($request, ['slug', 'title', 'excerpt', 'location', 'seoTitle', 'seoDesc']);
        if (is_array($request->input('tags'))) {
            $request->merge(['tags' => array_map(fn ($t) => is_string($t) ? trim($t) : $t, $request->input('tags'))]);
        }
        $dto = $request->validate([
            'kind' => ['sometimes', 'in:POST,NEWS,EVENT'],
            'slug' => self::SLUG,
            'title' => ['required', 'string', 'min:1', 'max:200'],
            'excerpt' => ['sometimes', 'nullable', 'string', 'max:400'],
            'body' => ['sometimes', 'nullable', 'string', 'max:'.self::BODY_MAX],
            'tags' => ['sometimes', 'array', 'max:10'],
            'tags.*' => ['string', 'min:1', 'max:40'],
            'eventAt' => ['sometimes', 'nullable', 'date'],
            'location' => ['sometimes', 'nullable', 'string', 'max:200'],
            'seoTitle' => ['sometimes', 'nullable', 'string', 'max:120'],
            'seoDesc' => ['sometimes', 'nullable', 'string', 'max:300'],
        ], self::SLUG_MESSAGE);
        $dto['kind'] ??= 'POST';
        if ($dto['kind'] === 'EVENT' && empty($dto['eventAt'])) {
            throw ValidationException::withMessages(['eventAt' => 'An event needs a date']);
        }
        if ($dto['kind'] !== 'EVENT' && (! empty($dto['eventAt']) || ! empty($dto['location']))) {
            throw ValidationException::withMessages(['kind' => 'Only an event has a date and a place']);
        }

        return $dto;
    }

    private static function postColumns(array $dto): array
    {
        return ['kind' => $dto['kind'], 'slug' => $dto['slug'], 'title' => $dto['title'], 'excerpt' => $dto['excerpt'] ?? null, 'body' => $dto['body'] ?? null,
            'tags' => json_encode(array_values($dto['tags'] ?? [])), 'event_at' => empty($dto['eventAt']) ? null : CarbonImmutable::parse($dto['eventAt'])->utc(),
            'location' => $dto['location'] ?? null, 'seo_title' => $dto['seoTitle'] ?? null, 'seo_description' => $dto['seoDesc'] ?? null];
    }

    private function kind(Request $request): ?string
    {
        $kind = $request->query('kind');
        if ($kind !== null && ! in_array($kind, ['POST', 'NEWS', 'EVENT'], true)) {
            throw ValidationException::withMessages(['kind' => 'Unknown kind']);
        }

        return $kind;
    }

    // ---- shared ------------------------------------------------------------------------------

    private function publish(Request $request, string $table, string $id, string $missing): object
    {
        $row = $this->findOr404($request, $table, $id, $missing);
        $dto = $request->validate(['published' => ['required', 'boolean']]);
        $this->scoped($request, $table)->where('id', $id)->update(['status' => $dto['published'] ? 'PUBLISHED' : 'DRAFT',
            'published_at' => $dto['published'] ? ($row->published_at ?? CarbonImmutable::now()) : $row->published_at, 'updated_at' => CarbonImmutable::now()]);

        return $this->findOr404($request, $table, $id, $missing);
    }

    private function softDelete(Request $request, string $table, string $id, string $missing): JsonResponse
    {
        $this->findOr404($request, $table, $id, $missing);
        $this->scoped($request, $table)->where('id', $id)->update(['deleted_at' => CarbonImmutable::now(), 'status' => 'ARCHIVED']);

        return response()->json(['deleted' => true]);
    }

    private function slugFree(Request $request, string $table, string $slug, ?string $exceptId, string $noun): void
    {
        if ($this->scoped($request, $table)->where('slug', $slug)->when($exceptId, fn ($q) => $q->where('id', '!=', $exceptId))->exists()) {
            throw ApiProblem::badRequest("Another {$noun} already uses /{$slug}");
        }
    }

    private function trimInputs(Request $request, array $keys): void
    {
        foreach ($keys as $k) {
            if (is_string($request->input($k))) {
                $request->merge([$k => trim($request->input($k))]);
            }
        }
    }

    private function site(Request $request): ?object
    {
        return $this->scoped($request, 'site_settings', false)->first();
    }

    private function ensureSite(Request $request): object
    {
        $site = $this->site($request);
        if (! $site) {
            $now = CarbonImmutable::now();
            DB::table('site_settings')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->auth($request)->tenantId, 'is_published' => false,
                'social_links' => '{}', 'created_at' => $now, 'updated_at' => $now]);
            $site = $this->site($request);
        }

        return $site;
    }

    public static function presentSettings(?object $r): array
    {
        return ['isPublished' => (bool) ($r->is_published ?? false), 'tagline' => $r->tagline ?? null, 'about' => $r->about ?? null,
            'contactEmail' => $r->contact_email ?? null, 'contactPhone' => $r->contact_phone ?? null, 'address' => $r->address ?? null,
            'socialLinks' => (object) (json_decode($r->social_links ?? '{}', true) ?: []), 'seoTitle' => $r->seo_title ?? null, 'seoDesc' => $r->seo_description ?? null];
    }

    public static function presentPage(object $r): array
    {
        return ['id' => $r->id, 'slug' => $r->slug, 'title' => $r->title, 'body' => $r->body, 'status' => $r->status, 'showInNav' => (bool) $r->show_in_nav,
            'position' => (int) $r->position, 'seoTitle' => $r->seo_title, 'seoDesc' => $r->seo_description, 'publishedAt' => Iso::from($r->published_at),
            'updatedAt' => Iso::from($r->updated_at)];
    }

    public static function presentPost(object $r): array
    {
        return ['id' => $r->id, 'kind' => $r->kind, 'slug' => $r->slug, 'title' => $r->title, 'excerpt' => $r->excerpt, 'body' => $r->body,
            'tags' => json_decode($r->tags ?? '[]', true) ?: [], 'status' => $r->status, 'publishedAt' => Iso::from($r->published_at),
            'eventAt' => Iso::from($r->event_at), 'location' => $r->location, 'seoTitle' => $r->seo_title, 'seoDesc' => $r->seo_description,
            'updatedAt' => Iso::from($r->updated_at)];
    }

    // ---- the public site (no sign-in) --------------------------------------------------------

    public function publicSite(string $slug): JsonResponse
    {
        [$tenant, $site] = $this->online($slug);
        $pages = $this->publishedPages($tenant->id);
        $posts = $this->publishedPosts($tenant->id, null, 5);
        $events = DB::table('site_posts')->where('tenant_id', $tenant->id)->whereNull('deleted_at')->where('status', 'PUBLISHED')->where('kind', 'EVENT')
            ->where('event_at', '>=', CarbonImmutable::now())->orderBy('event_at')->limit(5)->get();
        $gallery = DB::table('attachments')->where('tenant_id', $tenant->id)->where('entity_type', 'SITE')->where('entity_id', $site->id)
            ->whereNull('deleted_at')->orderBy('created_at')->get();
        $settings = self::presentSettings($site);
        unset($settings['isPublished']);

        return response()->json(['institute' => ['slug' => $slug, 'name' => $tenant->name]] + $settings + [
            'nav' => $pages->filter(fn ($p) => $p->show_in_nav)->map(fn ($p) => ['slug' => $p->slug, 'title' => $p->title])->values()->all(),
            'recentPosts' => $posts->filter(fn ($p) => $p->kind !== 'EVENT')->map(fn ($p) => self::toPublicPost($p))->values()->all(),
            'upcomingEvents' => $events->map(fn ($p) => self::toPublicPost($p))->all(),
            'gallery' => $gallery->map(fn ($g) => ['id' => $g->id, 'caption' => $g->caption ?? $g->filename])->all(),
        ]);
    }

    public function publicPage(string $slug, string $pageSlug): JsonResponse
    {
        [$tenant] = $this->online($slug);
        $page = DB::table('site_pages')->where('tenant_id', $tenant->id)->where('slug', $pageSlug)->whereNull('deleted_at')->first();
        if (! $page || $page->status !== 'PUBLISHED') {
            throw ApiProblem::notFound('Page not found');
        }

        return response()->json(['slug' => $page->slug, 'title' => $page->title, 'body' => $page->body, 'seoTitle' => $page->seo_title,
            'seoDesc' => $page->seo_description, 'publishedAt' => Iso::from($page->published_at)]);
    }

    public function publicPosts(Request $request, string $slug): JsonResponse
    {
        [$tenant] = $this->online($slug);

        return response()->json(['items' => $this->publishedPosts($tenant->id, $this->kind($request), null)->map(fn ($p) => self::toPublicPost($p))->all()]);
    }

    public function publicPost(string $slug, string $postSlug): JsonResponse
    {
        [$tenant] = $this->online($slug);
        $post = DB::table('site_posts')->where('tenant_id', $tenant->id)->where('slug', $postSlug)->whereNull('deleted_at')->first();
        if (! $post || $post->status !== 'PUBLISHED') {
            throw ApiProblem::notFound('Post not found');
        }

        return response()->json(self::toPublicPost($post));
    }

    public function sitemap(string $slug): JsonResponse
    {
        [$tenant] = $this->online($slug);

        return response()->json(['items' => [
            ['path' => '', 'lastModified' => null],
            ...$this->publishedPages($tenant->id)->map(fn ($p) => ['path' => $p->slug, 'lastModified' => Iso::from($p->updated_at)])->all(),
            ...$this->publishedPosts($tenant->id, null, 500)->map(fn ($p) => ['path' => "blog/{$p->slug}", 'lastModified' => Iso::from($p->updated_at)])->all(),
        ]]);
    }

    public function galleryImage(string $slug, string $imageId): BinaryFileResponse
    {
        [$tenant, $site] = $this->online($slug);
        $file = DB::table('attachments')->where('tenant_id', $tenant->id)->where('id', $imageId)->where('entity_type', 'SITE')
            ->where('entity_id', $site->id)->whereNull('deleted_at')->first();
        if (! $file || ! $file->storage_key || ! Storage::disk('media')->exists($file->storage_key)) {
            throw ApiProblem::notFound('Image not found');
        }

        return response()->file(Storage::disk('media')->path($file->storage_key), [
            'Content-Type' => $file->content_type,
            'Content-Disposition' => 'inline; filename="'.str_replace('"', '', $file->filename).'"',
        ]);
    }

    private function publishedPages(string $tenantId)
    {
        return DB::table('site_pages')->where('tenant_id', $tenantId)->whereNull('deleted_at')->where('status', 'PUBLISHED')->orderBy('position')->orderBy('title')->get();
    }

    private function publishedPosts(string $tenantId, ?string $kind, ?int $limit)
    {
        return DB::table('site_posts')->where('tenant_id', $tenantId)->whereNull('deleted_at')->where('status', 'PUBLISHED')
            ->when($kind, fn ($q) => $q->where('kind', $kind))->orderByRaw('published_at IS NULL')->orderByDesc('published_at')
            ->when($limit, fn ($q) => $q->limit($limit))->get();
    }

    private static function toPublicPost(object $r): array
    {
        $p = self::presentPost($r);
        unset($p['id'], $p['status'], $p['updatedAt']);

        return $p;
    }

    /** The tenant and its settings, or 404 "No website here" for any reason it is not live. */
    private function online(string $slug): array
    {
        $tenant = DB::table('tenants')->where('slug', strtolower(trim($slug)))->first(['id', 'name', 'status', 'deleted_at']);
        if (! $tenant || $tenant->deleted_at || in_array($tenant->status, ['SUSPENDED', 'ARCHIVED'], true) || ! PlatformController::flagEnabled('public-site', $tenant->id)) {
            throw ApiProblem::notFound('No website here');
        }
        $site = DB::table('site_settings')->where('tenant_id', $tenant->id)->first();
        if (! $site || ! $site->is_published) {
            throw ApiProblem::notFound('No website here');
        }

        return [$tenant, $site];
    }
}
