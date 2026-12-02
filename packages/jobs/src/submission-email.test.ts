import { describe, it, expect } from 'vitest';
import { sealToken, submissionEmailSchema } from './index';
import { submissionEmail } from '../../../apps/worker/src/submission-email';

const key = 'ab'.repeat(32);
const receipt = {
  schemaVersion: 1,
  registrationId: '00000000-0000-4000-8000-000000000001',
  organizationId: '00000000-0000-4000-8000-000000000002',
  to: 'participant@example.invalid',
  contestName: 'Concorso sintetico',
  editionName: 'Edizione sintetica',
  submittedAt: '2026-12-02T10:00:00Z',
};
const event = {
  registrationId: receipt.registrationId,
  organizationId: receipt.organizationId,
  payload: { encryptedReceipt: sealToken(JSON.stringify(receipt), key) },
};
describe('final submission email', () => {
  it('uses the frozen receipt, explicit timezone and a normal authenticated link', () => {
    const mail = submissionEmail(event, key, 'http://127.0.0.1:3100');
    expect(mail.to).toBe(receipt.to);
    expect(mail.subject).toBe('Lumio — iscrizione definitivamente inviata');
    for (const value of [
      receipt.contestName,
      receipt.editionName,
      receipt.registrationId,
      'Europe/Rome',
      '11:00:00',
      'non sono più modificabili',
      'decisione separata',
    ])
      expect(mail.text).toContain(value);
    expect(mail.text).toContain(
      `http://127.0.0.1:3100/registrations/${receipt.registrationId}`,
    );
    expect(JSON.stringify(event.payload)).not.toContain(receipt.to);
    expect(mail.text).not.toMatch(/contentToken|storageKey|\?token|#token/);
    expect(submissionEmail(event, key, 'http://127.0.0.1:3100')).toEqual(mail);
  });
  it('rejects malformed, tampered, extra-field and cross-tenant payloads', () => {
    expect(() =>
      submissionEmail({ ...event, payload: {} }, key, 'http://localhost'),
    ).toThrow();
    expect(() =>
      submissionEmail(
        { ...event, payload: { encryptedReceipt: 'invalid' } },
        key,
        'http://localhost',
      ),
    ).toThrow();
    expect(() =>
      submissionEmail(
        { ...event, organizationId: receipt.registrationId },
        key,
        'http://localhost',
      ),
    ).toThrow('INVALID_PAYLOAD');
    expect(() =>
      submissionEmail(
        { ...event, registrationId: receipt.organizationId },
        key,
        'http://localhost',
      ),
    ).toThrow('INVALID_PAYLOAD');
    expect(() =>
      submissionEmail(event, 'cd'.repeat(32), 'http://localhost'),
    ).toThrow();
    expect(
      submissionEmailSchema.safeParse({ ...receipt, contentToken: 'secret' })
        .success,
    ).toBe(false);
  });
});
