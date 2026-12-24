import { describe, it, expect } from 'vitest';
import {
  WEBHOOK_MAX_ATTEMPTS,
  createApiKeySchema,
  signatureHeader,
  signaturePayload,
  webhookBackoffMs,
  writeWebhookSchema,
} from './platform.schema';

describe('webhook signatures', () => {
  it('signs the timestamp together with the body, so a delivery cannot be replayed later', () => {
    expect(signaturePayload(1753600000, '{"a":1}')).toBe('1753600000.{"a":1}');
    expect(signatureHeader(1753600000, 'abc')).toBe('t=1753600000,v1=abc');
  });
});

describe('webhook retries', () => {
  it('backs off, and stops rather than hammering a dead endpoint forever', () => {
    // The argument is attempts *made*, which is the number the delivery row already holds.
    expect(webhookBackoffMs(1)).toBe(60_000);
    expect(webhookBackoffMs(2)).toBe(300_000);
    expect(webhookBackoffMs(3)).toBe(1_500_000);
    expect(webhookBackoffMs(WEBHOOK_MAX_ATTEMPTS)).toBeNull();
    expect(webhookBackoffMs(0)).toBeNull();
  });
});

describe('webhook endpoints', () => {
  it('refuses an endpoint subscribed to nothing — that is a broken integration, not a quiet one', () => {
    expect(
      writeWebhookSchema.safeParse({ name: 'CRM sync', url: 'https://example.com/hook', events: [] }).success,
    ).toBe(false);
  });

  it('refuses a URL that is not http(s)', () => {
    expect(
      writeWebhookSchema.safeParse({
        name: 'CRM sync',
        url: 'file:///etc/passwd',
        events: ['crm.lead.assigned'],
      }).success,
    ).toBe(false);
  });
});

describe('API keys', () => {
  it('refuses a key with no scopes — a credential that can do anything is not a scope, it is a gap', () => {
    expect(createApiKeySchema.safeParse({ name: 'Reporting', scopes: [] }).success).toBe(false);
    expect(createApiKeySchema.safeParse({ name: 'Reporting', scopes: ['crm.lead.view'] }).success).toBe(true);
  });
});
