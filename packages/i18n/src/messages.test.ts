import {
  aiCallStatuses,
  applicationActors,
  applicationChannels,
  applicationStatuses,
  auditActions,
  mailLinkOutcomes,
  mailLinkings,
  mailTransports,
  pieceProblems,
  recipientReasons,
  sendGates,
  sendGuards,
  manualTransitions,
  aiUsages,
  benchmarkErrorCodes,
  collectErrorCodes,
  cvSectionKinds,
  documentTemplates,
  errorCodes,
  exclusionReasons,
  mergeReasons,
  scoreBands,
  scoreMethods,
  scoringCriteria,
  versionOrigins,
  sourceAlertKinds,
  passTriggers,
  runStatuses,
  skipReasons,
  sourceAccesses,
  planNames,
  quotaKinds,
} from '@job4me/contracts';
import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatEuros, formatNumber, resources } from './index';

type Tree = { [key: string]: string | Tree };

function keys(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [`${prefix}${key}`] : keys(value, `${prefix}${key}.`),
  );
}

const french = keys(resources.fr.translation);

describe('translation files', () => {
  it('name every plan and every quota of a week', () => {
    for (const name of planNames) expect(french).toContain(`subscription.plans.${name}`);
    for (const kind of quotaKinds) expect(french).toContain(`subscription.quotas.${kind}`);
  });

  it('name every action of the audit log, never a bare « Événement »', () => {
    for (const action of auditActions) expect(french).toContain(`audit.actions.${action}`);
  });

  it('translate every error code the API can return', () => {
    for (const code of errorCodes) expect(french).toContain(`errors.${code}`);
  });

  it('name every status, skip reason, error and access of a source run', () => {
    const expected = [
      ...runStatuses.map((value) => `sources.statuses.${value}`),
      ...skipReasons.map((value) => `sources.skipReasons.${value}`),
      ...collectErrorCodes.map((value) => `sources.errorCodes.${value}`),
      ...sourceAccesses.map((value) => `sources.accesses.${value}`),
      ...passTriggers.map((value) => `sources.triggers.${value}`),
      ...[1, 2, 3, 4, 5, 6, 7].map((day) => `sources.weekdays.${day}`),
      ...sourceAlertKinds.map((kind) => `sources.alerts.${kind}`),
      ...mergeReasons.map((reason) => `offer.reasons.${reason}`),
      ...exclusionReasons.map((reason) => `offers.exclusions.${reason}`),
      ...scoringCriteria.map((name) => `profile.scoringCriteria.${name}`),
      ...scoreBands.map((band) => `offers.bands.${band}`),
      ...scoreBands.map((band) => `offers.bandOptions.${band}`),
      ...scoreMethods.map((method) => `offers.methods.${method}`),
      ...aiUsages.map((usage) => `ai.usages.${usage}`),
      ...aiCallStatuses.map((status) => `ai.statuses.${status}`),
      ...benchmarkErrorCodes.map((code) => `ai.reference.errors.${code}`),
      ...cvSectionKinds.map((kind) => `documents.sections.${kind}`),
      ...documentTemplates.map((name) => `documents.templates.${name}`),
      ...versionOrigins.map((origin) => `documents.origins.${origin}`),
      ...applicationStatuses.map((status) => `applications.statuses.${status}`),
      ...Object.values(manualTransitions)
        .flat()
        .map((status) => `applications.moves.${status}`),
      ...applicationChannels.map((channel) => `applications.channels.${channel}`),
      ...applicationActors.map((actor) => `applications.actors.${actor}`),
      ...mailTransports.map((transport) => `mailbox.transports.${transport}`),
      ...mailLinkOutcomes.map((outcome) => `mailbox.outcomes.${outcome}`),
      ...mailLinkings
        .filter((linking) => linking !== 'web' && linking !== 'command')
        .map((linking) => `mailbox.linkings.${linking}`),
      ...sendGuards.map((guard) => `sending.guards.${guard}`),
      ...sendGates.map((gate) => `sending.gates.${gate}`),
      ...pieceProblems.map((problem) => `sending.pieces.${problem}`),
      ...recipientReasons.map((reason) => `sending.recipientReasons.${reason}`),
    ];
    for (const key of expected) expect(french).toContain(key);
  });

  it('only hold keys that exist in French (nl and en fall back to French)', () => {
    for (const language of ['nl', 'en'] as const) {
      for (const key of keys(resources[language].translation)) {
        expect(french).toContain(key);
      }
    }
  });
});

describe('Belgian formats', () => {
  const date = new Date('2026-11-19T13:05:00Z');

  it('formats dates in Brussels time', () => {
    expect(formatDate(date)).toBe('19/11/2026');
    expect(formatDateTime(date)).toMatch(/^19\/11\/2026.*14:05$/);
  });

  it('formats numbers and euros the Belgian way', () => {
    expect(formatNumber(1234.56).replace(/\s/g, ' ')).toBe('1 234,56');
    expect(formatEuros(9.99).replace(/\s/g, ' ')).toBe('9,99 €');
  });
});
