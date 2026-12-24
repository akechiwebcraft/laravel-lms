<?php

namespace App\Support;

use RuntimeException;

/**
 * An error the API reports to the caller as RFC 9457 problem+json — the same body the NestJS
 * API sent (`type`, `title`, `status`, `detail`, `code`, `requestId`, `errors[]`), so the web
 * BFF shows the same messages without a change.
 */
class ApiProblem extends RuntimeException
{
    /** @param array<int, array{field: string, message: string}> $errors */
    public function __construct(
        public readonly int $status,
        public readonly string $detail,
        public readonly string $problemCode = '',
        public readonly array $errors = [],
    ) {
        parent::__construct($detail, $status);
    }

    public static function unauthorized(string $detail = 'Invalid session'): self
    {
        return new self(401, $detail, 'UNAUTHORIZED');
    }

    public static function forbidden(string $detail = 'You do not have permission to do this'): self
    {
        return new self(403, $detail, 'FORBIDDEN');
    }

    public static function badRequest(string $detail): self
    {
        return new self(400, $detail, 'BAD_REQUEST');
    }

    public static function conflict(string $detail): self
    {
        return new self(409, $detail, 'CONFLICT');
    }

    public static function notFound(string $detail = 'Not found'): self
    {
        return new self(404, $detail, 'NOT_FOUND');
    }
}
