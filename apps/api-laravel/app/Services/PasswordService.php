<?php

namespace App\Services;

/**
 * Argon2id hashing with the parameters the NestJS API used (64 MB, t=3, p=4), so the hashes
 * imported from PostgreSQL verify as they are and are not needlessly rehashed.
 */
class PasswordService
{
    private ?string $dummyHash = null;

    public function hash(string $plain): string
    {
        return password_hash($plain, PASSWORD_ARGON2ID, config('akechi.argon2'));
    }

    public function verify(string $hash, string $plain): bool
    {
        return password_verify($plain, $hash);
    }

    public function needsRehash(string $hash): bool
    {
        return password_needs_rehash($hash, PASSWORD_ARGON2ID, config('akechi.argon2'));
    }

    /** Spend the same time as a real check, so "no such user" cannot be told apart by timing. */
    public function burnTime(string $plain): void
    {
        $this->dummyHash ??= $this->hash('a-password-that-is-never-valid');
        $this->verify($this->dummyHash, $plain);
    }

    /** After 5 failures: 30s, 60s, 120s… capped at 15 minutes. */
    public function lockoutUntil(int $failedCount): ?\DateTimeInterface
    {
        if ($failedCount < 5) {
            return null;
        }

        return now()->addSeconds(min(2 ** ($failedCount - 5) * 30, 900));
    }
}
