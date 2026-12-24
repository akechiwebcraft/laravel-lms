<?php

namespace Tests\Unit;

use App\Http\Controllers\CrmController;
use App\Http\Controllers\PlacementController;
use App\Support\Money;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\TestCase;

/** The pure rules ported from packages/contracts, with the same cases the NestJS specs use. */
class Phase3RulesTest extends TestCase
{
    public function test_phone_and_email_normalise_for_duplicate_matching(): void
    {
        $this->assertSame('9876543210', CrmController::normalizePhone('+91 98765-43210'));
        $this->assertSame('9876543210', CrmController::normalizePhone('09876543210'));
        $this->assertSame('12345', CrmController::normalizePhone('123-45'));
        $this->assertNull(CrmController::normalizePhone(' - '));
        $this->assertSame('priya@example.com', CrmController::normalizeEmail('  Priya@Example.COM '));
        $this->assertNull(CrmController::normalizeEmail(''));
    }

    public function test_follow_up_state(): void
    {
        $now = CarbonImmutable::parse('2026-12-17T12:00:00Z');
        $this->assertSame('OVERDUE', CrmController::followUpState('2026-12-16 09:00:00', null, $now));
        $this->assertSame('DUE_TODAY', CrmController::followUpState('2026-12-17 09:00:00', null, $now));
        $this->assertSame('DUE_TODAY', CrmController::followUpState('2026-12-17 18:00:00', null, $now));
        $this->assertSame('UPCOMING', CrmController::followUpState('2026-12-18 09:00:00', null, $now));
        $this->assertSame('DONE', CrmController::followUpState('2026-12-16 09:00:00', '2026-12-16 10:00:00', $now));
    }

    public function test_lead_csv_import_reads_headers_in_any_order_and_reports_bad_lines(): void
    {
        [$rows, $errors] = CrmController::parseImportCsv("Phone,Full name,Email\n99999,Amit,\n,Ravi,bad\n,,x@y.z\n");
        $this->assertSame([['line' => 2, 'name' => 'Amit', 'email' => null, 'phone' => '99999', 'sourceDetail' => null]], $rows);
        $this->assertSame([3, 4], array_column($errors, 'line'));
        [$rows] = CrmController::parseImportCsv("Amit,amit@x.com,\n");
        $this->assertSame('amit@x.com', $rows[0]['email']);
    }

    public function test_placement_funnel_counts_every_stage_a_candidate_passed(): void
    {
        $funnel = PlacementController::placementFunnel([
            ['stage' => 'REJECTED', 'furthest' => 'INTERVIEWED'],
            ['stage' => 'JOINED', 'furthest' => 'JOINED'],
            ['stage' => 'WITHDRAWN', 'furthest' => 'APPLIED'],
        ]);
        $this->assertSame([3, 2, 2, 1, 1], array_column($funnel['stages'], 'reached'));
        $this->assertSame([1, 1, 33], [$funnel['rejected'], $funnel['withdrawn'], $funnel['placementRate']]);
        $this->assertSame('OFFERED', PlacementController::furthestStage('OFFERED', 'REJECTED'));
        $this->assertSame('OFFERED', PlacementController::furthestStage('SHORTLISTED', 'OFFERED'));
    }

    public function test_panel_scores_round_like_javascript(): void
    {
        $this->assertSame(4.3, PlacementController::scorecardScore([['weight' => 2, 'score' => 4], ['weight' => 1, 'score' => 5]]));
        $agg = PlacementController::panelAggregate([
            ['recommendation' => 'STRONG_YES', 'ratings' => [['weight' => 2, 'score' => 4], ['weight' => 1, 'score' => 5]]],
            ['recommendation' => 'NO', 'ratings' => [['weight' => 1, 'score' => 2]]],
        ], 3);
        $this->assertSame(['score' => 3.2, 'recommendation' => 'YES', 'submitted' => 2, 'expected' => 3], $agg);
        // A tie between YES (3) and NO (2) is 2.5: ceil(mean - 0.5) settles it on the cautious side.
        $this->assertSame('NO', PlacementController::panelAggregate([
            ['recommendation' => 'YES', 'ratings' => []], ['recommendation' => 'NO', 'ratings' => []],
        ], 2)['recommendation']);
        $this->assertSame(66.7, PlacementController::candidatePercent([['total' => 20, 'outOf' => 30, 'percent' => 66.7], ['total' => 0, 'outOf' => 0, 'percent' => null]]));
    }

    public function test_discounts_split_by_largest_remainder_and_never_lose_a_paisa(): void
    {
        $this->assertSame([34, 33, 33], Money::allocate(100, [1, 1, 1]));
        $this->assertSame([100000, 15000], Money::allocate(115000, [1000000, 150000]));
        $totals = Money::invoiceTotals([['amountMinor' => 1000000, 'quantity' => 1, 'taxBasisPoints' => 1800], ['amountMinor' => 150000, 'quantity' => 1]],
            [['amountMinor' => 115000]]);
        $this->assertSame([1150000, 115000, 162000, 1197000], [$totals['subtotalMinor'], $totals['discountMinor'], $totals['taxMinor'], $totals['totalMinor']]);
        $this->assertSame('INV-2026-000042', Money::invoiceNumber(2026, 42));
    }
}
