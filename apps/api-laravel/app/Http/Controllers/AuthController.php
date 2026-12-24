<?php

namespace App\Http\Controllers;

use App\Services\AuthMail;
use App\Services\AuthService;
use App\Services\MfaService;
use App\Services\OAuthService;
use App\Services\InvitationService;
use App\Services\PasswordService;
use App\Services\RegistrationService;
use App\Services\TokenService;
use App\Support\ApiProblem;
use App\Support\Phone;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** `/auth/*` — same paths, bodies and responses as the NestJS AuthController. */
class AuthController extends Controller
{
    public function __construct(
        private AuthService $auth,
        private TokenService $tokens,
        private RegistrationService $registration,
    ) {}

    public function login(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'email' => ['required', 'email', 'max:254'],
            'password' => ['required', 'string'],
        ], ['password.required' => 'Enter your password']);

        return response()->json($this->auth->login($dto['email'], $dto['password'],
            $this->clientContext($request) + ['tenantId' => $request->attributes->get('resolvedTenantId')]));
    }

    public function selectTenant(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'email' => ['required', 'email', 'max:254'],
            'password' => ['required', 'string'],
            'tenantId' => ['required', 'uuid'],
        ]);

        return response()->json($this->auth->login($dto['email'], $dto['password'],
            $this->clientContext($request) + ['tenantId' => $dto['tenantId']]));
    }

    public function refresh(Request $request): JsonResponse
    {
        $dto = $request->validate(['refreshToken' => ['required', 'string', 'min:10']]);

        return response()->json($this->auth->refresh($dto['refreshToken']));
    }

    public function switchTenant(Request $request): JsonResponse
    {
        $dto = $request->validate(['tenantId' => ['required', 'uuid']]);
        $me = $this->auth($request);

        return response()->json($this->auth->switchTenant($me->userId, $me->sessionId, $dto['tenantId'],
            $this->clientContext($request)));
    }

    public function me(Request $request): JsonResponse
    {
        $me = $this->auth($request);

        return response()->json($this->auth->me($me->userId, $me->tenantId));
    }

    public function logout(Request $request): JsonResponse
    {
        $this->tokens->revokeSession($this->auth($request)->sessionId, 'user_signed_out');

        return response()->json(['signedOut' => true]);
    }

    public function logoutAll(Request $request): JsonResponse
    {
        return response()->json(['signedOut' => $this->auth->logoutAll($this->auth($request)->userId)]);
    }

    public function sessions(Request $request): JsonResponse
    {
        $me = $this->auth($request);

        return response()->json($this->auth->listSessions($me->userId, $me->sessionId));
    }

    public function revokeSession(Request $request, string $sessionId): JsonResponse
    {
        $owns = DB::table('sessions')->where('id', $sessionId)->where('user_id', $this->auth($request)->userId)->exists();
        if (! $owns) {
            return response()->json(['revoked' => false]);
        }
        $this->tokens->revokeSession($sessionId, 'user_revoked_session');

        return response()->json(['revoked' => true]);
    }

    public function registerableRoles(Request $request): JsonResponse
    {
        return response()->json(['roles' => $this->registration->registerableRoles($this->requireTenant($request))]);
    }

    public function register(Request $request): JsonResponse
    {
        $tenantId = $this->requireTenant($request);
        $dto = $request->validate([
            'email' => ['required', 'email', 'max:254'],
            'password' => ['required', 'string', 'min:12', 'max:200'],
            'name' => ['required', 'string', 'min:2', 'max:120'],
            'phone' => ['required', 'string', 'max:32', function ($attr, $value, $fail) {
                if (Phone::toE164((string) $value) === null) {
                    $fail('Enter a valid mobile number — 10 digits, or with your country code like +44…');
                }
            }],
            'roleKey' => ['required', 'string', 'min:1', 'max:80'],
        ], [
            'password.min' => 'Use at least 12 characters',
            'password.max' => 'That is longer than any password needs to be',
        ]);
        $dto['phone'] = Phone::toE164($dto['phone']);

        $result = $this->registration->register($tenantId, $dto, $request->ip(), $request->userAgent());

        return response()->json(['registered' => true] + $result);
    }

    /** Social sign-in is not ported yet: an empty list hides the buttons instead of showing broken ones. */
    public function oauthProviders(OAuthService $oauth): JsonResponse
    {
        return response()->json(['providers' => $oauth->configured()]);
    }

    // ---- two-step sign-in and OAuth (phase 4c-2) ---------------------------------------------

    public function mfaEnrol(Request $request, MfaService $mfa): JsonResponse
    {
        $userId = $this->auth($request)->userId;

        return response()->json($mfa->enrol($userId, DB::table('users')->where('id', $userId)->value('email')), 201);
    }

    public function mfaConfirm(Request $request, MfaService $mfa): JsonResponse
    {
        $dto = $request->validate(['code' => ['required', 'string', 'regex:/^\d{6}$/']]);
        $mfa->confirm($this->auth($request)->userId, $dto['code']);

        return response()->json(['enabled' => true], 201);
    }

    public function mfaVerify(Request $request, MfaService $mfa): JsonResponse
    {
        $dto = $request->validate(['challengeId' => ['required', 'uuid'], 'code' => ['required', 'string', 'regex:/^\d{6}$|^[A-Z0-9]{10}$/']],
            ['code.regex' => 'Enter your 6-digit code or a recovery code']);
        ['userId' => $userId, 'tenantId' => $tenantId] = $mfa->verifyChallenge($dto['challengeId'], $dto['code']);

        return response()->json($this->auth->establishSession($userId, $tenantId, $this->clientContext($request) + ['tenantId' => $tenantId]), 201);
    }

    public function mfaDisable(Request $request, MfaService $mfa): JsonResponse
    {
        $mfa->disable($this->auth($request)->userId);

        return response()->json(['disabled' => true]);
    }

    public function oauthRedirect(Request $request, OAuthService $oauth, string $provider): RedirectResponse
    {
        return redirect()->away($oauth->authorizationUrl($provider, $request->attributes->get('resolvedTenantId')));
    }

    public function oauthCallback(Request $request, OAuthService $oauth, string $provider): RedirectResponse
    {
        $dto = $request->validate(['code' => ['required', 'string'], 'state' => ['required', 'string']]);
        $result = $oauth->handleCallback($provider, $dto['code'], $dto['state']);
        $code = $oauth->createHandoff($result['userId'], $result['tenantId'], $request->ip(), $request->userAgent(), $result['returnUrl']);

        return redirect()->away(rtrim((string) config('app.web_url'), '/').'/api/auth/oauth/complete?'.http_build_query(['code' => $code]));
    }

    public function oauthExchange(Request $request, OAuthService $oauth): JsonResponse
    {
        $dto = $request->validate(['code' => ['required', 'string', 'min:20']]);

        return response()->json($oauth->exchange($dto['code']), 201);
    }

    // ---- passwords, locale and invitations (phase 4a) ---------------------------------------

    private const PASSWORD = ['required', 'string', 'min:12', 'max:200'];

    private const PASSWORD_MESSAGES = ['min' => 'Use at least 12 characters', 'max' => 'That is longer than any password needs to be'];

    private const LOCALES = 'en-IN,en-GB,en-US,hi-IN,ar-AE,ar-SA,ar-EG,ja-JP';

    /** Always `{sent: true}`: the answer never says whether an account exists. */
    public function forgotPassword(Request $request): JsonResponse
    {
        $dto = $request->validate(['email' => ['required', 'email', 'max:254']]);
        $user = DB::table('users')->where('email', strtolower(trim($dto['email'])))->first(['id', 'status', 'email']);
        if ($user && $user->status === 'ACTIVE') {
            DB::table('password_resets')->where('user_id', $user->id)->whereNull('used_at')->update(['used_at' => now()]);
            $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
            DB::table('password_resets')->insert(['id' => (string) Str::uuid(), 'user_id' => $user->id, 'token_hash' => hash('sha256', $token),
                'expires_at' => CarbonImmutable::now()->addHour(), 'created_at' => now()]);
            app(AuthMail::class)->passwordReset($user->email, $token);
        }

        return response()->json(['sent' => true]);
    }

    public function resetPassword(Request $request): JsonResponse
    {
        $dto = $request->validate(['token' => ['required', 'string', 'min:20'], 'password' => self::PASSWORD],
            ['password.min' => self::PASSWORD_MESSAGES['min'], 'password.max' => self::PASSWORD_MESSAGES['max']]);
        $record = DB::table('password_resets')->where('token_hash', hash('sha256', $dto['token']))->first();
        if (! $record || $record->used_at || CarbonImmutable::parse($record->expires_at, 'UTC')->isPast()) {
            throw ApiProblem::unauthorized('This reset link is invalid or has expired');
        }
        $hash = app(PasswordService::class)->hash($dto['password']);
        DB::transaction(function () use ($record, $hash) {
            DB::table('password_resets')->where('id', $record->id)->update(['used_at' => now()]);
            $values = ['password_hash' => $hash, 'failed_count' => 0, 'locked_until' => null, 'last_changed_at' => now()];
            if (DB::table('credentials')->where('user_id', $record->user_id)->exists()) {
                DB::table('credentials')->where('user_id', $record->user_id)->update($values);
            } else {
                DB::table('credentials')->insert($values + ['user_id' => $record->user_id]);
            }
            DB::table('sessions')->where('user_id', $record->user_id)->whereNull('revoked_at')->update(['revoked_at' => now(), 'revoked_reason' => 'password_reset']);
        });

        return response()->json(['reset' => true]);
    }

    public function changePassword(Request $request): JsonResponse
    {
        $dto = $request->validate(['currentPassword' => ['required', 'string'], 'newPassword' => self::PASSWORD],
            ['newPassword.min' => self::PASSWORD_MESSAGES['min'], 'newPassword.max' => self::PASSWORD_MESSAGES['max']]);
        $auth = $this->auth($request);
        $passwords = app(PasswordService::class);
        $credential = DB::table('credentials')->where('user_id', $auth->userId)->first() ?? throw ApiProblem::unauthorized('No credential on file');
        if (! $passwords->verify($credential->password_hash, $dto['currentPassword'])) {
            throw ApiProblem::unauthorized('Current password is incorrect');
        }
        DB::table('credentials')->where('user_id', $auth->userId)->update(['password_hash' => $passwords->hash($dto['newPassword']),
            'last_changed_at' => now(), 'failed_count' => 0, 'locked_until' => null]);
        DB::table('sessions')->where('user_id', $auth->userId)->whereNull('revoked_at')->where('id', '!=', $auth->sessionId)
            ->update(['revoked_at' => now(), 'revoked_reason' => 'password_changed']);

        return response()->json(['changed' => true]);
    }

    public function updateLocale(Request $request): JsonResponse
    {
        $dto = $request->validate(['locale' => ['required', 'in:'.self::LOCALES]]);
        DB::table('users')->where('id', $this->auth($request)->userId)->update(['locale' => $dto['locale'], 'updated_at' => now()]);

        return response()->json(['locale' => $dto['locale']]);
    }

    public function lookupInvitation(Request $request): JsonResponse
    {
        $dto = $request->validate(['token' => ['required', 'string', 'min:20']]);

        return response()->json(app(InvitationService::class)->preview($dto['token']));
    }

    public function acceptInvitation(Request $request): JsonResponse
    {
        $dto = $request->validate(['token' => ['required', 'string', 'min:20'], 'name' => ['sometimes', 'string', 'min:2', 'max:120'],
            'password' => ['sometimes', 'string', 'min:12', 'max:200']],
            ['password.min' => self::PASSWORD_MESSAGES['min'], 'password.max' => self::PASSWORD_MESSAGES['max']]);

        return response()->json(['accepted' => true] + app(InvitationService::class)->accept($dto['token'], $dto['name'] ?? null, $dto['password'] ?? null));
    }

    // ---- /invitations (staff) ---------------------------------------------------------------

    public function invitations(Request $request): JsonResponse
    {
        return response()->json(app(InvitationService::class)->listPending($this->auth($request)->tenantId));
    }

    public function invite(Request $request): JsonResponse
    {
        $dto = $request->validate(['email' => ['required', 'email', 'max:254'], 'roleKey' => ['required', 'string', 'min:1', 'max:80']]);
        $auth = $this->auth($request);
        $service = app(InvitationService::class);
        $invite = $service->create($auth->tenantId, $dto['email'], $dto['roleKey'], $auth->userId);
        $service->send($auth->tenantId, $auth->userId, $dto['email'], $invite['token']);

        return response()->json(['invitationId' => $invite['invitationId'], 'token' => $invite['token']], 201);
    }

    public function revokeInvitation(Request $request, string $id): JsonResponse
    {
        app(InvitationService::class)->revoke($this->auth($request)->tenantId, $id);

        return response()->json(['revoked' => true]);
    }

    private function requireTenant(Request $request): string
    {
        $tenantId = $request->attributes->get('resolvedTenantId');
        if (! $tenantId) {
            throw ApiProblem::badRequest("Sign up from your institute's own address");
        }

        return $tenantId;
    }
}
