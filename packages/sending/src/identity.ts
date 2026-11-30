import { type Identity, identitySchema } from '@job4me/contracts';
import { eq, schema, type Transaction } from '@job4me/db';
import { aadFor, decrypt } from '@job4me/security';

// The identity in the header of the CV and the letter (ADR 0020): decrypted for a rendering only,
// never stored with a document, never sent to the AI.

export const NO_IDENTITY: Identity = {
  fullName: null,
  email: null,
  phone: null,
  commune: null,
  drivingLicences: [],
  transport: [],
};

export async function loadIdentity(
  tx: Transaction,
  identityKey: Buffer,
  userId: string,
): Promise<Identity> {
  const [secret] = await tx
    .select({ ciphertext: schema.profileIdentities.ciphertext })
    .from(schema.profileIdentities)
    .where(eq(schema.profileIdentities.userId, userId));
  if (!secret) return NO_IDENTITY;
  return identitySchema.parse(
    JSON.parse(
      decrypt(
        identityKey,
        secret.ciphertext,
        aadFor('profile_identity', 'ciphertext', userId),
      ).toString('utf8'),
    ),
  );
}
