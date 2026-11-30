import { z } from 'zod';

/** Error codes the API returns; the interface translates them (never shows raw messages). */
export const errorCodes = [
  'validation_error',
  'invalid_body',
  'payload_too_large',
  'unsupported_media_type',
  'not_found',
  'unauthenticated',
  'forbidden',
  'csrf_failed',
  'reauth_required',
  'rate_limited',
  'locked',
  'invalid_credentials',
  'invalid_code',
  'link_invalid',
  'passkey_failed',
  'password_too_weak',
  'last_sign_in_method',
  'totp_not_ready',
  'push_not_configured',
  'duplicate',
  'limit_reached',
  'unsupported_file',
  'file_too_large',
  'file_too_complex',
  'file_protected',
  'file_macros',
  'keywords_need_target_job',
  'dossier_needs_target_job',
  'document_blocked',
  'version_conflict',
  'dossier_blocked',
  'cv_too_long',
  'status_not_allowed',
  'mail_not_linked',
  'mail_link_unavailable',
  'mail_link_invalid',
  'mail_send_failed',
  'no_recipient',
  'send_blocked',
  'already_decided',
  'import_in_progress',
  'source_unknown',
  'source_commercial_mode',
  'offer_not_merged',
  'database_unavailable',
  'migrations_pending',
  'internal_error',
] as const;

export type ErrorCode = (typeof errorCodes)[number];

export const errorResponseSchema = z.object({
  error: z.enum(errorCodes),
  requestId: z.string().optional(),
  retryAfterSeconds: z.number().int().optional(),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
