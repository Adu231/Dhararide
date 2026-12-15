import assert from 'node:assert/strict';
import test from 'node:test';
import {
  verifyAppOtpBodySchema,
  adminVerifyOtpBodySchema,
  adminStepUpVerifyBodySchema,
} from '../src/modules/auth/auth.validators';
import { generateAlphabeticOtp } from '../src/modules/auth/cryptoService';
import { HttpSmsGatewayAdapter } from '../src/modules/auth/smsGateway';

test('generateAlphabeticOtp generates 6 uppercase A-Z characters with no digits or lowercase', () => {
  for (let i = 0; i < 200; i += 1) {
    const otp = generateAlphabeticOtp(6);
    assert.equal(otp.length, 6);
    assert.match(otp, /^[A-Z]{6}$/);
    assert.equal(/\d/.test(otp), false);
    assert.equal(/[a-z]/.test(otp), false);
  }
});

test('OTP validators accept 6 uppercase A-Z letters and reject numeric, lowercase, malformed, and wrong-length inputs', () => {
  assert.equal(
    verifyAppOtpBodySchema.safeParse({ phone: '9876543210', otp: 'ASDFGH' }).success,
    true,
  );
  assert.equal(
    adminVerifyOtpBodySchema.safeParse({ challengeToken: 'challenge-token-1234', otp: 'QWERTY' })
      .success,
    true,
  );
  assert.equal(
    adminStepUpVerifyBodySchema.safeParse({ challengeToken: 'challenge-token-1234', otp: 'ZXCVBN' })
      .success,
    true,
  );

  const invalidOtps = [
    '123456',
    '1234',
    'asdfgh',
    'Asdfgh',
    'ASD123',
    'ASD GH',
    'ASD-GH',
    'ABCDE',
    'ABCDEFG',
    '',
  ];

  for (const invalidOtp of invalidOtps) {
    assert.equal(
      verifyAppOtpBodySchema.safeParse({ phone: '9876543210', otp: invalidOtp }).success,
      false,
      `Expected verifyAppOtpBodySchema to reject "${invalidOtp}"`,
    );
    assert.equal(
      adminVerifyOtpBodySchema.safeParse({
        challengeToken: 'challenge-token-1234',
        otp: invalidOtp,
      }).success,
      false,
      `Expected adminVerifyOtpBodySchema to reject "${invalidOtp}"`,
    );
    assert.equal(
      adminStepUpVerifyBodySchema.safeParse({
        challengeToken: 'challenge-token-1234',
        otp: invalidOtp,
      }).success,
      false,
      `Expected adminStepUpVerifyBodySchema to reject "${invalidOtp}"`,
    );
  }
});

test('HttpSmsGatewayAdapter transmits exact 6-letter uppercase OTP verbatim', async () => {
  let sentBody: Record<string, string> = {};
  const adapter = new HttpSmsGatewayAdapter({
    baseUrl: 'https://smsgate.example.com',
    dispatchSecret: 'dispatch-secret-xyz',
    fetchImpl: async (_url, init) => {
      sentBody = JSON.parse(String(init?.body)) as Record<string, string>;
      return new Response(
        JSON.stringify({ success: true, messageId: 'gw_alpha_1', status: 'Queued' }),
        { status: 202 },
      );
    },
  });

  const result = await adapter.sendOtp({
    phone: '+919876543210',
    otp: 'ASDFGH',
    purpose: 'app_login',
    ttlSeconds: 120,
  });

  assert.equal(result.accepted, true);
  assert.equal(sentBody.to, '+919876543210');
  assert.ok(sentBody.message.includes('ASDFGH'));
});

