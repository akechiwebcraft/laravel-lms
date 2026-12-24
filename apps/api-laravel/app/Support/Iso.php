<?php

namespace App\Support;

use Carbon\CarbonImmutable;

/** Dates go out as ISO-8601 UTC with milliseconds (`2026-12-17T10:00:00.000Z`), as before. */
final class Iso
{
    public static function from(mixed $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        return CarbonImmutable::parse($value, 'UTC')->utc()->format('Y-m-d\TH:i:s.v\Z');
    }
}
