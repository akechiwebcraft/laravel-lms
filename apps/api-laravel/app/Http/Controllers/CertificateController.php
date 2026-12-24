<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Certificate templates, issued certificates and the public verification page (port of modules/cert). */
class CertificateController extends Controller
{
    private const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

    private const CODE_LENGTH = 12;

    public function templates(Request $request): JsonResponse
    {
        $counts = DB::table('certificates')->where('tenant_id', $this->auth($request)->tenantId)->groupBy('template_id')
            ->selectRaw('template_id, COUNT(*) n')->pluck('n', 'template_id');

        return response()->json($this->scoped($request, 'certificate_templates')->orderBy('name')->get()
            ->map(fn ($t) => self::template($t, (int) ($counts[$t->id] ?? 0)))->all());
    }

    public function storeTemplate(Request $request): JsonResponse
    {
        $dto = $request->validate($this->templateRules(true));
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        DB::table('certificate_templates')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'name' => $dto['name'], 'title' => $dto['title'],
            'body' => $dto['body'], 'signatory_name' => $dto['signatoryName'] ?? null, 'signatory_title' => $dto['signatoryTitle'] ?? null,
            'created_by' => $auth->userId, 'created_at' => now(), 'updated_at' => now()]);

        return response()->json(self::template(DB::table('certificate_templates')->where('id', $id)->first(), 0), 201);
    }

    public function updateTemplate(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate($this->templateRules(false));
        $this->findOr404($request, 'certificate_templates', $id, 'Template not found');
        $map = ['name' => 'name', 'title' => 'title', 'body' => 'body', 'signatoryName' => 'signatory_name', 'signatoryTitle' => 'signatory_title'];
        $fields = [];
        foreach ($map as $key => $column) {
            if (array_key_exists($key, $dto)) {
                $fields[$column] = $dto[$key];
            }
        }
        DB::table('certificate_templates')->where('id', $id)->update($fields + ['updated_at' => now()]);

        // NestJS answers an edit with issuedCount 0 whatever was issued; kept so both backends agree.
        return response()->json(self::template(DB::table('certificate_templates')->where('id', $id)->first(), 0));
    }

    public function destroyTemplate(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'certificate_templates', $id, 'Template not found');
        DB::table('certificate_templates')->where('id', $id)->update(['deleted_at' => now(), 'updated_at' => now()]);

        return response()->json(['deleted' => true]);
    }

    public function index(Request $request): JsonResponse
    {
        $courseId = $request->query('courseId');

        return response()->json(['items' => DB::table('certificates')->where('tenant_id', $this->auth($request)->tenantId)
            ->when($courseId, fn ($q, $v) => $q->where('course_id', $v))->orderByDesc('issued_at')->get()->map(fn ($c) => self::certificate($c))->all()]);
    }

    public function mine(Request $request): JsonResponse
    {
        $auth = $this->auth($request);

        return response()->json(['items' => DB::table('certificates')->where('tenant_id', $auth->tenantId)->where('user_id', $auth->userId)
            ->orderByDesc('issued_at')->get()->map(fn ($c) => self::certificate($c))->all()]);
    }

    public function issue(Request $request): JsonResponse
    {
        $dto = $request->validate(['courseId' => ['required', 'uuid'], 'userId' => ['required', 'uuid'], 'templateId' => ['required', 'uuid']]);
        $auth = $this->auth($request);
        $template = $this->findOr404($request, 'certificate_templates', $dto['templateId'], 'Template not found');
        $course = $this->findOr404($request, 'courses', $dto['courseId'], 'Course not found');
        $learner = DB::table('users as u')->join('user_tenant_memberships as m', 'm.user_id', '=', 'u.id')->where('m.tenant_id', $auth->tenantId)
            ->whereNull('m.deleted_at')->where('u.id', $dto['userId'])->first(['u.id', 'u.name']) ?? throw ApiProblem::notFound('Learner not found');
        $completed = $this->scoped($request, 'enrollments')->where('course_id', $course->id)->where('user_id', $learner->id)->where('status', 'COMPLETED')->exists();
        if (! $completed) {
            throw ApiProblem::badRequest('This learner has not completed the course, so nothing can be certified yet');
        }
        if (DB::table('certificates')->where('tenant_id', $auth->tenantId)->where('course_id', $course->id)->where('user_id', $learner->id)->whereNull('revoked_at')->exists()) {
            throw ApiProblem::conflict('This learner already holds a certificate for this course');
        }
        $issuedAt = CarbonImmutable::now();
        $code = $this->freshCode();
        $values = ['{{learner}}' => $learner->name, '{{course}}' => $course->title, '{{date}}' => $issuedAt->format('j F Y'), '{{code}}' => $code];
        $id = (string) Str::uuid();
        DB::table('certificates')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'template_id' => $template->id, 'course_id' => $course->id,
            'user_id' => $learner->id, 'code' => $code, 'learner_name' => $learner->name, 'course_title' => $course->title,
            'title' => strtr($template->title, $values), 'body' => strtr($template->body, $values), 'signatory_name' => $template->signatory_name,
            'signatory_title' => $template->signatory_title, 'issued_at' => $issuedAt, 'issued_by' => $auth->userId]);

        return response()->json(self::certificate(DB::table('certificates')->where('id', $id)->first()), 201);
    }

    public function revoke(Request $request, string $id): JsonResponse
    {
        $reason = $request->validate(['reason' => ['required', 'string', 'min:3', 'max:500']])['reason'];
        $auth = $this->auth($request);
        $existing = DB::table('certificates')->where('tenant_id', $auth->tenantId)->where('id', $id)->first() ?? throw ApiProblem::notFound('Certificate not found');
        if ($existing->revoked_at) {
            throw ApiProblem::conflict('This certificate has already been revoked');
        }
        DB::table('certificates')->where('id', $id)->update(['revoked_at' => now(), 'revoked_reason' => $reason, 'revoked_by' => $auth->userId]);

        return response()->json(self::certificate(DB::table('certificates')->where('id', $id)->first()), 201);
    }

    /** Public: anyone holding a printed certificate can check it, whichever institute issued it. */
    public function verify(string $code): JsonResponse
    {
        $empty = ['code' => $code, 'valid' => false, 'learnerName' => null, 'courseTitle' => null, 'issuedAt' => null, 'revokedAt' => null];
        $found = preg_match('/^[A-Z0-9]{'.self::CODE_LENGTH.'}$/', $code) ? DB::table('certificates')->where('code', $code)->first() : null;
        if (! $found) {
            return response()->json($empty + ['reason' => 'No certificate has that code']);
        }

        return response()->json(['code' => $code, 'valid' => $found->revoked_at === null, 'learnerName' => $found->learner_name,
            'courseTitle' => $found->course_title, 'issuedAt' => Iso::from($found->issued_at), 'revokedAt' => Iso::from($found->revoked_at),
            'reason' => $found->revoked_at ? 'This certificate has been revoked' : null]);
    }

    private function freshCode(): string
    {
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $code = '';
            foreach (str_split(random_bytes(self::CODE_LENGTH)) as $byte) {
                $code .= self::ALPHABET[ord($byte) % 32];
            }
            if (! DB::table('certificates')->where('code', $code)->exists()) {
                return $code;
            }
        }
        throw ApiProblem::conflict('Could not allocate a certificate code — please try again');
    }

    private function templateRules(bool $create): array
    {
        $req = $create ? 'required' : 'sometimes';

        return ['name' => [$req, 'string', 'min:3', 'max:160'], 'title' => [$req, 'string', 'min:3', 'max:200'], 'body' => [$req, 'string', 'min:10', 'max:2000'],
            'signatoryName' => ['sometimes', 'nullable', 'string', 'max:160'], 'signatoryTitle' => ['sometimes', 'nullable', 'string', 'max:160']];
    }

    private static function template(object $t, int $issued): array
    {
        return ['id' => $t->id, 'name' => $t->name, 'title' => $t->title, 'body' => $t->body, 'signatoryName' => $t->signatory_name,
            'signatoryTitle' => $t->signatory_title, 'issuedCount' => $issued, 'createdAt' => Iso::from($t->created_at)];
    }

    private static function certificate(object $c): array
    {
        return ['id' => $c->id, 'code' => $c->code, 'courseId' => $c->course_id, 'courseTitle' => $c->course_title, 'userId' => $c->user_id,
            'learnerName' => $c->learner_name, 'issuedAt' => Iso::from($c->issued_at), 'revokedAt' => Iso::from($c->revoked_at),
            'revokedReason' => $c->revoked_reason, 'title' => $c->title, 'body' => $c->body, 'signatoryName' => $c->signatory_name,
            'signatoryTitle' => $c->signatory_title];
    }
}
