<?php

namespace Tests\Unit;

use App\Support\Permission;
use PHPUnit\Framework\TestCase;

/** Same cases as packages/authz matcher: exact keys, trailing wildcards, and deny beating grant. */
class PermissionTest extends TestCase
{
    public function test_exact_and_wildcard_grants(): void
    {
        $this->assertTrue(Permission::allows('audit.log.view', ['audit.log.view']));
        $this->assertTrue(Permission::allows('audit.log.view', ['audit.*']));
        $this->assertTrue(Permission::allows('audit.log.view', ['*']));
        $this->assertFalse(Permission::allows('audit.log.view', ['audit.log']));
        $this->assertFalse(Permission::allows('audit.log.view', ['audit.log.export']));
        $this->assertFalse(Permission::allows('audit.log.view', []));
    }

    public function test_deny_beats_any_grant(): void
    {
        $this->assertFalse(Permission::allows('audit.log.view', ['*'], ['audit.log.view']));
        $this->assertFalse(Permission::allows('audit.log.view', ['audit.log.view'], ['audit.*']));
        $this->assertTrue(Permission::allows('audit.log.view', ['audit.*'], ['audit.log.export']));
    }
}
