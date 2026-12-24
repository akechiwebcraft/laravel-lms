<?php

namespace App\Support;

use Illuminate\Support\Str;

/** Port of `slugify` in the NestJS CourseService: ascii, lower-case, hyphens, at most 60 chars. */
final class Slug
{
    public static function make(string $input): string
    {
        $ascii = Str::ascii(mb_strtolower($input));
        $slug = trim(preg_replace('/[^a-z0-9]+/', '-', $ascii), '-');

        return substr($slug, 0, 60);
    }
}
