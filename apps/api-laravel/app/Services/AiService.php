<?php

namespace App\Services;

use App\Support\ApiProblem;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/**
 * The AI gateway (port of modules/ai/service/ai.service.ts + infrastructure/ai/anthropic.adapter.ts).
 *
 * Off unless AI_PROVIDER=anthropic with AI_API_KEY, AI_MODEL_FAST and AI_MODEL_SMART set; when off
 * every generate call answers 503 "AI is not configured". Identical requests are answered from
 * `ai_generations` (cache hits cost nothing); every real call is metered in `ai_usage` against the
 * institute's plan (`plans.ai_tokens_per_month`) or AI_MONTHLY_BUDGET_TOKENS without a tenant.
 * Output is a draft: nothing here writes to a course or a question bank.
 */
class AiService
{
    public const UNUSABLE = 'The AI provider returned an unusable response';

    private const WARN_AT = 0.8;

    public function provider(): ?string
    {
        $c = config('akechi.ai');

        return ($c['provider'] ?? 'disabled') === 'anthropic' && ! empty($c['api_key']) && ! empty($c['model_fast']) && ! empty($c['model_smart'])
            ? 'anthropic' : null;
    }

    public function budget(string $tenantId): array
    {
        $plan = DB::table('tenants as t')->leftJoin('plans as p', 'p.key', '=', 't.plan_key')->where('t.id', $tenantId)->value('p.ai_tokens_per_month');
        // The plan's monthly allowance; a plan without one (null) means no cap, as in NestJS.
        $limit = (int) ($plan ?? 0);
        $used = (int) DB::table('ai_usage')->where('tenant_id', $tenantId)->where('created_at', '>=', self::monthStart())->sum(DB::raw('tokens_in + tokens_out'));

        return ['tokensUsed' => $used, 'tokensLimit' => $limit, 'warning' => $limit > 0 && $used >= $limit * self::WARN_AT, 'exhausted' => $limit > 0 && $used >= $limit];
    }

    public function status(string $tenantId): array
    {
        $budget = $this->budget($tenantId);

        return ['available' => $this->provider() !== null && ! $budget['exhausted'], 'provider' => $this->provider(), 'budget' => $budget];
    }

    public function usage(string $tenantId): array
    {
        $since = self::monthStart();
        $rows = DB::table('ai_usage')->where('tenant_id', $tenantId)->where('created_at', '>=', $since)->groupBy('feature', 'model')
            ->selectRaw('feature, model, count(*) as calls, coalesce(sum(tokens_in),0) as tokens_in, coalesce(sum(tokens_out),0) as tokens_out')->get();

        return ['month' => $since->format('Y-m'), 'budget' => $this->budget($tenantId),
            'byFeature' => $rows->map(fn ($r) => ['feature' => $r->feature, 'model' => $r->model, 'calls' => (int) $r->calls,
                'tokensIn' => (int) $r->tokens_in, 'tokensOut' => (int) $r->tokens_out])->all(),
            'cacheHits' => (int) DB::table('ai_generations')->where('tenant_id', $tenantId)->where('created_at', '>=', $since)->sum('cache_hits')];
    }

    /**
     * Run one generation: cache, budget, provider, meter, parse, cache the parsed value.
     *
     * @param  callable(string): array  $parse  text → value, throwing UNUSABLE on garbage
     * @param  callable(mixed): array  $fromCache  stored output → value
     * @return array{value: array, provenance: array}
     */
    public function run(string $feature, string $promptVersion, string $system, string $userContent, string $tier, int $maxOutputTokens,
        callable $parse, callable $fromCache, string $tenantId, string $userId): array
    {
        $provider = $this->provider();
        if (! $provider) {
            throw new ApiProblem(503, 'AI is not configured for this deployment', 'SERVICE_UNAVAILABLE');
        }
        $hash = hash('sha256', implode(' ', [$feature, $promptVersion, $userContent]));
        $cached = DB::table('ai_generations')->where('tenant_id', $tenantId)->where('input_hash', $hash)->first();
        if ($cached) {
            DB::table('ai_generations')->where('id', $cached->id)->increment('cache_hits');

            return ['value' => $fromCache(json_decode($cached->output, true)),
                'provenance' => ['provider' => $cached->provider, 'model' => $cached->model, 'promptVersion' => $cached->prompt_version, 'cached' => true]];
        }
        if ($this->budget($tenantId)['exhausted']) {
            throw new ApiProblem(503, 'This institute has used its AI budget for this month', 'SERVICE_UNAVAILABLE');
        }
        $completion = $this->complete($system, $userContent, $tier, $maxOutputTokens);
        $now = CarbonImmutable::now();
        DB::table('ai_usage')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'user_id' => $userId, 'feature' => $feature,
            'provider' => $provider, 'model' => $completion['model'], 'tokens_in' => $completion['tokensIn'], 'tokens_out' => $completion['tokensOut'], 'created_at' => $now]);
        $value = $parse($completion['text']);
        DB::table('ai_generations')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'feature' => $feature, 'input_hash' => $hash,
            'provider' => $provider, 'model' => $completion['model'], 'prompt_version' => $promptVersion,
            'output' => json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 'cache_hits' => 0, 'created_by' => $userId, 'created_at' => $now]);

        return ['value' => $value, 'provenance' => ['provider' => $provider, 'model' => $completion['model'], 'promptVersion' => $promptVersion, 'cached' => false]];
    }

    /** The Anthropic Messages API (the only adapter, as in NestJS). */
    private function complete(string $system, string $userContent, string $tier, int $maxOutputTokens): array
    {
        $c = config('akechi.ai');
        $model = $tier === 'smart' ? $c['model_smart'] : $c['model_fast'];
        $response = Http::timeout(120)->withHeaders(['x-api-key' => $c['api_key'], 'anthropic-version' => '2023-06-01'])
            ->post(rtrim($c['base_url'] ?: 'https://api.anthropic.com', '/').'/v1/messages', [
                'model' => $model, 'max_tokens' => $maxOutputTokens, 'system' => $system, 'messages' => [['role' => 'user', 'content' => $userContent]],
            ]);
        if (! $response->successful()) {
            throw new ApiProblem(503, 'The AI provider could not be reached', 'SERVICE_UNAVAILABLE');
        }
        $text = collect($response->json('content') ?? [])->where('type', 'text')->pluck('text')->implode('');

        return ['text' => $text, 'model' => $response->json('model') ?? $model, 'tokensIn' => (int) $response->json('usage.input_tokens', 0),
            'tokensOut' => (int) $response->json('usage.output_tokens', 0)];
    }

    /** The outermost {...} of a reply, decoded; UNUSABLE otherwise. */
    public static function extractJson(string $text): array
    {
        $start = strpos($text, '{');
        $end = strrpos($text, '}');
        if ($start === false || $end === false || $end <= $start) {
            throw new ApiProblem(503, self::UNUSABLE, 'SERVICE_UNAVAILABLE');
        }
        $decoded = json_decode(substr($text, $start, $end - $start + 1), true);
        if (! is_array($decoded)) {
            throw new ApiProblem(503, self::UNUSABLE, 'SERVICE_UNAVAILABLE');
        }

        return $decoded;
    }

    public static function unusable(string $detail = self::UNUSABLE): ApiProblem
    {
        return new ApiProblem(503, $detail, 'SERVICE_UNAVAILABLE');
    }

    private static function monthStart(): CarbonImmutable
    {
        return CarbonImmutable::now('UTC')->startOfMonth();
    }
}
