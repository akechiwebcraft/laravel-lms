<?php

namespace Tests\Unit;

use App\Support\Phone;
use PHPUnit\Framework\TestCase;

/** Mirrors packages/contracts/src/auth/phone.spec.ts. */
class PhoneTest extends TestCase
{
    public function test_normalises_indian_and_international_numbers(): void
    {
        $this->assertSame('+918502854812', Phone::toE164('8502854812'));
        $this->assertSame('+918502854812', Phone::toE164('085028 54812'));
        $this->assertSame('+918502854812', Phone::toE164('91-85028-54812'));
        $this->assertSame('+918502854812', Phone::toE164('+91 85028 54812'));
        $this->assertSame('+447911123456', Phone::toE164('+44 7911 123456'));
    }

    public function test_rejects_numbers_that_cannot_be_a_mobile(): void
    {
        $this->assertNull(Phone::toE164('12345'));
        $this->assertNull(Phone::toE164('5502854812')); // Indian mobiles start 6–9
        $this->assertNull(Phone::toE164('abcdefghij'));
        $this->assertNull(Phone::toE164(''));
    }
}
