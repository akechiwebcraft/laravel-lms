<?php

namespace App\Support;

/**
 * Who is calling, resolved from a verified access token. The tenant comes from the token —
 * never from a request body or query string — and every tenant-owned query filters on it.
 */
final class AuthContext
{
    /**
     * @param  list<string>  $roles
     * @param  list<string>  $grants
     * @param  list<string>  $denies
     */
    public function __construct(
        public readonly string $userId,
        public readonly string $tenantId,
        public readonly string $sessionId,
        public readonly int $permissionVersion,
        public readonly array $roles,
        public readonly array $grants,
        public readonly array $denies,
    ) {}
}
