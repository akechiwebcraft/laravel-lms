<?php

namespace Tests\Unit;

use App\Http\Controllers\LiveController;
use App\Http\Controllers\NoteQaController;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\TestCase;

/** The pure rules phase 4b shares with packages/contracts (live.schema.ts, note.schema.ts). */
class Phase4bRulesTest extends TestCase
{
    public function test_a_daily_series_steps_one_day_and_a_bare_weekly_series_seven(): void
    {
        $s = CarbonImmutable::parse('2027-01-04T10:00:00Z');
        $dates = fn ($occ) => array_map(fn ($o) => $o[0]->toDateString().'/'.$o[1]->format('H:i'), $occ);
        $this->assertSame(['2027-01-04/11:30', '2027-01-05/11:30', '2027-01-06/11:30'],
            $dates(LiveController::expandSeries($s, $s->addMinutes(90), ['frequency' => 'DAILY', 'count' => 3])));
        $this->assertSame(['2027-01-04/11:30', '2027-01-11/11:30'],
            $dates(LiveController::expandSeries($s, $s->addMinutes(90), ['frequency' => 'WEEKLY', 'daysOfWeek' => [], 'count' => 2])));
        // Friday and Sunday only, starting on a Monday: the first occurrence is kept as given.
        $this->assertSame(['2027-01-04/11:30', '2027-01-08/11:30', '2027-01-10/11:30'],
            $dates(LiveController::expandSeries($s, $s->addMinutes(90), ['frequency' => 'WEEKLY', 'daysOfWeek' => [5, 0, 5], 'count' => 3])));
    }

    public function test_attendance_percent_ignores_unmarked_and_excused(): void
    {
        $this->assertNull(LiveController::attendancePercent([null, null]));
        $this->assertNull(LiveController::attendancePercent(['EXCUSED']));
        $this->assertSame(66.7, LiveController::attendancePercent(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED', null]));
        $this->assertEquals(100, LiveController::attendancePercent(['LATE']));
    }

    public function test_joining_opens_fifteen_minutes_early_and_closes_at_the_end(): void
    {
        $start = CarbonImmutable::parse('2027-01-04T10:00:00Z');
        $end = $start->addHour();
        $this->assertSame('This class has not opened yet', LiveController::joinBlocker('SCHEDULED', $start, $end, $start->subMinutes(16)));
        $this->assertNull(LiveController::joinBlocker('SCHEDULED', $start, $end, $start->subMinutes(15)));
        $this->assertSame('This class has ended', LiveController::joinBlocker('SCHEDULED', $start, $end, $end->addSecond()));
        $this->assertSame('This class was cancelled', LiveController::joinBlocker('CANCELLED', $start, $end, $start));
    }

    public function test_note_timestamps_format_like_the_contract(): void
    {
        $this->assertSame('0:05', NoteQaController::stamp(5));
        $this->assertSame('12:00', NoteQaController::stamp(720));
        $this->assertSame('1:02:05', NoteQaController::stamp(3725));
    }
}
