import { makePdf } from '@job4me/imports/testing';
import { expect, test } from '@playwright/test';
import {
  addVirtualAuthenticator,
  enrollAccount,
  expectAccessible,
  state,
  watchConsole,
} from '../helpers';

// Phase 1: the profile page, its completeness and its rubrics, with a second account.

test('fills the profile, follows its completeness and imports a CV', async ({ page }) => {
  const problems = watchConsole(page);
  await addVirtualAuthenticator(page);
  await enrollAccount(page, state().profileLink);

  await page.getByRole('link', { name: 'Profil' }).first().click();
  await expect(page.getByRole('heading', { name: 'Profil', level: 1 })).toBeVisible();
  await expect(page.getByText('Profil complet à 0 %')).toBeVisible();
  await expectAccessible(page);

  const identity = page.locator('#profile-identity');
  await identity.getByLabel('Nom complet').fill('Prénom Nom');
  await identity.getByLabel('Adresse e-mail').fill('prenom.nom@example.org');
  await identity.getByLabel('Téléphone').fill('+32 470 12 34 56');
  await identity.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(identity.getByRole('status')).toHaveText('Enregistré.');

  const skills = page.locator('#rubric-skills');
  await skills.getByRole('button', { name: 'Ajouter' }).click();
  await skills.getByLabel('Nom').fill('Excel');
  await skills.getByLabel('Niveau').selectOption({ label: 'Expert' });
  await skills.getByRole('button', { name: 'Enregistrer' }).click();
  // The list refreshes before the form closes: read the entry, not the form's options.
  const excel = skills.getByRole('listitem').filter({ hasText: 'Excel' });
  await expect(excel).toContainText('Expert');
  await expect(skills.getByRole('button', { name: 'Enregistrer' })).toBeHidden();

  const weights = { identity: 10, skills: 10 / 3 };
  await expect(
    page.getByText(`Profil complet à ${Math.round(weights.identity + weights.skills)} %`),
  ).toBeVisible();

  await skills.getByRole('button', { name: 'Supprimer' }).click();
  await expect(skills.getByText("Rien pour l'instant.")).toBeVisible();
  await expectAccessible(page);

  // Imports: a CV accepted, then read by the isolated extractor; a file that is not one refused.
  const imports = page.locator('#profile-imports');
  const file = imports.getByLabel('Fichier');
  const send = imports.getByRole('button', { name: 'Importer' });

  await file.setInputFiles({
    name: 'cv.pdf',
    mimeType: 'application/pdf',
    buffer: makePdf([['Alex Exemple', 'Analyste de données à Bruxelles']]),
  });
  await send.click();
  await expect(imports.getByText('Fichier reçu : la lecture commence.')).toBeVisible();
  await expect(imports.getByText('CV en PDF')).toBeVisible();
  // On the containers the extractor reads it and the worker, without a Claude key, proposes the
  // contact details only; the test server alone has neither.
  const stack = Boolean(process.env.E2E_BASE_URL);
  // The badge, not the line "1 proposition à relire".
  const step = imports.getByText(stack ? 'À relire' : 'En attente de lecture', { exact: true });
  await expect(step).toBeVisible({ timeout: 30_000 });
  if (stack) {
    await expect(imports.getByText("L'IA n'est pas configurée sur ce serveur")).toBeVisible();
  }

  await file.setInputFiles({
    name: 'cv.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('MZ'),
  });
  await send.click();
  await expect(imports.getByRole('alert')).toContainText("Ce fichier n'est pas accepté");
  await expectAccessible(page);

  // Review, on the containers: the name found in the CV, kept field by field.
  if (stack) {
    await imports.getByRole('link', { name: 'Relire les propositions' }).first().click();
    await expect(
      page.getByRole('heading', { name: "Relecture de l'import", level: 1 }),
    ).toBeVisible();
    await expect(page.getByText('Nom complet : Alex Exemple')).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Garder' }).click();
    await expect(page.getByText('Tout est relu : votre profil est à jour.')).toBeVisible();
    await page.getByRole('link', { name: '← Retour au profil' }).click();
    await expect(identity.getByLabel('Nom complet')).toHaveValue('Alex Exemple');
  }

  // Deleting the import (phase 1 review, finding 14): its file and text go, the profile keeps
  // what was accepted.
  const imported = imports.getByRole('listitem').filter({ hasText: 'CV en PDF' });
  await imported.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await imported.getByRole('button', { name: 'Supprimer définitivement' }).click();
  await expect(imports.getByText('Aucun import pour le moment.')).toBeVisible();
  if (stack) await expect(identity.getByLabel('Nom complet')).toHaveValue('Alex Exemple');

  // Keywords from the AI: a target job first, then one request queued for the worker.
  const targets = page.locator('#rubric-target-jobs');
  await targets.getByRole('button', { name: 'Ajouter' }).click();
  await targets.getByLabel('Intitulé').fill('Analyste de données');
  await targets.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(
    targets.getByRole('listitem').filter({ hasText: 'Analyste de données' }),
  ).toBeVisible();
  const keywords = page.locator('#rubric-keywords');
  await keywords.getByRole('button', { name: "Proposer avec l'IA" }).click();
  if (stack) {
    await expect(keywords.getByRole('alert')).toContainText("L'IA n'est pas configurée", {
      timeout: 30_000,
    });
  } else {
    await expect(keywords.getByRole('status')).toHaveText('Demande transmise…');
  }

  // Documents (phase 4): the master CV of the target job, built from the profile, then trimmed.
  await skills.getByRole('button', { name: 'Ajouter' }).click();
  await skills.getByLabel('Nom').fill('SQL');
  await skills.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(skills.getByRole('listitem').filter({ hasText: 'SQL' })).toBeVisible();
  await page.getByRole('link', { name: 'Documents' }).first().click();
  await expect(page.getByRole('heading', { name: 'Documents', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Créer le CV maître' }).click();
  await expect(
    page.getByRole('heading', { name: 'CV maître : Analyste de données', level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Aperçu de la version 1' })).toContainText('SQL');
  await expectAccessible(page);
  await page.getByRole('checkbox', { name: 'SQL' }).uncheck();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('status')).toHaveText('Version 2 enregistrée.');
  await expect(page.getByRole('region', { name: 'Aperçu de la version 2' })).not.toContainText(
    'SQL',
  );
  await expect(page.getByText(/^Version 2 · .* · vos choix$/)).toBeVisible();
  await expectAccessible(page);
  // The PDF and the DOCX of that version, the identity inserted at the download.
  for (const [label, file] of [
    ['Télécharger en PDF', 'CV - Analyste de données.pdf'],
    ['Télécharger en DOCX', 'CV - Analyste de données.docx'],
  ] as const) {
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: label }).click();
    expect((await download).suggestedFilename()).toBe(file);
  }

  // The dossier of an offer (phase 4, lot 3): the CV adapted, the letter and the mail, no AI.
  await page.getByRole('link', { name: 'Offres' }).first().click();
  await page.getByRole('button', { name: 'Ajouter une offre' }).click();
  const offerForm = page.locator('form');
  await offerForm.getByLabel('Intitulé').fill('Data Analyst (H/F/X)');
  await offerForm.getByLabel('Employeur').fill('Exemple Retail');
  await offerForm.getByLabel("Texte de l'annonce").fill('Requêtes SQL et tableaux de bord.');
  await offerForm.getByRole('button', { name: 'Ajouter' }).click();
  await expect(page.getByRole('status')).toHaveText('Offre ajoutée.');
  await page
    .getByRole('listitem')
    .filter({ hasText: 'Data Analyst (H/F/X)' })
    .getByRole('link', { name: 'Data Analyst (H/F/X)' })
    .click();
  await page.getByRole('button', { name: 'Préparer le dossier' }).click();
  await expect(
    page.getByRole('heading', { name: 'Dossier : Data Analyst (H/F/X)', level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'CV adapté : Analyste de données' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Lettre de motivation' })).toContainText(
    'Objet : Candidature au poste « Data Analyst (H/F/X) »',
  );
  await expect(page.getByRole('region', { name: 'Mail au recruteur' })).toContainText(
    'Je vous adresse ma candidature au poste « Data Analyst (H/F/X) » proposé par Exemple Retail.',
  );
  await expectAccessible(page);
  const letter = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Lettre en PDF' }).click();
  expect((await letter).suggestedFilename()).toBe('Lettre - Data Analyst (H F X).pdf');
  // A line corrected by hand: Mehdi's own words, a new version of the letter.
  await page.getByRole('button', { name: 'Corriger la lettre' }).click();
  await page.getByRole('button', { name: 'Modifier « Madame, Monsieur, »' }).click();
  await page.getByLabel('Votre phrase').fill('Bonjour,');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('button', { name: 'Modifier « Bonjour, »' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Terminer la correction' }).click();
  await expect(page.getByRole('region', { name: 'Lettre de motivation' })).toContainText(
    'Bonjour,',
  );
  // Marked ready, then version 1 compared and brought back: the dossier goes back to draft.
  const status = page.getByRole('region', { name: 'Statut du dossier' });
  await status.getByRole('button', { name: 'Marquer prêt' }).click();
  await expect(status.getByRole('button', { name: 'Repasser en brouillon' })).toBeVisible();
  const letterCard = page.getByRole('region', { name: 'Lettre de motivation' });
  await letterCard.getByText('2 versions').click();
  await letterCard
    .getByRole('button', { name: 'Comparer la version 1 avec la version courante' })
    .click();
  await expect(letterCard).toContainText('« Madame, Monsieur, » devenu « Bonjour, »');
  await expectAccessible(page);
  await letterCard.getByRole('button', { name: 'Rétablir la version 1' }).click();
  await expect(letterCard.getByText('3 versions')).toBeVisible();
  await expect(status.getByRole('button', { name: 'Marquer prêt' })).toBeVisible();
  // The writing by Claude, on demand: queued here; on the stack, without a key, it says so.
  const writing = page.getByRole('region', { name: 'Rédaction par Claude' });
  await writing.getByRole('button', { name: 'Rédiger avec Claude' }).click();
  if (stack) {
    await expect(writing.getByRole('alert')).toContainText('L’IA n’est pas configurée', {
      timeout: 30_000,
    });
  } else {
    await expect(writing.getByRole('status')).toHaveText('Rédaction en cours…');
  }
  // Back on the offer, the dossier opens: it is never prepared twice.
  await page.getByRole('link', { name: 'Voir l’offre' }).click();
  await page.getByRole('link', { name: 'Ouvrir le dossier' }).click();
  await expect(
    page.getByRole('heading', { name: 'Dossier : Data Analyst (H/F/X)', level: 1 }),
  ).toBeVisible();

  // Its application (phase 5, lot 1): the dossier ready, applied by the site, marked sent by hand.
  await status.getByRole('button', { name: 'Marquer prêt' }).click();
  await expect(status.getByRole('button', { name: 'Repasser en brouillon' })).toBeVisible();
  await page.getByRole('button', { name: 'Suivre la candidature' }).click();
  await expect(page.getByRole('heading', { name: 'Data Analyst (H/F/X)', level: 1 })).toBeVisible();
  await expect(page.getByText('Exemple Retail · Dossier prêt · par le site')).toBeVisible();
  await page.getByLabel('Note (facultative)').fill('Postulé sur le site de l’employeur.');
  await page.getByRole('button', { name: 'Marquer envoyée' }).click();
  const history = page.getByRole('region', { name: 'Historique' });
  await expect(history.getByRole('listitem')).toHaveCount(2);
  await expect(history.getByRole('listitem').first()).toContainText('Envoyée · par vous');
  await expect(history).toContainText('Postulé sur le site de l’employeur.');
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Toutes les candidatures' }).click();
  await expect(page.getByRole('heading', { name: 'Envoyée (1)', level: 2 })).toBeVisible();
  await expectAccessible(page);

  // An application by mail (phase 5, lot 3): the offer gives the employer's address. Approved, it
  // is scheduled after the cancellation delay, then cancelled before it leaves. On the stack,
  // without a linked Gmail mailbox, the guard holds it.
  await page.getByRole('link', { name: 'Offres' }).first().click();
  await page.getByRole('button', { name: 'Ajouter une offre' }).click();
  const mailOffer = page.locator('form');
  await mailOffer.getByLabel('Intitulé').fill('Contrôleur de gestion (H/F/X)');
  await mailOffer.getByLabel('Employeur').fill('Exemple Retail');
  await mailOffer
    .getByLabel("Texte de l'annonce")
    .fill('Reporting mensuel. Envoyez votre CV à jobs@exemple-retail.be.');
  await mailOffer.getByRole('button', { name: 'Ajouter' }).click();
  await expect(page.getByRole('status')).toHaveText('Offre ajoutée.');
  await page
    .getByRole('listitem')
    .filter({ hasText: 'Contrôleur de gestion (H/F/X)' })
    .getByRole('link', { name: 'Contrôleur de gestion (H/F/X)' })
    .click();
  await page.getByRole('button', { name: 'Préparer le dossier' }).click();
  const mailDossier = page.getByRole('region', { name: 'Statut du dossier' });
  await mailDossier.getByRole('button', { name: 'Marquer prêt' }).click();
  await expect(mailDossier.getByRole('button', { name: 'Repasser en brouillon' })).toBeVisible();
  await page.getByRole('button', { name: 'Suivre la candidature' }).click();
  const byMail = page.getByRole('region', { name: 'Envoi par mail' });
  await expect(byMail).toContainText(
    'Destinataire : jobs@exemple-retail.be (adresse de l’employeur, trouvée dans l’annonce).',
  );
  if (stack) {
    await expect(byMail.getByRole('alert')).toContainText('aucune boîte Gmail valide n’est liée');
    await expect(byMail.getByRole('button', { name: 'Approuver l’envoi' })).toHaveCount(0);
  } else {
    await expect(byMail).toContainText('Mode test : le mail partira vers votre propre adresse');
    await byMail.getByRole('button', { name: 'Approuver l’envoi' }).click();
    await expect(byMail).toContainText('Programmée : part le');
    await expectAccessible(page);
    await byMail.getByRole('button', { name: 'Annuler l’envoi' }).click();
    await expect(byMail.getByRole('button', { name: 'Approuver l’envoi' })).toBeVisible();
  }

  // Settings > AI: the spending against the caps, never the content of the calls.
  await page.getByRole('link', { name: 'Paramètres' }).first().click();
  await page
    .getByRole('navigation', { name: 'Pages des paramètres' })
    .getByRole('link', { name: 'IA' })
    .click();
  await expect(page.getByRole('heading', { name: 'IA', level: 1 })).toBeVisible();
  // In euros, the cap of the plan for the week and the global one for the month (ADR 0026).
  await expect(
    page.getByText('Cette semaine, depuis lundi : 0 € sur un plafond de 3 € (formule Premium)'),
  ).toBeVisible();
  await expect(
    page.getByText(/^Ce mois-ci, toute l'installation : 0 € sur un plafond de 15 €$/),
  ).toBeVisible();
  await expectAccessible(page);

  // Settings > Mailbox (phase 5, lot 2): no Google client on these servers, nothing to link. The
  // test mail goes through the simulated transport here; on the stack, Gmail waits for a mailbox.
  await page
    .getByRole('navigation', { name: 'Pages des paramètres' })
    .getByRole('link', { name: 'Boîte mail' })
    .click();
  await expect(page.getByRole('heading', { name: 'Boîte mail', level: 1 })).toBeVisible();
  const mailbox = page.getByRole('region', { name: 'Boîte liée' });
  await expect(mailbox).toContainText('Aucune boîte liée.');
  await expect(mailbox).toContainText('Aucun client Google sur ce serveur');
  const testMail = page.getByRole('region', { name: 'Mail de test' });
  if (stack) {
    await expect(mailbox).toContainText('Les mails partent de la boîte Gmail liée');
    await expect(testMail.getByRole('button', { name: 'Envoyer un test' })).toBeDisabled();
  } else {
    await expect(mailbox).toContainText('Tests : les mails sont simulés');
    await testMail.getByRole('button', { name: 'Envoyer un test' }).click();
    await expect(page.getByRole('status')).toHaveText(/^Mail de test envoyé à \S+@example\.org\.$/);
  }
  await expectAccessible(page);
  // Google's return lands here with its outcome; an unknown one is dropped.
  await page.goto('/settings/mail?link=cancelled');
  await expect(page.getByText('Liaison annulée chez Google : rien n’a été lié.')).toBeVisible();
  await page.goto('/settings/mail?link=%3Cscript%3E');
  await expect(page.getByRole('heading', { name: 'Boîte mail', level: 1 })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // Settings > Envois (phase 5, lot 3a): test mode on and approval by default; the stop button
  // in one gesture, sending again after a fresh check; rules within their bounds.
  await page
    .getByRole('navigation', { name: 'Pages des paramètres' })
    .getByRole('link', { name: 'Envois' })
    .click();
  await expect(page.getByRole('heading', { name: 'Envois', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Mode test : tout part vers votre propre adresse')).toBeChecked();
  await expect(page.getByLabel('Envoi automatique selon ces règles')).not.toBeChecked();
  await expect(page.getByLabel('Score minimum')).toHaveValue('85');
  const sendingState = page.getByRole('region', { name: 'État des envois' });
  await sendingState.getByRole('button', { name: 'Arrêter tous les envois' }).click();
  await expect(sendingState.getByRole('alert')).toContainText('Envois arrêtés depuis le');
  await expectAccessible(page);
  await sendingState.getByRole('button', { name: 'Reprendre les envois' }).click();
  await expect(sendingState.getByRole('button', { name: 'Arrêter tous les envois' })).toBeVisible();
  await page.getByLabel('Score minimum').fill('90');
  await page.getByRole('button', { name: 'Enregistrer les règles' }).click();
  await expect(page.getByRole('status')).toHaveText('Règles enregistrées.');
  await expect(page.getByLabel('Score minimum')).toHaveValue('90');

  // Settings > Abonnement (phase 6, lot 1): Premium by default; the week's quotas count the two
  // dossiers prepared above. Basic, by a simulated payment, leaves one dossier a week: over it.
  await page
    .getByRole('navigation', { name: 'Pages des paramètres' })
    .getByRole('link', { name: 'Abonnement' })
    .click();
  await expect(page.getByRole('heading', { name: 'Abonnement', level: 1 })).toBeVisible();
  const plan = page.getByRole('region', { name: 'Votre formule' });
  await expect(plan).toContainText('Premium : 24,99 € TTC par mois, paiement simulé.');
  const quotas = page.getByRole('region', { name: 'Quotas de la semaine' });
  await expect(quotas.getByRole('progressbar', { name: 'Dossiers préparés' })).toHaveAttribute(
    'aria-valuenow',
    '2',
  );
  await expect(quotas).toContainText('2 sur 10');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Passer en Basic' }).click();
  const confirm = page.getByRole('dialog', { name: 'Passer en Basic ?' });
  await expect(confirm).toContainText('aucune carte, aucun prélèvement');
  await confirm.getByRole('button', { name: 'Passer en Basic' }).click();
  await expect(page.getByRole('status')).toHaveText('Formule Basic en vigueur.');
  await expect(plan).toContainText('Basic : 9,99 € TTC par mois, paiement simulé.');
  await expect(quotas).toContainText('2 sur 1');
  await expect(page.getByRole('region', { name: 'Changements de formule' })).toContainText(
    'de Premium à Basic, 9,99 € TTC par mois, paiement simulé',
  );
  await expectAccessible(page);

  // The home page (phase 5, lot 4): the summary of the week and the state of the sending; the
  // quotas left (phase 6, lot 1).
  await page.getByRole('link', { name: 'Accueil' }).first().click();
  const week = page.getByRole('region', { name: 'Cette semaine', exact: true });
  await expect(week).toContainText('1 mail à approuver');
  await expect(week).toContainText('Aucun envoi programmé.');
  await expect(week).toContainText('1 candidature envoyée');
  await expect(page.getByRole('region', { name: 'État des envois' })).toBeVisible();
  await expect(week).toContainText('Dossiers préparés : 2 sur 1');
  await expectAccessible(page);

  // Back to Premium, the plan of every day.
  await page.getByRole('link', { name: "Voir l'abonnement" }).click();
  await page.getByRole('button', { name: 'Passer en Premium' }).click();
  await page
    .getByRole('dialog', { name: 'Passer en Premium ?' })
    .getByRole('button', { name: 'Passer en Premium' })
    .click();
  await expect(page.getByRole('status')).toHaveText('Formule Premium en vigueur.');

  // The coach (phase 6, lot 4): a message queued; the reply on its way here (no worker), or failed
  // on the stack (no AI key); then the conversation erased in one gesture.
  await page.getByRole('link', { name: 'Coach', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Coach', level: 1 })).toBeVisible();
  const conversation = page.getByRole('region', { name: 'Conversation' });
  await expect(conversation).toContainText('Posez votre première question');
  await conversation.getByLabel('Votre message').fill('Quelle offre viser cette semaine ?');
  await conversation.getByRole('button', { name: 'Envoyer' }).click();
  await expect(conversation).toContainText('Quelle offre viser cette semaine ?');
  if (stack) {
    await expect(conversation.getByRole('alert')).toContainText("l'IA n'est pas configurée", {
      timeout: 30_000,
    });
  } else {
    await expect(conversation.getByRole('status')).toHaveText('Le coach réfléchit…');
  }
  await expectAccessible(page);
  await conversation.getByRole('button', { name: 'Effacer la conversation' }).click();
  await page
    .getByRole('dialog', { name: 'Effacer la conversation ?' })
    .getByRole('button', { name: 'Effacer', exact: true })
    .click();
  await expect(conversation).toContainText('Posez votre première question');
  expect(problems).toEqual([]);
});
