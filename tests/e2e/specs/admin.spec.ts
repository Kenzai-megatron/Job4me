import { expect, test } from '@playwright/test';
import {
  addVirtualAuthenticator,
  enrollAccount,
  expectAccessible,
  state,
  watchConsole,
} from '../helpers';

// Phase 8 (ADR 0031): the admin space creates a test profile, opens it, comes back to the own
// account and deletes it. No collection is started: these tests never reach a real source.

test('creates, opens and deletes a test profile from the admin space', async ({ page }) => {
  const problems = watchConsole(page);
  await addVirtualAuthenticator(page);
  await enrollAccount(page, state().adminLink);

  await page.getByRole('link', { name: 'Admin' }).first().click();
  const title = page.getByRole('heading', { name: 'Espace administrateur', level: 1 });
  await expect(title).toBeVisible();
  // The own account is listed, without any button: it is neither opened nor deleted from here.
  const own = page.getByRole('listitem').filter({ hasText: 'Votre compte' });
  await expect(own).toBeVisible();
  await expect(own.getByRole('button')).toHaveCount(0);

  await page.getByRole('textbox', { name: 'Nom du profil' }).fill('Comptable junior');
  await page.getByRole('button', { name: 'Créer le profil' }).click();
  await expect(page.getByRole('status')).toHaveText('Profil « Comptable junior » créé.');
  const profile = page.getByRole('listitem').filter({ hasText: 'Comptable junior' });
  await expect(profile).toContainText('Profil de test');
  await expect(profile).toContainText('0 offre · jamais collecté');
  await expectAccessible(page);

  // Opened: every page works for the test profile, under a banner that leads back.
  await profile.getByRole('button', { name: 'Ouvrir ce profil' }).click();
  const banner = page.getByRole('region', { name: 'Profil de test ouvert' });
  await expect(banner).toContainText(
    'Vous êtes dans le profil de test « Comptable junior » : ses envois sont simulés.',
  );
  await expect(page.getByRole('heading', { name: 'Profil', level: 1 })).toBeVisible();
  await expectAccessible(page);

  await banner.getByRole('button', { name: 'Revenir à mon compte' }).click();
  await expect(title).toBeVisible();
  await expect(banner).toBeHidden();

  // Deleted once its name is typed again.
  await profile.getByRole('button', { name: 'Supprimer' }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Supprimer le profil' });
  await expect(confirm).toBeDisabled();
  await dialog
    .getByRole('textbox', { name: 'Recopiez le nom du profil pour confirmer' })
    .fill('Comptable junior');
  await confirm.click();
  await expect(page.getByRole('status')).toHaveText('Profil « Comptable junior » supprimé.');
  await expect(profile).toHaveCount(0);
  expect(problems).toEqual([]);
});
