<?php

namespace App\Support;

/**
 * Permission matching — a port of `packages/authz/src/matcher.ts`.
 *
 * Keys are `module.resource.action`. A grant may end in `*` (e.g. `course.*`, or `*` for
 * everything); a deny beats any grant.
 */
final class Permission
{
    public static function grantSatisfies(string $grant, string $required): bool
    {
        if ($grant === '*') {
            return true;
        }
        $g = explode('.', $grant);
        $r = explode('.', $required);
        if (count($g) > count($r)) {
            return false;
        }
        foreach ($g as $i => $part) {
            if ($part === '*') {
                return true;
            }
            if ($part !== $r[$i]) {
                return false;
            }
        }

        return count($g) === count($r);
    }

    /**
     * @param  list<string>  $grants
     * @param  list<string>  $denies
     */
    public static function allows(string $required, array $grants, array $denies = []): bool
    {
        foreach ($denies as $deny) {
            if (self::grantSatisfies($deny, $required)) {
                return false;
            }
        }
        foreach ($grants as $grant) {
            if (self::grantSatisfies($grant, $required)) {
                return true;
            }
        }

        return false;
    }
}
