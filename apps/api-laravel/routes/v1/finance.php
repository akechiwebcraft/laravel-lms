<?php

use App\Http\Controllers\FinanceController;
use Illuminate\Support\Facades\Route;

// Fees, invoices, pricing rules and the collections report (phase 3). Loaded inside the `authed` group.

Route::get('/finance/fee-plans', [FinanceController::class, 'feePlans'])->middleware('perm:finance.feeplan.view');
Route::post('/finance/fee-plans', [FinanceController::class, 'storeFeePlan'])->middleware(['perm:finance.feeplan.manage', 'audit:finance.feeplan.created,FeePlan']);
Route::patch('/finance/fee-plans/{id}', [FinanceController::class, 'updateFeePlan'])->middleware(['perm:finance.feeplan.manage', 'audit:finance.feeplan.updated,FeePlan,id']);
Route::delete('/finance/fee-plans/{id}', [FinanceController::class, 'destroyFeePlan'])->middleware(['perm:finance.feeplan.manage', 'audit:finance.feeplan.deleted,FeePlan,id']);

Route::get('/finance/invoices', [FinanceController::class, 'index'])->middleware('perm:finance.invoice.view');
Route::get('/finance/invoices/{id}', [FinanceController::class, 'show'])->middleware('perm:finance.invoice.view');
Route::post('/finance/invoices', [FinanceController::class, 'store'])->middleware(['perm:finance.invoice.create', 'audit:finance.invoice.created,Invoice']);
Route::post('/finance/invoices/{id}/issue', [FinanceController::class, 'issue'])->middleware(['perm:finance.invoice.issue', 'audit:finance.invoice.issued,Invoice,id']);
Route::post('/finance/invoices/{id}/void', [FinanceController::class, 'void'])->middleware(['perm:finance.invoice.void', 'audit:finance.invoice.voided,Invoice,id']);
Route::post('/finance/invoices/{id}/payments', [FinanceController::class, 'recordPayment'])->middleware(['perm:finance.payment.record', 'audit:finance.payment.recorded,Invoice,id']);
Route::post('/finance/invoices/{id}/refund', [FinanceController::class, 'refund'])->middleware(['perm:finance.invoice.refund', 'audit:finance.invoice.refunded,Invoice,id']);
Route::post('/finance/invoices/{id}/discounts', [FinanceController::class, 'applyDiscount'])->middleware(['perm:finance.invoice.create', 'audit:finance.invoice.discounted,Invoice,id']);
Route::delete('/finance/invoices/{id}/discounts/{discountId}', [FinanceController::class, 'removeDiscount'])->middleware(['perm:finance.invoice.create', 'audit:finance.invoice.discount_removed,Invoice,id']);

Route::get('/finance/tax-rates', [FinanceController::class, 'taxRates'])->middleware('perm:finance.invoice.create');
Route::post('/finance/tax-rates', [FinanceController::class, 'storeTaxRate'])->middleware(['perm:finance.pricing.manage', 'audit:finance.tax_rate.created,TaxRate']);
Route::patch('/finance/tax-rates/{id}', [FinanceController::class, 'updateTaxRate'])->middleware(['perm:finance.pricing.manage', 'audit:finance.tax_rate.updated,TaxRate,id']);
Route::get('/finance/coupons', [FinanceController::class, 'coupons'])->middleware('perm:finance.invoice.create');
Route::post('/finance/coupons', [FinanceController::class, 'storeCoupon'])->middleware(['perm:finance.pricing.manage', 'audit:finance.coupon.created,Coupon']);
Route::patch('/finance/coupons/{id}', [FinanceController::class, 'updateCoupon'])->middleware(['perm:finance.pricing.manage', 'audit:finance.coupon.updated,Coupon,id']);
Route::get('/finance/scholarships', [FinanceController::class, 'scholarships'])->middleware('perm:finance.invoice.view');
Route::post('/finance/scholarships', [FinanceController::class, 'storeScholarship'])->middleware(['perm:finance.pricing.manage', 'audit:finance.scholarship.granted,Scholarship']);
Route::patch('/finance/scholarships/{id}', [FinanceController::class, 'updateScholarship'])->middleware(['perm:finance.pricing.manage', 'audit:finance.scholarship.updated,Scholarship,id']);

Route::get('/finance/reports/collections', [FinanceController::class, 'collections'])->middleware('perm:finance.invoice.view');
Route::get('/learn/invoices', [FinanceController::class, 'mine'])->middleware('perm:finance.invoice.own');
Route::get('/learn/invoices/{id}', [FinanceController::class, 'mineOne'])->middleware('perm:finance.invoice.own');
