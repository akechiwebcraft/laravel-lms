<?php

namespace App\Http\Controllers;

use App\Services\Notifier;
use App\Support\ApiProblem;
use App\Support\Iso;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** `/notifications` — the bell, its preferences, and the institute's email delivery log (port of modules/notification). */
class NotificationController extends Controller
{
    private const LONG_POLL_SECONDS = 25;

    private const LONG_POLL_INTERVAL = 2;

    public function index(Request $request): JsonResponse
    {
        $q = $request->validate(['limit' => ['sometimes', 'integer', 'min:1', 'max:100'], 'cursor' => ['sometimes', 'string'], 'unread' => ['sometimes']]);
        $auth = $this->auth($request);
        // z.coerce.boolean(): any non-empty value is true, "false" included, as in JavaScript.
        $unread = isset($q['unread']) && $q['unread'] !== '';
        $query = DB::table('notifications')->where('tenant_id', $auth->tenantId)->where('user_id', $auth->userId)
            ->when($unread, fn ($w) => $w->whereNull('read_at'));
        [$rows, $next] = $this->page($query, 'notifications', $q);

        return response()->json(['items' => $rows->map(fn ($n) => [
            'id' => $n->id, 'kind' => $n->kind, 'title' => $n->title, 'body' => $n->body,
            'params' => $n->params === null ? null : json_decode($n->params, true), 'link' => $n->link,
            'readAt' => Iso::from($n->read_at), 'createdAt' => Iso::from($n->created_at),
        ])->values()->all(), 'nextCursor' => $next]);
    }

    /** With `waitFor`, holds the request (up to 25 s) until the count differs from what the bell shows. */
    public function unreadCount(Request $request): JsonResponse
    {
        $q = $request->validate(['waitFor' => ['sometimes', 'integer', 'min:0']]);
        $auth = $this->auth($request);
        $count = fn () => DB::table('notifications')->where('tenant_id', $auth->tenantId)->where('user_id', $auth->userId)->whereNull('read_at')->count();
        if (! isset($q['waitFor'])) {
            return response()->json(['unread' => $count()]);
        }
        $deadline = microtime(true) + self::LONG_POLL_SECONDS;
        for (;;) {
            $unread = $count();
            if ($unread !== (int) $q['waitFor'] || microtime(true) + self::LONG_POLL_INTERVAL > $deadline || connection_aborted()) {
                return response()->json(['unread' => $unread]);
            }
            sleep(self::LONG_POLL_INTERVAL);
        }
    }

    public function markRead(Request $request, string $id): JsonResponse
    {
        $auth = $this->auth($request);
        $mine = DB::table('notifications')->where('tenant_id', $auth->tenantId)->where('user_id', $auth->userId)->where('id', $id);
        if (! (clone $mine)->exists()) {
            throw ApiProblem::notFound('Notification not found');
        }
        (clone $mine)->whereNull('read_at')->update(['read_at' => now()]);

        return response()->json(['unread' => DB::table('notifications')->where('tenant_id', $auth->tenantId)->where('user_id', $auth->userId)->whereNull('read_at')->count()]);
    }

    public function markAllRead(Request $request): JsonResponse
    {
        $auth = $this->auth($request);
        DB::table('notifications')->where('tenant_id', $auth->tenantId)->where('user_id', $auth->userId)->whereNull('read_at')->update(['read_at' => now()]);

        return response()->json(['unread' => 0]);
    }

    public function preferences(Request $request): JsonResponse
    {
        return response()->json($this->presentPreferences($request));
    }

    public function updatePreference(Request $request): JsonResponse
    {
        $dto = $request->validate(['kind' => ['required', 'in:'.implode(',', Notifier::KINDS)], 'channel' => ['required', 'in:IN_APP,EMAIL'], 'enabled' => ['required', 'boolean']]);
        $auth = $this->auth($request);
        DB::table('notification_preferences')->upsert([['id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId, 'user_id' => $auth->userId,
            'kind' => $dto['kind'], 'channel' => $dto['channel'], 'enabled' => $dto['enabled'] ? 1 : 0, 'updated_at' => now()]],
            ['tenant_id', 'user_id', 'kind', 'channel'], ['enabled', 'updated_at']);

        return response()->json($this->presentPreferences($request));
    }

    public function updateDigest(Request $request): JsonResponse
    {
        $dto = $request->validate(['frequency' => ['required', 'in:IMMEDIATE,DAILY,WEEKLY']]);
        $auth = $this->auth($request);
        DB::table('notification_digests')->upsert([['id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId, 'user_id' => $auth->userId,
            'frequency' => $dto['frequency'], 'updated_at' => now()]], ['tenant_id', 'user_id'], ['frequency', 'updated_at']);

        return response()->json($this->presentPreferences($request));
    }

    public function deliveries(Request $request): JsonResponse
    {
        $q = $request->validate(['limit' => ['sometimes', 'integer', 'min:1', 'max:100'], 'cursor' => ['sometimes', 'string'], 'status' => ['sometimes', 'in:PENDING,SENT,FAILED']]);
        $query = DB::table('notification_deliveries')->where('tenant_id', $this->auth($request)->tenantId)
            ->when($q['status'] ?? null, fn ($w, $v) => $w->where('status', $v));
        [$rows, $next] = $this->page($query, 'notification_deliveries', $q);

        return response()->json(['items' => $rows->map(fn ($d) => $this->presentDelivery($d))->values()->all(), 'nextCursor' => $next]);
    }

    public function retryDelivery(Request $request, string $id): JsonResponse
    {
        $scope = fn () => DB::table('notification_deliveries')->where('tenant_id', $this->auth($request)->tenantId)->where('id', $id);
        $touched = $scope()->where('status', 'FAILED')->update(['status' => 'PENDING', 'attempts' => 0, 'next_attempt_at' => now()]);
        $row = $scope()->first() ?? throw ApiProblem::notFound('Delivery not found');
        if ($touched === 0) {
            throw ApiProblem::conflict('Only failed deliveries can be retried');
        }

        return response()->json($this->presentDelivery($row));
    }

    /** Prisma's cursor pagination: newest first, the cursor row itself skipped. */
    private function page($query, string $table, array $q): array
    {
        $limit = (int) ($q['limit'] ?? 25);
        if (! empty($q['cursor'])) {
            $at = (clone $query)->where('id', $q['cursor'])->value('created_at');
            if ($at === null) {
                return [collect(), null];
            }
            $query->where(fn ($w) => $w->where("{$table}.created_at", '<', $at)
                ->orWhere(fn ($x) => $x->where("{$table}.created_at", $at)->where("{$table}.id", '<', $q['cursor'])));
        }
        $rows = $query->orderByDesc('created_at')->orderByDesc('id')->limit($limit + 1)->get();
        $more = $rows->count() > $limit;
        $rows = $rows->take($limit);

        return [$rows, $more ? $rows->last()->id : null];
    }

    private function presentPreferences(Request $request): array
    {
        $auth = $this->auth($request);
        $stored = DB::table('notification_preferences')->where('tenant_id', $auth->tenantId)->where('user_id', $auth->userId)->get();
        $digest = DB::table('notification_digests')->where('tenant_id', $auth->tenantId)->where('user_id', $auth->userId)->first();
        $enabled = fn ($kind, $channel) => ($row = $stored->first(fn ($p) => $p->kind === $kind && $p->channel === $channel)) ? (bool) $row->enabled : true;

        return [
            'digest' => ['frequency' => $digest->frequency ?? 'IMMEDIATE', 'lastSentAt' => Iso::from($digest->last_sent_at ?? null)],
            'preferences' => array_map(fn ($kind) => ['kind' => $kind, 'channels' => ['IN_APP' => $enabled($kind, 'IN_APP'), 'EMAIL' => $enabled($kind, 'EMAIL')]], Notifier::KINDS),
        ];
    }

    private function presentDelivery(object $d): array
    {
        return ['id' => $d->id, 'userId' => $d->user_id, 'kind' => $d->kind, 'channel' => $d->channel, 'status' => $d->status, 'to' => $d->to,
            'subject' => $d->subject, 'attempts' => (int) $d->attempts, 'lastError' => $d->last_error, 'nextAttemptAt' => Iso::from($d->next_attempt_at),
            'sentAt' => Iso::from($d->sent_at), 'createdAt' => Iso::from($d->created_at)];
    }
}
