<?php

namespace App\Support;

use Carbon\CarbonImmutable;

/**
 * Port of packages/contracts/src/finance/finance.schema.ts: integer minor units only
 * (CLAUDE.md rule 8). Discounts are spread over lines by largest remainder and tax is
 * charged on what is left of each line.
 */
final class Money
{
    public const AGEING = ['CURRENT', 'DAYS_1_30', 'DAYS_31_60', 'DAYS_61_90', 'DAYS_90_PLUS'];

    /**
     * @param  list<array{amountMinor: int, quantity: int, taxBasisPoints: int}>  $lines
     * @param  list<array{amountMinor: int}>  $discounts
     */
    public static function invoiceTotals(array $lines, array $discounts): array
    {
        $lineTotals = array_map(fn ($l) => $l['amountMinor'] * $l['quantity'], $lines);
        $subtotal = array_sum($lineTotals);
        $asked = array_sum(array_column($discounts, 'amountMinor'));
        $discount = max(0, min($asked, $subtotal));
        $shares = self::allocate($discount, $lineTotals);
        $perLine = [];
        foreach ($lineTotals as $i => $total) {
            $share = $shares[$i] ?? 0;
            $perLine[] = ['lineTotalMinor' => $total, 'discountMinor' => $share,
                'taxMinor' => self::jsRound(($total - $share) * ($lines[$i]['taxBasisPoints'] ?? 0) / 10000)];
        }
        $taxable = $subtotal - $discount;
        $tax = array_sum(array_column($perLine, 'taxMinor'));

        return ['subtotalMinor' => $subtotal, 'discountMinor' => $discount, 'taxableMinor' => $taxable,
            'taxMinor' => $tax, 'totalMinor' => $taxable + $tax, 'lines' => $perLine];
    }

    /** @return list<int> */
    public static function allocate(int $amount, array $weights): array
    {
        $total = array_sum($weights);
        if ($amount === 0 || $total <= 0) {
            return array_map(fn () => 0, $weights);
        }
        $shares = array_map(fn ($w) => intdiv($amount * $w, $total), $weights);
        $remainder = $amount - array_sum($shares);
        $order = array_keys($weights);
        // Stable, like Array.prototype.sort: equal weights keep their order.
        usort($order, fn ($a, $b) => $weights[$b] <=> $weights[$a] ?: $a <=> $b);
        foreach ($order as $i) {
            if ($remainder <= 0) {
                break;
            }
            $shares[$i]++;
            $remainder--;
        }

        return $shares;
    }

    public static function discountAmount(?int $percentOff, ?int $amountOffMinor, int $subtotal): int
    {
        if ($percentOff !== null) {
            return min($subtotal, self::jsRound($subtotal * $percentOff / 100));
        }
        if ($amountOffMinor !== null) {
            return min($subtotal, $amountOffMinor);
        }

        return 0;
    }

    public static function couponBlocker(object $c, string $currency, CarbonImmutable $now): ?string
    {
        if (! $c->is_active) {
            return 'That coupon is no longer active';
        }
        if ($c->starts_at && $now->lt(CarbonImmutable::parse($c->starts_at, 'UTC'))) {
            return 'That coupon is not valid yet';
        }
        if ($c->ends_at && $now->gt(CarbonImmutable::parse($c->ends_at, 'UTC'))) {
            return 'That coupon has expired';
        }
        if ($c->max_redemptions !== null && (int) $c->redeemed_count >= (int) $c->max_redemptions) {
            return 'That coupon has been fully redeemed';
        }
        if ($c->currency !== $currency) {
            return 'That coupon is for a different currency';
        }

        return null;
    }

    public static function outstanding(int $total, int $paid, int $refunded): int
    {
        return max(0, $total - $paid + $refunded);
    }

    public static function statusFor(string $current, int $total, int $paid, int $refunded, ?string $dueAt, CarbonImmutable $now): string
    {
        if ($current === 'DRAFT' || $current === 'VOID') {
            return $current;
        }
        $due = self::outstanding($total, $paid, $refunded);
        if ($due === 0 && $total > 0) {
            return 'PAID';
        }
        if ($paid > 0 && $due > 0) {
            return 'PART_PAID';
        }
        if ($dueAt && $now->gt(CarbonImmutable::parse($dueAt, 'UTC'))) {
            return 'OVERDUE';
        }

        return 'ISSUED';
    }

    public static function ageingBucket(?string $dueAt, CarbonImmutable $now): string
    {
        if (! $dueAt) {
            return 'CURRENT';
        }
        $days = self::daysPast($dueAt, $now);

        return match (true) {
            $days <= 0 => 'CURRENT',
            $days <= 30 => 'DAYS_1_30',
            $days <= 60 => 'DAYS_31_60',
            $days <= 90 => 'DAYS_61_90',
            default => 'DAYS_90_PLUS',
        };
    }

    public static function daysPast(string $dueAt, CarbonImmutable $now): int
    {
        $ms = $now->getTimestampMs() - CarbonImmutable::parse($dueAt, 'UTC')->getTimestampMs();

        return (int) floor($ms / 86400000);
    }

    public static function invoiceNumber(int $year, int $sequence): string
    {
        return sprintf('INV-%d-%06d', $year, $sequence);
    }

    /** Math.round: halves go up, also for negatives. */
    public static function jsRound(float|int $v): int
    {
        return (int) floor($v + 0.5);
    }
}
