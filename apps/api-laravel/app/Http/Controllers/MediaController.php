<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Lesson media: uploaded files (kept on the `media` disk under `<tenant>/<uuid>-<name>`) and
 * linked YouTube / Vimeo / file URLs. Authors manage them; learners may only open media of a
 * lesson in a course they are enrolled on. Files are streamed with HTTP Range support, so a
 * video can be seeked.
 */
class MediaController extends Controller
{
    /** packages/contracts/src/media/media.schema.ts ACCEPTED_MEDIA_TYPES */
    private const TYPES = [
        'video/mp4' => 'VIDEO', 'video/webm' => 'VIDEO',
        'audio/mpeg' => 'AUDIO', 'audio/mp4' => 'AUDIO', 'audio/webm' => 'AUDIO',
        'application/pdf' => 'DOCUMENT', 'application/msword' => 'DOCUMENT',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document' => 'DOCUMENT', 'text/plain' => 'DOCUMENT',
        'image/png' => 'IMAGE', 'image/jpeg' => 'IMAGE', 'image/webp' => 'IMAGE', 'image/gif' => 'IMAGE',
    ];

    private const MAX_BYTES = 50 * 1024 * 1024;

    // ---- authoring ----------------------------------------------------------------------

    public function index(Request $request, string $lessonId): JsonResponse
    {
        $this->findOr404($request, 'lessons', $lessonId, 'Lesson not found');

        return response()->json($this->assetsForLesson($request, $lessonId));
    }

    public function upload(Request $request, string $lessonId): JsonResponse
    {
        $this->findOr404($request, 'lessons', $lessonId, 'Lesson not found');
        $file = $request->file('file');
        if (! $file || ! $file->isValid()) {
            throw ApiProblem::badRequest('Attach a file to upload');
        }
        $type = $file->getMimeType() ?: $file->getClientMimeType();
        if (! isset(self::TYPES[$type])) {
            throw ApiProblem::badRequest("Files of type {$type} cannot be added to a lesson");
        }
        if ($file->getSize() > self::MAX_BYTES) {
            throw ApiProblem::badRequest('That file is larger than 50 MB');
        }
        $tenantId = $this->auth($request)->tenantId;
        $name = preg_replace('/[^A-Za-z0-9._-]+/', '_', $file->getClientOriginalName()) ?: 'file';
        $key = $tenantId.'/'.Str::uuid().'-'.$name;
        Storage::disk('media')->putFileAs(dirname($key), $file, basename($key));

        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('media_assets')->insert([
            'id' => $id, 'tenant_id' => $tenantId, 'lesson_id' => $lessonId, 'filename' => $file->getClientOriginalName(),
            'content_type' => $type, 'kind' => self::TYPES[$type], 'size_bytes' => $file->getSize(), 'source' => 'UPLOAD',
            'storage_key' => $key, 'status' => 'READY', 'created_by' => $this->auth($request)->userId,
            'created_at' => $now, 'updated_at' => $now,
        ]);

        return response()->json(self::present($this->asset($request, $id)), 201);
    }

    public function external(Request $request, string $lessonId): JsonResponse
    {
        $this->findOr404($request, 'lessons', $lessonId, 'Lesson not found');
        $dto = $request->validate(['url' => ['required', 'url']], ['url.*' => 'Enter a valid video URL']);
        $parsed = self::parseVideoUrl($dto['url']);
        if (! $parsed) {
            throw ApiProblem::badRequest('Use a YouTube or Vimeo link, or a direct link to an .mp4 or .webm file');
        }
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('media_assets')->insert([
            'id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'lesson_id' => $lessonId, 'filename' => $parsed['title'],
            'content_type' => 'video/external', 'kind' => 'VIDEO', 'size_bytes' => 0, 'source' => 'EXTERNAL',
            'external_url' => trim($dto['url']), 'provider' => $parsed['provider'], 'status' => 'READY',
            'created_by' => $this->auth($request)->userId, 'created_at' => $now, 'updated_at' => $now,
        ]);

        return response()->json(self::present($this->asset($request, $id)), 201);
    }

    public function rename(Request $request, string $id): JsonResponse
    {
        $this->asset($request, $id);
        $dto = $request->validate(['filename' => ['required', 'string', 'min:1', 'max:255']]);
        $this->scoped($request, 'media_assets')->where('id', $id)->update(['filename' => $dto['filename'], 'updated_at' => CarbonImmutable::now()]);

        return response()->json(self::present($this->asset($request, $id)));
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $asset = $this->asset($request, $id);
        $this->scoped($request, 'media_assets')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);
        if ($asset->storage_key) {
            Storage::disk('media')->delete($asset->storage_key);
        }

        return response()->json(null);
    }

    public function playbackUrl(Request $request, string $id): JsonResponse
    {
        return response()->json($this->playbackUrlFor($this->asset($request, $id)));
    }

    public function content(Request $request, string $id): BinaryFileResponse
    {
        return $this->stream($this->asset($request, $id));
    }

    public function captions(Request $request, string $mediaId): JsonResponse
    {
        $this->asset($request, $mediaId);

        return response()->json($this->captionList($request, $mediaId));
    }

    public function chapters(Request $request, string $mediaId): JsonResponse
    {
        $this->asset($request, $mediaId);

        return response()->json($this->chapterList($request, $mediaId));
    }

    // ---- learner ------------------------------------------------------------------------

    public function learnerIndex(Request $request, string $lessonId): JsonResponse
    {
        (new LearnController)->lessonWithEnrollment($request, $lessonId);

        return response()->json($this->assetsForLesson($request, $lessonId));
    }

    public function learnerPlaybackUrl(Request $request, string $mediaId): JsonResponse
    {
        self::enrollmentForMedia(new LearnController, $request, $mediaId);

        return response()->json($this->playbackUrlFor($this->asset($request, $mediaId)));
    }

    public function learnerContent(Request $request, string $mediaId): BinaryFileResponse
    {
        self::enrollmentForMedia(new LearnController, $request, $mediaId);

        return $this->stream($this->asset($request, $mediaId));
    }

    public function learnerCaptions(Request $request, string $mediaId): JsonResponse
    {
        self::enrollmentForMedia(new LearnController, $request, $mediaId);

        return response()->json($this->captionList($request, $mediaId));
    }

    public function learnerChapters(Request $request, string $mediaId): JsonResponse
    {
        self::enrollmentForMedia(new LearnController, $request, $mediaId);

        return response()->json($this->chapterList($request, $mediaId));
    }

    public function captionContent(Request $request, string $captionId): BinaryFileResponse
    {
        $caption = $this->scoped($request, 'media_captions')->where('id', $captionId)->first();
        if (! $caption) {
            throw ApiProblem::notFound('Caption not found');
        }
        self::enrollmentForMedia(new LearnController, $request, $caption->media_asset_id);
        if (! $caption->storage_key || ! Storage::disk('media')->exists($caption->storage_key)) {
            throw ApiProblem::notFound('Caption file not found');
        }

        return response()->file(Storage::disk('media')->path($caption->storage_key), ['Content-Type' => 'text/vtt; charset=utf-8']);
    }

    // ---- phase 4c: captions and chapters (staff) -------------------------------------------

    /** Upload a WebVTT track; a second upload in the same language replaces the first. */
    public function uploadCaption(Request $request, string $mediaId): JsonResponse
    {
        $dto = $request->validate([
            'language' => ['required', 'string', 'max:35', 'regex:/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/'],
            'label' => ['required', 'string', 'min:1', 'max:80'],
        ], ['language.regex' => 'Use a language tag like "en", "en-IN" or "hi"']);
        $file = $request->file('file');
        if (! $file || ! $file->isValid()) {
            throw ApiProblem::badRequest('No file was uploaded (expected form field "file")');
        }
        if ($file->getSize() > 2 * 1024 * 1024) {
            throw ApiProblem::badRequest('Caption file exceeds the 2097152 byte limit');
        }
        // multer's mimetype is the type the browser declared; PHP's sniffer calls a .vtt text/plain.
        if ($file->getClientMimeType() !== 'text/vtt') {
            throw ApiProblem::badRequest('Captions must be a WebVTT file (text/vtt)');
        }
        $head = (string) file_get_contents($file->getRealPath(), false, null, 0, 64);
        if (! preg_match('/^(\x{FEFF})?WEBVTT([ \t\r\n]|$)/u', $head)) {
            throw ApiProblem::badRequest('That file is not valid WebVTT — it must start with "WEBVTT"');
        }
        $asset = $this->asset($request, $mediaId);
        if ($asset->source === 'EXTERNAL') {
            throw ApiProblem::badRequest('External videos carry their captions on the provider');
        }
        if (! in_array($asset->kind, ['VIDEO', 'AUDIO'], true)) {
            throw ApiProblem::badRequest('Captions can only be added to video or audio');
        }
        $tenantId = $this->auth($request)->tenantId;
        $existing = $this->scoped($request, 'media_captions')->where('media_asset_id', $mediaId)->where('language', $dto['language'])->first();
        $key = "{$tenantId}/captions/".Str::uuid()."-{$dto['language']}.vtt";
        Storage::disk('media')->putFileAs(dirname($key), $file, basename($key));
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        try {
            DB::table('media_captions')->insert(['id' => $id, 'tenant_id' => $tenantId, 'media_asset_id' => $mediaId, 'language' => $dto['language'],
                'label' => $dto['label'], 'storage_key' => $key, 'created_by' => $this->auth($request)->userId, 'created_at' => $now, 'updated_at' => $now]);
        } catch (\Throwable $e) {
            Storage::disk('media')->delete($key);
            throw $e;
        }
        if ($existing) {
            $this->scoped($request, 'media_captions')->where('id', $existing->id)->update(['deleted_at' => $now]);
            Storage::disk('media')->delete($existing->storage_key);
        }

        return response()->json(['id' => $id, 'mediaAssetId' => $mediaId, 'language' => $dto['language'], 'label' => $dto['label'], 'createdAt' => Iso::from($now)], 201);
    }

    public function staffCaptionContent(Request $request, string $id): BinaryFileResponse
    {
        $caption = $this->findOr404($request, 'media_captions', $id, 'Caption not found');
        if (! Storage::disk('media')->exists($caption->storage_key)) {
            throw ApiProblem::notFound('Caption file not found');
        }

        return response()->file(Storage::disk('media')->path($caption->storage_key), [
            'Content-Type' => 'text/vtt', 'Content-Disposition' => "inline; filename=\"{$caption->language}.vtt\"",
        ]);
    }

    public function destroyCaption(Request $request, string $id): JsonResponse
    {
        $caption = $this->findOr404($request, 'media_captions', $id, 'Caption not found');
        $this->scoped($request, 'media_captions')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);
        Storage::disk('media')->delete($caption->storage_key);

        return response()->json(['deleted' => true]);
    }

    public function storeChapter(Request $request, string $mediaId): JsonResponse
    {
        $request->merge(['title' => is_string($request->input('title')) ? trim($request->input('title')) : $request->input('title')]);
        $dto = $request->validate([
            'title' => ['required', 'string', 'min:1', 'max:120'],
            'startSeconds' => ['required', 'integer', 'min:0', 'max:86400'],
        ], ['title.required' => 'Give the chapter a title', 'startSeconds.integer' => 'Use a whole number of seconds']);
        $asset = $this->asset($request, $mediaId);
        if ($asset->source === 'EXTERNAL') {
            throw ApiProblem::badRequest('External videos carry their chapters on the provider');
        }
        if ($asset->kind !== 'VIDEO') {
            throw ApiProblem::badRequest('Chapters can only be added to a hosted video');
        }
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('media_chapters')->insert(['id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'media_asset_id' => $mediaId,
            'title' => $dto['title'], 'start_seconds' => (int) $dto['startSeconds'], 'created_by' => $this->auth($request)->userId, 'created_at' => $now, 'updated_at' => $now]);

        return response()->json(['id' => $id, 'mediaAssetId' => $mediaId, 'title' => $dto['title'], 'startSeconds' => (int) $dto['startSeconds'], 'createdAt' => Iso::from($now)], 201);
    }

    public function destroyChapter(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'media_chapters', $id, 'Chapter not found');
        $this->scoped($request, 'media_chapters')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);

        return response()->json(['deleted' => true]);
    }

    public function getPosition(Request $request, string $mediaId): JsonResponse
    {
        $enrollment = self::enrollmentForMedia(new LearnController, $request, $mediaId);
        $position = DB::table('media_playback')->where('enrollment_id', $enrollment->id)->where('media_asset_id', $mediaId)->value('position_seconds');

        return response()->json(['mediaAssetId' => $mediaId, 'positionSeconds' => (int) ($position ?? 0)]);
    }

    public function savePosition(Request $request, string $mediaId): JsonResponse
    {
        $dto = $request->validate(['positionSeconds' => ['required', 'integer', 'min:0', 'max:86400']], ['positionSeconds.integer' => 'Use a whole number of seconds']);
        $enrollment = self::enrollmentForMedia(new LearnController, $request, $mediaId);
        self::savePlayback($request, $this->auth($request)->tenantId, $enrollment->id, $mediaId, (int) $dto['positionSeconds']);

        return response()->json(['mediaAssetId' => $mediaId, 'positionSeconds' => (int) $dto['positionSeconds']]);
    }

    // ---- shared -------------------------------------------------------------------------

    /** The learner's live enrolment on the course that owns this media, or 403/404. */
    public static function enrollmentForMedia(LearnController $learn, Request $request, string $mediaId): object
    {
        $lessonId = DB::table('media_assets')->where('tenant_id', $request->attributes->get('auth')->tenantId)
            ->whereNull('deleted_at')->where('id', $mediaId)->value('lesson_id');
        if (! $lessonId) {
            throw ApiProblem::notFound('Media not found');
        }

        return $learn->lessonWithEnrollment($request, $lessonId)[1];
    }

    public static function savePlayback(Request $request, string $tenantId, string $enrollmentId, string $mediaId, int $seconds): void
    {
        $now = CarbonImmutable::now();
        DB::table('media_playback')->upsert([[
            'id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'enrollment_id' => $enrollmentId, 'media_asset_id' => $mediaId,
            'position_seconds' => $seconds, 'created_at' => $now, 'updated_at' => $now,
        ]], ['enrollment_id', 'media_asset_id'], ['position_seconds', 'updated_at']);
    }

    private function asset(Request $request, string $id): object
    {
        return $this->findOr404($request, 'media_assets', $id, 'Media not found');
    }

    private function assetsForLesson(Request $request, string $lessonId): array
    {
        return $this->scoped($request, 'media_assets')->where('lesson_id', $lessonId)->orderBy('created_at')->get()
            ->map(fn ($a) => self::present($a))->all();
    }

    /** Local disk has no signed URLs: `url` is null and the client streams through `/content`. */
    private function playbackUrlFor(object $asset): array
    {
        return ['mediaAssetId' => $asset->id, 'url' => $asset->source === 'EXTERNAL' ? $asset->external_url : null, 'expiresInSeconds' => 3600];
    }

    private function stream(object $asset): BinaryFileResponse
    {
        if ($asset->source === 'EXTERNAL' || ! $asset->storage_key) {
            throw ApiProblem::badRequest('This video is hosted elsewhere and plays from its own link');
        }
        if (! Storage::disk('media')->exists($asset->storage_key)) {
            throw ApiProblem::notFound('The file for this media is missing from storage');
        }

        return response()->file(Storage::disk('media')->path($asset->storage_key), [
            'Content-Type' => $asset->content_type,
            'Content-Disposition' => 'inline; filename="'.addcslashes($asset->filename, '"\\').'"',
        ]);
    }

    private function captionList(Request $request, string $mediaId): array
    {
        return $this->scoped($request, 'media_captions')->where('media_asset_id', $mediaId)->orderBy('language')->get()
            ->map(fn ($c) => ['id' => $c->id, 'mediaAssetId' => $c->media_asset_id, 'language' => $c->language, 'label' => $c->label, 'createdAt' => Iso::from($c->created_at)])->all();
    }

    private function chapterList(Request $request, string $mediaId): array
    {
        return $this->scoped($request, 'media_chapters')->where('media_asset_id', $mediaId)->orderBy('start_seconds')->orderBy('title')->get()
            ->map(fn ($c) => ['id' => $c->id, 'mediaAssetId' => $c->media_asset_id, 'title' => $c->title, 'startSeconds' => (int) $c->start_seconds, 'createdAt' => Iso::from($c->created_at)])->all();
    }

    /** @return array<string, mixed> */
    public static function present(object $a): array
    {
        $parsed = $a->source === 'EXTERNAL' && $a->external_url ? self::parseVideoUrl($a->external_url) : null;

        return [
            'id' => $a->id,
            'lessonId' => $a->lesson_id,
            'filename' => $a->filename,
            'contentType' => $a->content_type,
            'kind' => $a->kind,
            'sizeBytes' => (int) $a->size_bytes,
            'status' => $a->status,
            'source' => $a->source,
            'externalUrl' => $a->external_url,
            'embedUrl' => $parsed['embedUrl'] ?? null,
            'provider' => $a->provider,
            'videoId' => $parsed['videoId'] ?? null,
            'createdAt' => Iso::from($a->created_at),
        ];
    }

    /** Port of parseVideoUrl in packages/contracts/src/media/media.schema.ts. */
    public static function parseVideoUrl(string $raw): ?array
    {
        $url = parse_url(trim($raw));
        if (! $url || ! in_array($url['scheme'] ?? '', ['http', 'https'], true) || empty($url['host'])) {
            return null;
        }
        $host = preg_replace('/^www\./', '', strtolower($url['host']));
        $path = $url['path'] ?? '/';
        parse_str($url['query'] ?? '', $query);

        $youtube = fn (string $id) => preg_match('/^[A-Za-z0-9_-]{11}$/', $id)
            ? ['provider' => 'YOUTUBE', 'videoId' => $id, 'embedUrl' => "https://www.youtube-nocookie.com/embed/{$id}", 'title' => "YouTube video ({$id})"] : null;
        $vimeo = fn (string $id) => preg_match('/^\d+$/', $id)
            ? ['provider' => 'VIMEO', 'videoId' => $id, 'embedUrl' => "https://player.vimeo.com/video/{$id}", 'title' => "Vimeo video ({$id})"] : null;

        if ($host === 'youtu.be') {
            return $youtube(explode('/', ltrim($path, '/'))[0] ?? '');
        }
        if (in_array($host, ['youtube.com', 'm.youtube.com', 'music.youtube.com'], true)) {
            if ($path === '/watch') {
                return $youtube((string) ($query['v'] ?? ''));
            }

            return preg_match('#^/(?:embed|shorts|v)/([^/?]+)#', $path, $m) ? $youtube($m[1]) : null;
        }
        if ($host === 'vimeo.com') {
            return preg_match('#^/(\d+)#', $path, $m) ? $vimeo($m[1]) : null;
        }
        if ($host === 'player.vimeo.com') {
            return preg_match('#^/video/(\d+)#', $path, $m) ? $vimeo($m[1]) : null;
        }
        if (preg_match('/\.(mp4|webm|ogv|ogg)$/i', $path)) {
            $href = trim($raw);

            return ['provider' => 'FILE', 'videoId' => $href, 'embedUrl' => $href, 'title' => urldecode(basename($path)) ?: 'video'];
        }

        return null;
    }
}
