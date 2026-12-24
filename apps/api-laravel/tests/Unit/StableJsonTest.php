<?php

namespace Tests\Unit;

use App\Support\StableJson;
use PHPUnit\Framework\TestCase;

class StableJsonTest extends TestCase
{
    /** Reference output produced by the NestJS `stableStringify` + sha256 for the same payload. */
    public function test_matches_the_nestjs_audit_hash_byte_for_byte(): void
    {
        $payload = json_decode('{"prev":"abc","action":"course.updated","entityType":"Course","entityId":"c3e2e30e-d8bc-4c4b-b958-1c129dd734be","tenantId":"b93ed4fe-02a9-4f72-a69a-aaabe9bd6f7a","before":{"title":"हिंदी / Basics","tags":["a","b"],"meta":{},"n":3,"ok":true,"z":null},"after":null}');

        $this->assertSame(
            '{"action":"course.updated","after":null,"before":{"meta":{},"n":3,"ok":true,"tags":["a","b"],"title":"हिंदी / Basics","z":null},"entityId":"c3e2e30e-d8bc-4c4b-b958-1c129dd734be","entityType":"Course","prev":"abc","tenantId":"b93ed4fe-02a9-4f72-a69a-aaabe9bd6f7a"}',
            StableJson::encode($payload),
        );
        $this->assertSame('5f4d7173f4e577683c197847de89216b39f60c3f0f3cd8b0b611318a1dfb248a', hash('sha256', StableJson::encode($payload)));
    }

    public function test_an_empty_object_stays_an_object(): void
    {
        $this->assertSame('{"a":{},"b":[]}', StableJson::encode(json_decode('{"b":[],"a":{}}')));
    }
}
