<?php

namespace App\Support;

use stdClass;

/**
 * Deterministic JSON — a port of `stableStringify` in the NestJS AuditService, byte for byte,
 * so audit rows hashed by the old API still verify here and new rows chain onto them.
 *
 * Object keys are sorted at every depth, arrays keep their order, and strings are escaped the
 * way JavaScript's JSON.stringify escapes them (no escaped slashes or unicode).
 * Values must be decoded with objects kept as stdClass (json_decode without `assoc`), because a
 * PHP array cannot tell `{}` from `[]`.
 */
final class StableJson
{
    private const FLAGS = JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_LINE_TERMINATORS;

    public static function encode(mixed $value): string
    {
        if ($value instanceof stdClass) {
            $props = get_object_vars($value);
            ksort($props, SORT_STRING);
            $parts = [];
            foreach ($props as $k => $v) {
                $parts[] = json_encode((string) $k, self::FLAGS).':'.self::encode($v);
            }

            return '{'.implode(',', $parts).'}';
        }
        if (is_array($value)) {
            if (! array_is_list($value)) {
                // An associative array is an object that was built in PHP code.
                return self::encode((object) $value);
            }

            return '['.implode(',', array_map(fn ($v) => self::encode($v), $value)).']';
        }
        if ($value === null) {
            return 'null';
        }
        if (is_float($value) && floor($value) === $value && abs($value) < 1e15) {
            // JavaScript prints 3.0 as 3.
            return (string) (int) $value;
        }

        return json_encode($value, self::FLAGS);
    }
}
