<?php

return [
    'jwt' => [
        'secret' => env('JWT_SECRET'),
        'access_ttl' => (int) env('JWT_ACCESS_TTL', 900),
        'refresh_ttl_days' => (int) env('JWT_REFRESH_TTL_DAYS', 30),
        'issuer' => 'akechi',
        'audience' => 'akechi-api',
    ],

    // Argon2id parameters, the same the NestJS API used, so imported hashes need no rehash.
    'argon2' => [
        'memory_cost' => 65536,
        'time_cost' => 3,
        'threads' => 4,
    ],

    // Self-service sign-up may only pick these roles; everything else is granted by an admin.
    'self_service_roles' => ['teacher', 'student', 'parent', 'counsellor', 'placement-officer', 'content-author'],

    'session_ttl_days' => 30,

    // AI drafting (phase 4c-2): off unless provider=anthropic with a key and both models.
    'ai' => [
        'provider' => env('AI_PROVIDER', 'disabled'),
        'api_key' => env('AI_API_KEY', ''),
        'base_url' => env('AI_BASE_URL', ''),
        'model_fast' => env('AI_MODEL_FAST', ''),
        'model_smart' => env('AI_MODEL_SMART', ''),
    ],

    // Sign-in providers: offered only when both id and secret are set.
    'oauth' => [
        'google' => ['id' => env('OAUTH_GOOGLE_ID', ''), 'secret' => env('OAUTH_GOOGLE_SECRET', '')],
        'microsoft' => ['id' => env('OAUTH_MICROSOFT_ID', ''), 'secret' => env('OAUTH_MICROSOFT_SECRET', '')],
        'github' => ['id' => env('OAUTH_GITHUB_ID', ''), 'secret' => env('OAUTH_GITHUB_SECRET', '')],
    ],
];
