<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use App\Support\Money;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Fees and invoices (port of modules/finance): fee plans, numbered invoices with taxed lines,
 * coupons, scholarships and manual discounts, payments, refunds as credit notes, the learner's
 * own bills and the collections report with ageing. Money is integer minor units throughout.
 */
class FinanceController extends Controller
{
    private const METHODS = ['CASH', 'BANK_TRANSFER', 'CARD', 'UPI', 'CHEQUE', 'GATEWAY'];

    private const STATUSES = ['DRAFT', 'ISSUED', 'PAID', 'PART_PAID', 'VOID', 'OVERDUE'];

    private const CURRENCY = ['regex:/^[A-Z]{3}$/'];

    // ---- fee plans ------------------------------------------------------------------------

    public function feePlans(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'fee_plans')->orderBy('name')->get();

        return response()->json($rows->map(fn ($p) => $this->presentFeePlan($request, $p))->values()->all());
    }

    public function storeFeePlan(Request $request): JsonResponse
    {
        $dto = $request->validate($this->feePlanRules(true));
        $this->courseOr404($request, $dto['courseId'] ?? null);
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        DB::table('fee_plans')->insert([
            'id' => $id, 'tenant_id' => $auth->tenantId, 'course_id' => $dto['courseId'] ?? null, 'name' => $dto['name'],
            'description' => $dto['description'] ?? null, 'amount_minor' => $dto['amountMinor'], 'currency' => $dto['currency'] ?? 'INR',
            'interval' => $dto['interval'] ?? 'ONE_OFF', 'installments' => $dto['installments'] ?? 1, 'created_by' => $auth->userId, 'updated_at' => now(),
        ]);

        return response()->json($this->presentFeePlan($request, $this->findOr404($request, 'fee_plans', $id, 'Fee plan not found')), 201);
    }

    public function updateFeePlan(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'fee_plans', $id, 'Fee plan not found');
        $dto = $request->validate($this->feePlanRules(false));
        $map = ['name' => 'name', 'description' => 'description', 'courseId' => 'course_id', 'amountMinor' => 'amount_minor',
            'currency' => 'currency', 'interval' => 'interval', 'installments' => 'installments'];
        $values = [];
        foreach ($map as $key => $column) {
            if (array_key_exists($key, $dto)) {
                $values[$column] = $dto[$key];
            }
        }
        DB::table('fee_plans')->where('id', $id)->update($values + ['updated_at' => now()]);

        return response()->json($this->presentFeePlan($request, $this->findOr404($request, 'fee_plans', $id, 'Fee plan not found')));
    }

    public function destroyFeePlan(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'fee_plans', $id, 'Fee plan not found');
        DB::table('fee_plans')->where('id', $id)->update(['deleted_at' => now(), 'updated_at' => now()]);

        return response()->json(['deleted' => true]);
    }

    private function feePlanRules(bool $create): array
    {
        $req = $create ? 'required' : 'sometimes';

        return [
            'name' => [$req, 'string', 'min:3', 'max:160'],
            'description' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'courseId' => ['sometimes', 'nullable', 'uuid'],
            'amountMinor' => [$req, 'integer', 'min:0'],
            'currency' => ['sometimes', 'string', 'size:3', ...self::CURRENCY],
            'interval' => ['sometimes', 'in:ONE_OFF,MONTHLY,TERM'],
            'installments' => ['sometimes', 'integer', 'min:1', 'max:60'],
        ];
    }

    // ---- invoices -------------------------------------------------------------------------

    public function index(Request $request): JsonResponse
    {
        $q = $request->validate([
            'status' => ['sometimes', 'in:'.implode(',', self::STATUSES)],
            'userId' => ['sometimes', 'uuid'],
            'courseId' => ['sometimes', 'uuid'],
            'page' => ['sometimes', 'integer', 'min:1'],
            'pageSize' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);
        $page = (int) ($q['page'] ?? 1);
        $pageSize = (int) ($q['pageSize'] ?? 20);
        $filtered = fn () => $this->scoped($request, 'invoices', false)
            ->when($q['status'] ?? null, fn ($w, $v) => $w->where('status', $v))
            ->when($q['userId'] ?? null, fn ($w, $v) => $w->where('user_id', $v))
            ->when($q['courseId'] ?? null, fn ($w, $v) => $w->where('course_id', $v));

        $now = CarbonImmutable::now();
        $summary = ['billedMinor' => 0, 'collectedMinor' => 0, 'outstandingMinor' => 0];
        foreach ($this->details($request, $filtered()->get()) as $inv) {
            if ($inv->status === 'VOID' || $inv->status === 'DRAFT') {
                continue;
            }
            $m = $this->moneyOf($inv);
            $summary['billedMinor'] += $m['totalMinor'];
            $summary['collectedMinor'] += $m['paidMinor'] - $m['refundedMinor'];
            $summary['outstandingMinor'] += $m['dueMinor'];
        }
        $rows = $filtered()->orderByDesc('created_at')->offset(($page - 1) * $pageSize)->limit($pageSize)->get();

        return response()->json([
            'items' => array_map(fn ($i) => $this->presentInvoice($i, $now), $this->details($request, $rows)),
            'page' => $page, 'pageSize' => $pageSize, 'total' => $filtered()->count(), 'summary' => $summary,
        ]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return response()->json($this->presentInvoice($this->load($request, $id), CarbonImmutable::now()));
    }

    public function store(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'userId' => ['required', 'uuid'],
            'feePlanId' => ['sometimes', 'nullable', 'uuid'],
            'courseId' => ['sometimes', 'nullable', 'uuid'],
            'lines' => ['required', 'array', 'min:1', 'max:50'],
            'lines.*.description' => ['required', 'string', 'min:1', 'max:300'],
            'lines.*.amountMinor' => ['required', 'integer'],
            'lines.*.quantity' => ['sometimes', 'integer', 'min:1', 'max:1000'],
            'lines.*.taxRateId' => ['sometimes', 'nullable', 'uuid'],
            'currency' => ['sometimes', 'string', 'size:3', ...self::CURRENCY],
            'dueAt' => ['sometimes', 'nullable', 'date'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ]);
        $this->learnerOr404($request, $dto['userId']);
        $this->courseOr404($request, $dto['courseId'] ?? null);
        $rateIds = array_values(array_unique(array_filter(array_map(fn ($l) => $l['taxRateId'] ?? null, $dto['lines']))));
        $rates = $this->scoped($request, 'tax_rates', false)->whereIn('id', $rateIds)->get()->keyBy('id');
        if (count($rates) !== count($rateIds)) {
            throw ApiProblem::notFound('Tax rate not found');
        }

        $auth = $this->auth($request);
        $now = CarbonImmutable::now();
        $year = (int) $now->year;
        $id = (string) Str::uuid();
        try {
            DB::transaction(function () use ($auth, $dto, $rates, $year, $id, $now) {
                // Lock the year's numbering so two clerks never get the same number.
                $last = DB::table('invoices')->where('tenant_id', $auth->tenantId)->where('year', $year)->lockForUpdate()->max('sequence');
                $sequence = (int) $last + 1;
                DB::table('invoices')->insert([
                    'id' => $id, 'tenant_id' => $auth->tenantId, 'number' => Money::invoiceNumber($year, $sequence), 'year' => $year,
                    'sequence' => $sequence, 'user_id' => $dto['userId'], 'course_id' => $dto['courseId'] ?? null, 'fee_plan_id' => $dto['feePlanId'] ?? null,
                    'status' => 'DRAFT', 'currency' => $dto['currency'] ?? 'INR', 'notes' => $dto['notes'] ?? null,
                    'due_at' => isset($dto['dueAt']) ? CarbonImmutable::parse($dto['dueAt'])->utc() : null, 'created_by' => $auth->userId,
                    'created_at' => $now, 'updated_at' => $now,
                ]);
                foreach ($dto['lines'] as $i => $line) {
                    $rate = isset($line['taxRateId']) ? $rates[$line['taxRateId']] : null;
                    DB::table('invoice_lines')->insert([
                        'id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId, 'invoice_id' => $id, 'description' => $line['description'],
                        'amount_minor' => $line['amountMinor'], 'quantity' => $line['quantity'] ?? 1, 'tax_rate_id' => $rate?->id,
                        'tax_rate_name' => $rate?->name, 'tax_basis_points' => (int) ($rate?->basis_points ?? 0),
                        'created_at' => $now->addMilliseconds($i),
                    ]);
                }
            });
        } catch (\Illuminate\Database\UniqueConstraintViolationException) {
            throw ApiProblem::conflict('Another invoice was numbered at the same moment — please try again');
        }

        return response()->json($this->presentInvoice($this->load($request, $id), $now), 201);
    }

    public function issue(Request $request, string $id): JsonResponse
    {
        $inv = $this->load($request, $id);
        if ($inv->status !== 'DRAFT') {
            throw ApiProblem::badRequest('Only a draft invoice can be issued');
        }
        if (! $inv->lines) {
            throw ApiProblem::badRequest('An invoice needs at least one line');
        }
        $now = CarbonImmutable::now();
        DB::table('invoices')->where('id', $id)->update(['status' => 'ISSUED', 'issued_at' => $now, 'updated_at' => $now]);

        return response()->json($this->presentInvoice($this->load($request, $id), $now));
    }

    public function void(Request $request, string $id): JsonResponse
    {
        $inv = $this->load($request, $id);
        if ($inv->payments) {
            throw ApiProblem::conflict('This invoice has payments against it — refund them before voiding it');
        }
        DB::table('invoices')->where('id', $id)->update(['status' => 'VOID', 'updated_at' => now()]);

        return response()->json($this->presentInvoice($this->load($request, $id), CarbonImmutable::now()));
    }

    public function recordPayment(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate([
            'amountMinor' => ['required', 'integer', 'min:1'],
            'method' => ['required', 'in:'.implode(',', self::METHODS)],
            'reference' => ['sometimes', 'nullable', 'string', 'max:200'],
            'paidAt' => ['sometimes', 'nullable', 'date'],
            'note' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ]);
        $auth = $this->auth($request);
        $now = CarbonImmutable::now();
        DB::transaction(function () use ($request, $id, $dto, $auth, $now) {
            DB::table('invoices')->where('id', $id)->lockForUpdate()->first();
            $inv = $this->load($request, $id);
            if ($inv->status === 'DRAFT') {
                throw ApiProblem::badRequest('Issue the invoice before recording a payment');
            }
            if ($inv->status === 'VOID') {
                throw ApiProblem::badRequest('This invoice has been voided');
            }
            $due = $this->moneyOf($inv)['dueMinor'];
            if ($dto['amountMinor'] > $due) {
                throw ApiProblem::badRequest("That is more than the {$due} outstanding on this invoice");
            }
            DB::table('payments')->insert([
                'id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId, 'invoice_id' => $id, 'amount_minor' => $dto['amountMinor'],
                'method' => $dto['method'], 'reference' => $dto['reference'] ?? null, 'note' => $dto['note'] ?? null,
                'paid_at' => isset($dto['paidAt']) ? CarbonImmutable::parse($dto['paidAt'])->utc() : $now, 'recorded_by' => $auth->userId, 'created_at' => $now,
            ]);
        });

        return response()->json($this->refreshStatus($request, $id, $now));
    }

    public function refund(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate([
            'amountMinor' => ['required', 'integer', 'min:1'],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);
        $auth = $this->auth($request);
        $now = CarbonImmutable::now();
        DB::transaction(function () use ($request, $id, $dto, $auth, $now) {
            DB::table('invoices')->where('id', $id)->lockForUpdate()->first();
            $m = $this->moneyOf($this->load($request, $id));
            $refundable = $m['paidMinor'] - $m['refundedMinor'];
            if ($dto['amountMinor'] > $refundable) {
                throw ApiProblem::badRequest("Only {$refundable} can still be refunded on this invoice");
            }
            DB::table('credit_notes')->insert([
                'id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId, 'invoice_id' => $id, 'amount_minor' => $dto['amountMinor'],
                'reason' => $dto['reason'], 'issued_by' => $auth->userId, 'issued_at' => $now,
            ]);
        });

        return response()->json($this->refreshStatus($request, $id, $now));
    }

    // ---- tax rates, coupons, scholarships -------------------------------------------------

    public function taxRates(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'tax_rates', false)
            ->when($request->query('includeArchived') !== 'true', fn ($q) => $q->where('is_archived', 0))->orderBy('name')->get();

        return response()->json(['items' => $rows->map(fn ($r) => $this->presentTaxRate($r))->values()->all()]);
    }

    public function storeTaxRate(Request $request): JsonResponse
    {
        $dto = $this->taxRateDto($request);
        $id = (string) Str::uuid();
        DB::table('tax_rates')->insert($dto + ['id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'updated_at' => now()]);

        return response()->json($this->presentTaxRate($this->findOr404($request, 'tax_rates', $id, 'Tax rate not found', false)), 201);
    }

    public function updateTaxRate(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'tax_rates', $id, 'Tax rate not found', false);
        DB::table('tax_rates')->where('id', $id)->update($this->taxRateDto($request) + ['updated_at' => now()]);

        return response()->json($this->presentTaxRate($this->findOr404($request, 'tax_rates', $id, 'Tax rate not found', false)));
    }

    private function taxRateDto(Request $request): array
    {
        $dto = $request->validate([
            'name' => ['required', 'string', 'min:1', 'max:120'],
            'basisPoints' => ['required', 'integer', 'min:0', 'max:10000'],
            'registration' => ['sometimes', 'nullable', 'string', 'max:60'],
            'isArchived' => ['sometimes', 'boolean'],
        ]);

        return ['name' => $dto['name'], 'basis_points' => $dto['basisPoints'], 'registration' => $dto['registration'] ?? null,
            'is_archived' => ($dto['isArchived'] ?? false) ? 1 : 0];
    }

    public function coupons(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'coupons', false)->orderByDesc('created_at')->get();

        return response()->json(['items' => $rows->map(fn ($c) => $this->presentCoupon($c))->values()->all()]);
    }

    public function storeCoupon(Request $request): JsonResponse
    {
        $values = $this->couponDto($request);
        if ($this->couponByCode($request, $values['code'])) {
            throw ApiProblem::conflict('A coupon with that code already exists');
        }
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        DB::table('coupons')->insert($values + ['id' => $id, 'tenant_id' => $auth->tenantId, 'created_by' => $auth->userId, 'updated_at' => now()]);

        return response()->json($this->presentCoupon($this->findOr404($request, 'coupons', $id, 'Coupon not found', false)), 201);
    }

    public function updateCoupon(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'coupons', $id, 'Coupon not found', false);
        $values = $this->couponDto($request);
        $clash = $this->couponByCode($request, $values['code']);
        if ($clash && $clash->id !== $id) {
            throw ApiProblem::conflict('A coupon with that code already exists');
        }
        DB::table('coupons')->where('id', $id)->update($values + ['updated_at' => now()]);

        return response()->json($this->presentCoupon($this->findOr404($request, 'coupons', $id, 'Coupon not found', false)));
    }

    private function couponDto(Request $request): array
    {
        $dto = $request->validate([
            'code' => ['required', 'string', 'min:3', 'max:40'],
            'description' => ['sometimes', 'nullable', 'string', 'max:500'],
            ...$this->discountValueRules(),
            'currency' => ['sometimes', 'string', 'size:3', ...self::CURRENCY],
            'startsAt' => ['sometimes', 'nullable', 'date'],
            'endsAt' => ['sometimes', 'nullable', 'date'],
            'maxRedemptions' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:1000000'],
            'isActive' => ['sometimes', 'boolean'],
        ]);
        $this->checkDiscountValue($dto);

        return [
            'code' => strtoupper(trim($dto['code'])), 'description' => $dto['description'] ?? null,
            'percent_off' => $dto['percentOff'] ?? null, 'amount_off_minor' => $dto['amountOffMinor'] ?? null, 'currency' => $dto['currency'] ?? 'INR',
            'starts_at' => self::at($dto['startsAt'] ?? null), 'ends_at' => self::at($dto['endsAt'] ?? null),
            'max_redemptions' => $dto['maxRedemptions'] ?? null, 'is_active' => ($dto['isActive'] ?? true) ? 1 : 0,
        ];
    }

    public function scholarships(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'scholarships', false)
            ->when($request->query('userId'), fn ($q, $v) => $q->where('user_id', $v))->orderByDesc('created_at')->get();
        $names = DB::table('users')->whereIn('id', $rows->pluck('user_id')->unique())->pluck('name', 'id');

        return response()->json(['items' => $rows->map(fn ($s) => $this->presentScholarship($request, $s, $names[$s->user_id] ?? null))->values()->all()]);
    }

    public function storeScholarship(Request $request): JsonResponse
    {
        $values = $this->scholarshipDto($request);
        $learner = $this->learnerOr404($request, $values['user_id']);
        $this->courseOr404($request, $values['course_id']);
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        DB::table('scholarships')->insert($values + ['id' => $id, 'tenant_id' => $auth->tenantId, 'awarded_by' => $auth->userId, 'updated_at' => now()]);

        return response()->json($this->presentScholarship($request, $this->findOr404($request, 'scholarships', $id, 'Scholarship not found', false), $learner->name), 201);
    }

    public function updateScholarship(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'scholarships', $id, 'Scholarship not found', false);
        $values = $this->scholarshipDto($request);
        $learner = $this->learnerOr404($request, $values['user_id']);
        $this->courseOr404($request, $values['course_id']);
        DB::table('scholarships')->where('id', $id)->update($values + ['updated_at' => now()]);

        return response()->json($this->presentScholarship($request, $this->findOr404($request, 'scholarships', $id, 'Scholarship not found', false), $learner->name));
    }

    private function scholarshipDto(Request $request): array
    {
        $dto = $request->validate([
            'userId' => ['required', 'uuid'],
            'name' => ['required', 'string', 'min:1', 'max:160'],
            ...$this->discountValueRules(),
            'currency' => ['sometimes', 'string', 'size:3', ...self::CURRENCY],
            'courseId' => ['sometimes', 'nullable', 'uuid'],
            'startsAt' => ['sometimes', 'nullable', 'date'],
            'endsAt' => ['sometimes', 'nullable', 'date'],
            'note' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'isActive' => ['sometimes', 'boolean'],
        ]);
        $this->checkDiscountValue($dto);

        return [
            'user_id' => $dto['userId'], 'name' => $dto['name'], 'percent_off' => $dto['percentOff'] ?? null,
            'amount_off_minor' => $dto['amountOffMinor'] ?? null, 'currency' => $dto['currency'] ?? 'INR', 'course_id' => $dto['courseId'] ?? null,
            'starts_at' => self::at($dto['startsAt'] ?? null), 'ends_at' => self::at($dto['endsAt'] ?? null), 'note' => $dto['note'] ?? null,
            'is_active' => ($dto['isActive'] ?? true) ? 1 : 0,
        ];
    }

    private function discountValueRules(): array
    {
        return [
            'percentOff' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:100'],
            'amountOffMinor' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ];
    }

    private function checkDiscountValue(array $dto): void
    {
        if (isset($dto['percentOff']) === isset($dto['amountOffMinor'])) {
            throw \Illuminate\Validation\ValidationException::withMessages(['percentOff' => 'Set either a percentage or a fixed amount, not both and not neither']);
        }
    }

    // ---- discounts on an invoice ----------------------------------------------------------

    public function applyDiscount(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate([
            'kind' => ['required', 'in:COUPON,SCHOLARSHIP,MANUAL'],
            'code' => ['required_if:kind,COUPON', 'string', 'min:1', 'max:40'],
            'scholarshipId' => ['required_if:kind,SCHOLARSHIP', 'uuid'],
            'label' => ['required_if:kind,MANUAL', 'string', 'min:3', 'max:160'],
            'amountMinor' => ['required_if:kind,MANUAL', 'integer', 'min:1'],
        ]);
        $auth = $this->auth($request);
        $now = CarbonImmutable::now();

        DB::transaction(function () use ($request, $id, $dto, $auth, $now) {
            DB::table('invoices')->where('id', $id)->lockForUpdate()->first();
            $inv = $this->load($request, $id);
            if ($inv->status === 'VOID') {
                throw ApiProblem::badRequest('This invoice has been voided');
            }
            if ($inv->payments) {
                throw ApiProblem::conflict('This invoice has been paid against — issue a credit note rather than changing what was owed');
            }
            $m = $this->moneyOf($inv);
            $room = $m['subtotalMinor'] - $m['discountMinor'];
            if ($room <= 0) {
                throw ApiProblem::badRequest('This invoice is already fully discounted');
            }
            $row = ['id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId, 'invoice_id' => $id, 'applied_by' => $auth->userId, 'created_at' => $now];

            if ($dto['kind'] === 'MANUAL') {
                DB::table('invoice_discounts')->insert($row + ['kind' => 'MANUAL', 'label' => $dto['label'], 'amount_minor' => min($dto['amountMinor'], $room)]);

                return;
            }
            if ($dto['kind'] === 'COUPON') {
                $coupon = $this->couponByCode($request, $dto['code'], true);
                if (! $coupon) {
                    throw ApiProblem::notFound('No coupon with that code');
                }
                if ($blocked = Money::couponBlocker($coupon, $inv->currency, $now)) {
                    throw ApiProblem::badRequest($blocked);
                }
                if (collect($inv->discounts)->contains(fn ($d) => $d->coupon_id === $coupon->id)) {
                    throw ApiProblem::badRequest('That coupon is already on this invoice');
                }
                $amount = min($room, Money::discountAmount(self::intOrNull($coupon->percent_off), self::intOrNull($coupon->amount_off_minor), $m['subtotalMinor']));
                if ($amount <= 0) {
                    throw ApiProblem::badRequest('That coupon takes nothing off this invoice');
                }
                DB::table('invoice_discounts')->insert($row + ['kind' => 'COUPON', 'coupon_id' => $coupon->id, 'label' => $coupon->code, 'amount_minor' => $amount]);
                DB::table('coupons')->where('id', $coupon->id)->increment('redeemed_count');

                return;
            }
            $s = $this->scoped($request, 'scholarships', false)->where('id', $dto['scholarshipId'])->first();
            if (! $s) {
                throw ApiProblem::notFound('Scholarship not found');
            }
            $problem = match (true) {
                $s->user_id !== $inv->user_id => 'That scholarship belongs to a different learner',
                ! $s->is_active => 'That scholarship is no longer active',
                $s->starts_at && $now->lt(CarbonImmutable::parse($s->starts_at, 'UTC')) => 'That scholarship has not started',
                $s->ends_at && $now->gt(CarbonImmutable::parse($s->ends_at, 'UTC')) => 'That scholarship has ended',
                $s->currency !== $inv->currency => 'That scholarship is for a different currency',
                $s->course_id && $s->course_id !== $inv->course_id => 'That scholarship applies to a different course',
                collect($inv->discounts)->contains(fn ($d) => $d->scholarship_id === $s->id) => 'That scholarship is already on this invoice',
                default => null,
            };
            if ($problem) {
                throw ApiProblem::badRequest($problem);
            }
            $amount = min($room, Money::discountAmount(self::intOrNull($s->percent_off), self::intOrNull($s->amount_off_minor), $m['subtotalMinor']));
            if ($amount <= 0) {
                throw ApiProblem::badRequest('That scholarship takes nothing off this invoice');
            }
            DB::table('invoice_discounts')->insert($row + ['kind' => 'SCHOLARSHIP', 'scholarship_id' => $s->id, 'label' => $s->name, 'amount_minor' => $amount]);
        });

        return response()->json($this->refreshStatus($request, $id, $now));
    }

    public function removeDiscount(Request $request, string $id, string $discountId): JsonResponse
    {
        $now = CarbonImmutable::now();
        DB::transaction(function () use ($request, $id, $discountId) {
            $inv = $this->load($request, $id);
            if ($inv->payments) {
                throw ApiProblem::conflict('This invoice has been paid against — issue a credit note instead');
            }
            $discount = collect($inv->discounts)->firstWhere('id', $discountId);
            if (! $discount) {
                throw ApiProblem::notFound('Discount not found on this invoice');
            }
            DB::table('invoice_discounts')->where('id', $discountId)->delete();
            if ($discount->coupon_id) {
                DB::table('coupons')->where('id', $discount->coupon_id)->where('redeemed_count', '>', 0)->decrement('redeemed_count');
            }
        });

        return response()->json($this->refreshStatus($request, $id, $now));
    }

    // ---- report ---------------------------------------------------------------------------

    public function collections(Request $request): JsonResponse
    {
        $q = $request->validate(['from' => ['sometimes', 'date'], 'to' => ['sometimes', 'date'], 'courseId' => ['sometimes', 'uuid']]);
        $now = CarbonImmutable::now();
        $from = isset($q['from']) ? CarbonImmutable::parse($q['from'])->utc() : null;
        $to = isset($q['to']) ? CarbonImmutable::parse($q['to'])->utc() : null;
        $inWindow = fn (?string $at) => $at !== null && (! $from || ! CarbonImmutable::parse($at, 'UTC')->lt($from)) && (! $to || ! CarbonImmutable::parse($at, 'UTC')->gt($to));

        $rows = $this->scoped($request, 'invoices', false)->whereNotIn('status', ['DRAFT', 'VOID'])
            ->when($q['courseId'] ?? null, fn ($w, $v) => $w->where('course_id', $v))->get();
        $invoices = $this->details($request, $rows);
        $titles = DB::table('courses')->whereIn('id', $rows->pluck('course_id')->filter()->unique())->pluck('title', 'id');

        $billed = $collected = $refunded = $outstanding = 0;
        $byMethod = $byCourse = $taxByRate = $perLearner = [];
        $totals = array_fill_keys(Money::AGEING, 0);
        $currencies = [];
        foreach ($invoices as $inv) {
            $currencies[$inv->currency] = true;
            $m = $this->moneyOf($inv);
            $courseKey = $inv->course_id ?? '';
            $course = $byCourse[$courseKey] ?? ['courseTitle' => $titles[$inv->course_id] ?? null, 'billed' => 0, 'collected' => 0, 'outstanding' => 0];
            if ($inWindow($inv->issued_at ?? $inv->created_at)) {
                $billed += $m['totalMinor'];
                $course['billed'] += $m['totalMinor'];
                foreach ($inv->lines as $i => $line) {
                    $tax = $m['lines'][$i]['taxMinor'] ?? 0;
                    $bp = (int) $line->tax_basis_points;
                    if ($tax === 0 && $bp === 0) {
                        continue;
                    }
                    $name = $line->tax_rate_name ?? self::jsNumber($bp / 100).'%';
                    $taxByRate[$name] ??= ['basisPoints' => $bp, 'taxMinor' => 0];
                    $taxByRate[$name]['taxMinor'] += $tax;
                }
            }
            foreach ($inv->payments as $p) {
                if (! $inWindow($p->paid_at)) {
                    continue;
                }
                $amount = (int) $p->amount_minor;
                $collected += $amount;
                $course['collected'] += $amount;
                $byMethod[$p->method] ??= ['amountMinor' => 0, 'count' => 0];
                $byMethod[$p->method]['amountMinor'] += $amount;
                $byMethod[$p->method]['count']++;
            }
            foreach ($inv->creditNotes as $n) {
                if ($inWindow($n->issued_at)) {
                    $refunded += (int) $n->amount_minor;
                }
            }
            if ($m['dueMinor'] > 0) {
                $outstanding += $m['dueMinor'];
                $course['outstanding'] += $m['dueMinor'];
                $bucket = Money::ageingBucket($inv->due_at, $now);
                $totals[$bucket] += $m['dueMinor'];
                $learner = $perLearner[$inv->user_id] ?? ['buckets' => array_fill_keys(Money::AGEING, 0), 'outstanding' => 0, 'oldestDays' => null];
                $learner['buckets'][$bucket] += $m['dueMinor'];
                $learner['outstanding'] += $m['dueMinor'];
                if ($inv->due_at) {
                    $days = Money::daysPast($inv->due_at, $now);
                    if ($days > 0 && ($learner['oldestDays'] === null || $days > $learner['oldestDays'])) {
                        $learner['oldestDays'] = $days;
                    }
                }
                $perLearner[$inv->user_id] = $learner;
            }
            $byCourse[$courseKey] = $course;
        }
        $names = DB::table('users')->whereIn('id', array_keys($perLearner))->pluck('name', 'id');

        $methods = array_map(fn ($k, $v) => ['method' => $k] + $v, array_keys($byMethod), $byMethod);
        usort($methods, fn ($a, $b) => $b['amountMinor'] <=> $a['amountMinor']);
        $courses = array_map(fn ($k, $v) => ['courseId' => $k === '' ? null : $k, 'courseTitle' => $v['courseTitle'], 'billedMinor' => $v['billed'],
            'collectedMinor' => $v['collected'], 'outstandingMinor' => $v['outstanding']], array_keys($byCourse), $byCourse);
        usort($courses, fn ($a, $b) => $b['outstandingMinor'] <=> $a['outstandingMinor']);
        $taxes = array_map(fn ($k, $v) => ['name' => (string) $k] + $v, array_keys($taxByRate), $taxByRate);
        usort($taxes, fn ($a, $b) => $b['taxMinor'] <=> $a['taxMinor']);
        $ageRows = array_map(fn ($k, $v) => ['userId' => $k, 'learnerName' => $names[$k] ?? null, 'buckets' => $v['buckets'],
            'outstandingMinor' => $v['outstanding'], 'oldestDays' => $v['oldestDays']], array_keys($perLearner), $perLearner);
        usort($ageRows, fn ($a, $b) => (($b['oldestDays'] ?? -1) <=> ($a['oldestDays'] ?? -1)) ?: $b['outstandingMinor'] <=> $a['outstandingMinor']);

        return response()->json([
            'currency' => count($currencies) === 1 ? array_key_first($currencies) : 'INR',
            'from' => $from ? Iso::from($from) : null,
            'to' => $to ? Iso::from($to) : null,
            'billedMinor' => $billed, 'collectedMinor' => $collected, 'refundedMinor' => $refunded, 'outstandingMinor' => $outstanding,
            'byMethod' => $methods, 'byCourse' => $courses, 'taxByRate' => $taxes,
            'ageing' => ['totals' => $totals, 'rows' => $ageRows],
        ]);
    }

    // ---- the learner ----------------------------------------------------------------------

    public function mine(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'invoices', false)->where('user_id', $this->auth($request)->userId)
            ->where('status', '!=', 'DRAFT')->orderByDesc('created_at')->get();
        $now = CarbonImmutable::now();

        return response()->json(array_map(fn ($i) => $this->presentInvoice($i, $now), $this->details($request, $rows)));
    }

    public function mineOne(Request $request, string $id): JsonResponse
    {
        $row = $this->scoped($request, 'invoices', false)->where('id', $id)->where('user_id', $this->auth($request)->userId)->first();
        if (! $row || $row->status === 'DRAFT') {
            throw ApiProblem::notFound('Invoice not found');
        }

        return response()->json($this->presentInvoice($this->details($request, collect([$row]))[0], CarbonImmutable::now()));
    }

    // ---- loading and money ----------------------------------------------------------------

    private function load(Request $request, string $id): object
    {
        return $this->details($request, collect([$this->findOr404($request, 'invoices', $id, 'Invoice not found', false)]))[0];
    }

    /** Attaches lines, discounts, payments, credit notes and course title to each invoice. */
    private function details(Request $request, Collection $rows): array
    {
        $ids = $rows->pluck('id');
        $tenant = $this->auth($request)->tenantId;
        $child = fn (string $table, string $order) => DB::table($table)->where('tenant_id', $tenant)->whereIn('invoice_id', $ids)
            ->orderBy($order)->orderBy('id')->get()->groupBy('invoice_id');
        $lines = $child('invoice_lines', 'created_at');
        $discounts = $child('invoice_discounts', 'created_at');
        $payments = $child('payments', 'paid_at');
        $notes = $child('credit_notes', 'issued_at');
        $titles = DB::table('courses')->whereIn('id', $rows->pluck('course_id')->filter()->unique())->pluck('title', 'id');

        return $rows->map(function ($r) use ($lines, $discounts, $payments, $notes, $titles) {
            $r->lines = ($lines[$r->id] ?? collect())->values()->all();
            $r->discounts = ($discounts[$r->id] ?? collect())->values()->all();
            $r->payments = ($payments[$r->id] ?? collect())->values()->all();
            $r->creditNotes = ($notes[$r->id] ?? collect())->values()->all();
            $r->courseTitle = $r->course_id ? ($titles[$r->course_id] ?? null) : null;

            return $r;
        })->values()->all();
    }

    private function moneyOf(object $inv): array
    {
        $totals = Money::invoiceTotals(
            array_map(fn ($l) => ['amountMinor' => (int) $l->amount_minor, 'quantity' => (int) $l->quantity, 'taxBasisPoints' => (int) $l->tax_basis_points], $inv->lines),
            array_map(fn ($d) => ['amountMinor' => (int) $d->amount_minor], $inv->discounts),
        );
        $paid = array_sum(array_map(fn ($p) => (int) $p->amount_minor, $inv->payments));
        $refunded = array_sum(array_map(fn ($n) => (int) $n->amount_minor, $inv->creditNotes));

        return $totals + ['paidMinor' => $paid, 'refundedMinor' => $refunded, 'dueMinor' => Money::outstanding($totals['totalMinor'], $paid, $refunded)];
    }

    private function refreshStatus(Request $request, string $id, CarbonImmutable $now): array
    {
        $inv = $this->load($request, $id);
        $m = $this->moneyOf($inv);
        $status = Money::statusFor($inv->status, $m['totalMinor'], $m['paidMinor'], $m['refundedMinor'], $inv->due_at, $now);
        if ($status !== $inv->status) {
            DB::table('invoices')->where('id', $id)->update(['status' => $status, 'updated_at' => $now]);
            $inv = $this->load($request, $id);
        }

        return $this->presentInvoice($inv, $now);
    }

    private function presentInvoice(object $r, CarbonImmutable $now): array
    {
        $m = $this->moneyOf($r);

        return [
            'id' => $r->id, 'number' => $r->number, 'userId' => $r->user_id, 'learnerName' => null,
            'courseId' => $r->course_id, 'courseTitle' => $r->courseTitle,
            'status' => Money::statusFor($r->status, $m['totalMinor'], $m['paidMinor'], $m['refundedMinor'], $r->due_at, $now),
            'currency' => $r->currency,
            'subtotalMinor' => $m['subtotalMinor'], 'discountMinor' => $m['discountMinor'], 'taxableMinor' => $m['taxableMinor'],
            'taxMinor' => $m['taxMinor'], 'totalMinor' => $m['totalMinor'], 'paidMinor' => $m['paidMinor'],
            'refundedMinor' => $m['refundedMinor'], 'dueMinor' => $m['dueMinor'],
            'issuedAt' => Iso::from($r->issued_at), 'dueAt' => Iso::from($r->due_at), 'notes' => $r->notes,
            'lines' => array_map(fn ($l, $i) => [
                'id' => $l->id, 'description' => $l->description, 'amountMinor' => (int) $l->amount_minor, 'quantity' => (int) $l->quantity,
                'lineTotalMinor' => (int) $l->amount_minor * (int) $l->quantity, 'taxRateName' => $l->tax_rate_name,
                'taxBasisPoints' => (int) $l->tax_basis_points, 'discountMinor' => $m['lines'][$i]['discountMinor'] ?? 0, 'taxMinor' => $m['lines'][$i]['taxMinor'] ?? 0,
            ], $r->lines, array_keys($r->lines)),
            'discounts' => array_map(fn ($d) => ['id' => $d->id, 'kind' => $d->kind, 'label' => $d->label, 'amountMinor' => (int) $d->amount_minor,
                'createdAt' => Iso::from($d->created_at)], $r->discounts),
            'payments' => array_map(fn ($p) => ['id' => $p->id, 'amountMinor' => (int) $p->amount_minor, 'method' => $p->method,
                'reference' => $p->reference, 'paidAt' => Iso::from($p->paid_at), 'note' => $p->note], $r->payments),
            'creditNotes' => array_map(fn ($n) => ['id' => $n->id, 'amountMinor' => (int) $n->amount_minor, 'reason' => $n->reason,
                'issuedAt' => Iso::from($n->issued_at)], $r->creditNotes),
            'createdAt' => Iso::from($r->created_at),
        ];
    }

    private function presentFeePlan(Request $request, object $p): array
    {
        return [
            'id' => $p->id, 'name' => $p->name, 'description' => $p->description, 'courseId' => $p->course_id,
            'courseTitle' => $p->course_id ? $this->scoped($request, 'courses')->where('id', $p->course_id)->value('title') : null,
            'amountMinor' => (int) $p->amount_minor, 'currency' => $p->currency, 'interval' => $p->interval,
            'installments' => (int) $p->installments, 'createdAt' => Iso::from($p->created_at),
        ];
    }

    private function presentTaxRate(object $r): array
    {
        return ['id' => $r->id, 'name' => $r->name, 'basisPoints' => (int) $r->basis_points, 'registration' => $r->registration, 'isArchived' => (bool) $r->is_archived];
    }

    private function presentCoupon(object $c): array
    {
        return [
            'id' => $c->id, 'code' => $c->code, 'description' => $c->description, 'percentOff' => self::intOrNull($c->percent_off),
            'amountOffMinor' => self::intOrNull($c->amount_off_minor), 'currency' => $c->currency,
            'startsAt' => Iso::from($c->starts_at), 'endsAt' => Iso::from($c->ends_at), 'maxRedemptions' => self::intOrNull($c->max_redemptions),
            'redeemedCount' => (int) $c->redeemed_count, 'isActive' => (bool) $c->is_active, 'createdAt' => Iso::from($c->created_at),
        ];
    }

    private function presentScholarship(Request $request, object $s, ?string $learnerName): array
    {
        return [
            'id' => $s->id, 'userId' => $s->user_id, 'learnerName' => $learnerName, 'name' => $s->name,
            'percentOff' => self::intOrNull($s->percent_off), 'amountOffMinor' => self::intOrNull($s->amount_off_minor), 'currency' => $s->currency,
            'courseId' => $s->course_id,
            'courseTitle' => $s->course_id ? $this->scoped($request, 'courses')->where('id', $s->course_id)->value('title') : null,
            'startsAt' => Iso::from($s->starts_at), 'endsAt' => Iso::from($s->ends_at), 'note' => $s->note,
            'isActive' => (bool) $s->is_active, 'createdAt' => Iso::from($s->created_at),
        ];
    }

    // ---- small helpers --------------------------------------------------------------------

    private function couponByCode(Request $request, string $code, bool $lock = false): ?object
    {
        return $this->scoped($request, 'coupons', false)->where('code', strtoupper(trim($code)))
            ->when($lock, fn ($q) => $q->lockForUpdate())->first();
    }

    /** A person who belongs to this institute; users are global, membership is what scopes them. */
    private function learnerOr404(Request $request, string $userId): object
    {
        $user = DB::table('users')->join('user_tenant_memberships as m', 'm.user_id', '=', 'users.id')
            ->where('m.tenant_id', $this->auth($request)->tenantId)->whereNull('m.deleted_at')->where('users.id', $userId)->first(['users.id', 'users.name']);
        if (! $user) {
            throw ApiProblem::notFound('Learner not found');
        }

        return $user;
    }

    private function courseOr404(Request $request, ?string $courseId): void
    {
        if ($courseId !== null) {
            $this->findOr404($request, 'courses', $courseId, 'Course not found');
        }
    }

    private static function at(?string $value): ?CarbonImmutable
    {
        return $value === null ? null : CarbonImmutable::parse($value)->utc();
    }

    private static function intOrNull(mixed $v): ?int
    {
        return $v === null ? null : (int) $v;
    }

    /** `${n}` in JavaScript: 18 not 18.0, 2.5 stays 2.5. */
    private static function jsNumber(float|int $n): string
    {
        return floor($n) == $n ? (string) (int) $n : (string) $n;
    }
}
