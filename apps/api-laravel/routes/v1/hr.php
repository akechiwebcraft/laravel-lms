<?php

use App\Http\Controllers\HrController;
use Illuminate\Support\Facades\Route;

// Staff, leave, the staff register and holidays (phase 3). Loaded inside the `authed` group.

Route::prefix('hr')->group(function () {
    Route::get('/staff', [HrController::class, 'listStaff'])->middleware('perm:hr.staff.view');
    Route::get('/staff/me', [HrController::class, 'myStaff'])->middleware('perm:hr.staff.own');
    Route::get('/staff/{id}', [HrController::class, 'showStaff'])->middleware('perm:hr.staff.view');
    Route::post('/staff', [HrController::class, 'storeStaff'])->middleware(['perm:hr.staff.create', 'audit:hr.staff.created,StaffProfile']);
    Route::put('/staff/{id}', [HrController::class, 'updateStaff'])->middleware(['perm:hr.staff.update', 'audit:hr.staff.updated,StaffProfile,id']);
    Route::delete('/staff/{id}', [HrController::class, 'destroyStaff'])->middleware(['perm:hr.staff.delete', 'audit:hr.staff.deleted,StaffProfile,id']);

    Route::get('/leave-types', [HrController::class, 'leaveTypes'])->middleware('perm:hr.leavetype.view');
    Route::post('/leave-types', [HrController::class, 'storeLeaveType'])->middleware(['perm:hr.leavetype.manage', 'audit:hr.leavetype.created,LeaveType']);
    Route::put('/leave-types/{id}', [HrController::class, 'updateLeaveType'])->middleware(['perm:hr.leavetype.manage', 'audit:hr.leavetype.updated,LeaveType,id']);
    Route::delete('/leave-types/{id}', [HrController::class, 'retireLeaveType'])->middleware(['perm:hr.leavetype.manage', 'audit:hr.leavetype.retired,LeaveType,id']);
    Route::put('/balances', [HrController::class, 'setBalance'])->middleware(['perm:hr.balance.manage', 'audit:hr.balance.set,LeaveBalance']);

    Route::get('/leave', [HrController::class, 'overview'])->middleware('perm:hr.leave.own');
    Route::get('/leave/pending', [HrController::class, 'pending'])->middleware('perm:hr.leave.view');
    Route::post('/leave', [HrController::class, 'requestLeave'])->middleware(['perm:hr.leave.request', 'audit:hr.leave.requested,LeaveRequest']);
    Route::post('/leave/{id}/decide', [HrController::class, 'decide'])->middleware(['perm:hr.leave.approve', 'audit:hr.leave.decided,LeaveRequest,id']);
    Route::post('/leave/{id}/cancel', [HrController::class, 'cancel'])->middleware(['perm:hr.leave.own', 'audit:hr.leave.cancelled,LeaveRequest,id']);

    Route::get('/register', [HrController::class, 'register'])->middleware('perm:hr.attendance.view');
    Route::get('/register/mine', [HrController::class, 'myRegister'])->middleware('perm:hr.attendance.own');
    Route::post('/register', [HrController::class, 'mark'])->middleware(['perm:hr.attendance.mark', 'audit:hr.attendance.marked,StaffAttendance']);
    Route::get('/holidays', [HrController::class, 'holidays'])->middleware('perm:hr.holiday.view');
    Route::post('/holidays', [HrController::class, 'addHoliday'])->middleware(['perm:hr.holiday.manage', 'audit:hr.holiday.created,Holiday']);
    Route::delete('/holidays/{id}', [HrController::class, 'removeHoliday'])->middleware(['perm:hr.holiday.manage', 'audit:hr.holiday.deleted,Holiday,id']);
    Route::get('/settings', [HrController::class, 'getSettings'])->middleware('perm:hr.settings.view');
    Route::put('/settings', [HrController::class, 'saveSettings'])->middleware(['perm:hr.settings.manage', 'audit:hr.settings.updated,HrSettings']);
});

// Approval chains (phase 4c-2).
Route::prefix('workflow')->group(function () {
    Route::get('/rules', [\App\Http\Controllers\WorkflowController::class, 'index'])->middleware('perm:workflow.rule.view');
    Route::post('/rules', [\App\Http\Controllers\WorkflowController::class, 'store'])->middleware(['perm:workflow.rule.manage', 'audit:workflow.rule.created,ApprovalRule']);
    Route::put('/rules/{id}', [\App\Http\Controllers\WorkflowController::class, 'update'])->middleware(['perm:workflow.rule.manage', 'audit:workflow.rule.updated,ApprovalRule,id']);
    Route::delete('/rules/{id}', [\App\Http\Controllers\WorkflowController::class, 'destroy'])->middleware(['perm:workflow.rule.manage', 'audit:workflow.rule.deleted,ApprovalRule,id']);
});
