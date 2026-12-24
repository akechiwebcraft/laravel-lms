<?php

namespace Tests\Unit;

use App\Http\Controllers\CourseController;
use App\Support\Reports;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\TestCase;

/** The pure rules phase 4c-1 shares with packages/contracts (version.schema.ts, report.schema.ts). */
class Phase4c1RulesTest extends TestCase
{
    private function snap(array $course, array $modules): array
    {
        return ['course' => $course + ['title' => 'T', 'slug' => 't', 'summary' => null, 'description' => null, 'level' => 'BEGINNER', 'language' => 'en',
            'priceMinor' => 0, 'currency' => 'INR', 'durationMinutes' => null, 'categoryId' => null, 'customFields' => []], 'modules' => $modules];
    }

    public function test_version_diff_aligns_by_position_and_names_what_changed(): void
    {
        $lesson = fn (string $title, array $o = []) => $o + ['title' => $title, 'kind' => 'TEXT', 'contentRef' => null, 'body' => null, 'durationMinutes' => null, 'isPreview' => false, 'position' => 0];
        $a = $this->snap(['priceMinor' => 0, 'customFields' => ['grade' => 5]], [['title' => 'M', 'summary' => null, 'position' => 0,
            'units' => [['title' => 'U', 'position' => 0, 'lessons' => [$lesson('L'), $lesson('Gone')]]]]]);
        $b = $this->snap(['priceMinor' => 500, 'customFields' => ['grade' => [5, 6]]], [['title' => 'M', 'summary' => 'now', 'position' => 0,
            'units' => [['title' => 'U2', 'position' => 0, 'lessons' => [$lesson('L', ['kind' => 'VIDEO', 'body' => 'x', 'durationMinutes' => 5, 'isPreview' => true])]]]]]);
        $diff = CourseController::diffVersions($a, $b, 1, 2);
        $this->assertSame([['field' => 'priceMinor', 'from' => '0', 'to' => '500'], ['field' => 'grade', 'from' => '5', 'to' => '[5,6]']], $diff['metadata']);
        $this->assertSame([
            ['path' => 'Module “M”', 'change' => 'modified', 'detail' => 'summary changed'],
            ['path' => 'Module “M” › Unit “U2”', 'change' => 'modified', 'detail' => 'title: “U” → “U2”'],
            ['path' => 'Module “M” › Unit “U2” › Lesson “L”', 'change' => 'modified', 'detail' => 'kind: TEXT → VIDEO; reading added; duration: ∅ → 5; preview: false → true'],
            ['path' => 'Module “M” › Unit “U2” › Lesson “Gone”', 'change' => 'removed', 'detail' => ''],
        ], $diff['outline']);
        $this->assertTrue(CourseController::diffVersions($a, $a, 1, 1)['identical']);
    }

    public function test_report_csv_quotes_and_prints_money_in_major_units(): void
    {
        $csv = Reports::toCsv(['columns' => [['key' => 'name', 'type' => 'string'], ['key' => 'amountMinor', 'type' => 'money']],
            'rows' => [(object) ['name' => 'A, "B"', 'amountMinor' => 123456], (object) ['name' => null, 'amountMinor' => null]]]);
        $this->assertSame("name,amountMinor\r\n\"A, \"\"B\"\"\",1234.56\r\n,\r\n", $csv);
    }

    public function test_a_schedule_is_due_one_seven_or_thirty_days_after_the_last_run(): void
    {
        $now = CarbonImmutable::parse('2027-01-31T00:00:00Z');
        $this->assertFalse(Reports::isScheduleDue('NONE', null, $now));
        $this->assertTrue(Reports::isScheduleDue('WEEKLY', null, $now));
        $this->assertTrue(Reports::isScheduleDue('DAILY', $now->subDay(), $now));
        $this->assertFalse(Reports::isScheduleDue('WEEKLY', $now->subDays(6), $now));
        $this->assertFalse(Reports::isScheduleDue('MONTHLY', $now->subDays(29), $now));
        $this->assertTrue(Reports::isScheduleDue('MONTHLY', $now->subDays(30), $now));
    }
}
