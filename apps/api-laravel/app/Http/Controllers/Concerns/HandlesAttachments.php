<?php

namespace App\Http\Controllers\Concerns;

use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Files attached to a record (port of modules/attachment): kept on the private `media` disk,
 * listed through the `attachments` table, streamed only through a guarded route.
 */
trait HandlesAttachments
{
    protected static array $attachmentTypes = [
        'application/pdf' => 'DOCUMENT', 'application/msword' => 'DOCUMENT',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document' => 'DOCUMENT',
        'application/vnd.ms-excel' => 'DOCUMENT',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' => 'DOCUMENT',
        'text/plain' => 'DOCUMENT', 'text/csv' => 'DOCUMENT', 'application/zip' => 'DOCUMENT',
        'image/png' => 'IMAGE', 'image/jpeg' => 'IMAGE', 'image/webp' => 'IMAGE', 'image/gif' => 'IMAGE',
    ];

    protected function storeAttachment(Request $request, string $entityType, string $entityId, ?string $caption = null): string
    {
        $file = $request->file('file');
        if (! $file || ! $file->isValid()) {
            throw ApiProblem::badRequest('Attach a file to upload');
        }
        $type = $file->getMimeType() ?: $file->getClientMimeType();
        if (! isset(self::$attachmentTypes[$type])) {
            throw ApiProblem::badRequest("Files of type {$type} cannot be attached");
        }
        if ($file->getSize() > 20 * 1024 * 1024) {
            throw ApiProblem::badRequest('That file is larger than 20 MB');
        }
        $auth = $this->auth($request);
        $name = preg_replace('/[^A-Za-z0-9._-]+/', '_', $file->getClientOriginalName()) ?: 'file';
        $key = $auth->tenantId.'/attachments/'.Str::uuid().'-'.$name;
        Storage::disk('media')->putFileAs(dirname($key), $file, basename($key));
        $id = (string) Str::uuid();
        DB::table('attachments')->insert([
            'id' => $id, 'caption' => $caption, 'tenant_id' => $auth->tenantId, 'entity_type' => $entityType, 'entity_id' => $entityId,
            'filename' => $file->getClientOriginalName(), 'content_type' => $type, 'size_bytes' => $file->getSize(),
            'storage_key' => $key, 'uploaded_by' => $auth->userId, 'created_at' => CarbonImmutable::now(),
        ]);

        return $id;
    }

    /** @return array<string, list<array>> attachments by entity id */
    protected function attachmentsFor(Request $request, string $entityType, array $entityIds): array
    {
        return $this->scoped($request, 'attachments')->where('entity_type', $entityType)->whereIn('entity_id', $entityIds)
            ->orderBy('created_at')->get()->groupBy('entity_id')
            ->map(fn ($files) => $files->map(fn ($f) => [
                'id' => $f->id, 'entityType' => $f->entity_type, 'entityId' => $f->entity_id, 'filename' => $f->filename,
                'contentType' => $f->content_type, 'kind' => self::$attachmentTypes[$f->content_type] ?? 'DOCUMENT',
                'sizeBytes' => (int) $f->size_bytes, 'caption' => $f->caption, 'uploadedAt' => Iso::from($f->created_at),
            ])->values()->all())->all();
    }

    protected function attachmentOf(Request $request, string $entityType, string $entityId, string $fileId, string $message = 'Document not found'): object
    {
        return $this->scoped($request, 'attachments')->where('id', $fileId)->where('entity_type', $entityType)
            ->where('entity_id', $entityId)->first() ?? throw ApiProblem::notFound($message);
    }

    protected function removeAttachment(object $file): void
    {
        DB::table('attachments')->where('id', $file->id)->update(['deleted_at' => CarbonImmutable::now(), 'storage_key' => null]);
        if ($file->storage_key) {
            Storage::disk('media')->delete($file->storage_key);
        }
    }

    protected function streamAttachment(object $file): BinaryFileResponse
    {
        if (! $file->storage_key || ! Storage::disk('media')->exists($file->storage_key)) {
            throw ApiProblem::notFound('File not found');
        }

        return response()->file(Storage::disk('media')->path($file->storage_key), [
            'Content-Type' => $file->content_type,
            'Content-Disposition' => 'attachment; filename="'.addcslashes($file->filename, '"\\').'"',
        ]);
    }
}
