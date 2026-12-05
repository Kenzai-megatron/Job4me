import type { Settings, SourceSettings } from '@job4me/config';
import type { Connector } from './connector';
import { actirisConnector } from './sources/actiris';
import { adzunaConnector } from './sources/adzuna';
import { demoConnector } from './sources/demo';
import { efinancialcareersConnector } from './sources/efinancialcareers';
import { emailAlertsConnector } from './sources/email-alerts';
import { euCareersConnector } from './sources/eu-careers';
import {
  financeJobsBelgiumConnector,
  financeVacaturesConnector,
} from './sources/finance-wordpress';
import { foremConnector } from './sources/forem';
import { googleJobsConnector } from './sources/google-jobs';
import { greenhouseConnector } from './sources/greenhouse';
import { jobijobaConnector } from './sources/jobijoba';
import { linkedinConnector } from './sources/linkedin';
import { jobrapidoConnector } from './sources/jobrapido';
import { leverConnector } from './sources/lever';
import { michaelPageConnector } from './sources/michael-page';
import { morganPhilipsConnector } from './sources/morgan-philips';
import { profileGroupConnector } from './sources/profile-group';
import { robertHalfConnector } from './sources/robert-half';
import { stepstoneConnector } from './sources/stepstone';
import { talentConnector } from './sources/talent';
import { talentBrusselsConnector } from './sources/talent-brussels';
import { vdabConnector } from './sources/vdab';
import { vvbadConnector } from './sources/vvbad';
import { workdayConnector } from './sources/workday';

// Every connector, in calling order: the best informed sources first (Actiris gives the commune
// and the postal code, the Forem the languages, StepStone the employer and a teaser), so that
// phase 3 keeps the richer version of an offer seen twice (phase 2 plan, section 5); the
// aggregators last. LinkedIn arrives in lot 4. The career pages of chosen employers (ADR 0028)
// name the employer and often describe the offer in full: right after the public services.
const CONNECTORS: readonly Connector[] = [
  actirisConnector,
  foremConnector,
  // The VDAB's job pages name the employer and the commune (ADR 0028).
  vdabConnector,
  workdayConnector,
  greenhouseConnector,
  leverConnector,
  // Public employment: the EU institutions and the Brussels regional bodies (ADR 0028).
  euCareersConnector,
  talentBrusselsConnector,
  stepstoneConnector,
  googleJobsConnector,
  adzunaConnector,
  // Recruitment agencies (ADR 0028): their client is not named, after the sources that name it.
  robertHalfConnector,
  michaelPageConnector,
  morganPhilipsConnector,
  profileGroupConnector,
  // Niche sites of a trade (decision D2): off by default, switched on for the profile tested.
  efinancialcareersConnector,
  financeVacaturesConnector,
  financeJobsBelgiumConnector,
  vvbadConnector,
  jobijobaConnector,
  linkedinConnector,
  jobrapidoConnector,
  talentConnector,
  emailAlertsConnector,
  demoConnector,
];

/**
 * The connectors this machine offers. In development and tests (collect.demoSource) the demo
 * source replaces every real one: no real site is ever called from a development machine or
 * the CI, and no real third-party data lands there (CLAUDE.md).
 */
export function availableConnectors(settings: Settings): Connector[] {
  return settings.collect.demoSource
    ? [demoConnector]
    : CONNECTORS.filter((connector) => connector !== demoConnector);
}

export function findConnector(settings: Settings, name: string): Connector | undefined {
  return availableConnectors(settings).find((connector) => connector.name === name);
}

/** The settings of a source; every connector must have its entry in collect.sources. */
export function sourceSettings(settings: Settings, name: string): SourceSettings {
  const entry = settings.collect.sources[name];
  if (!entry) throw new Error(`collect.sources.${name} is missing from the configuration`);
  return entry;
}

/**
 * Checked at start-up by the API and the worker: a connector without settings, or with
 * parameters of the wrong shape, stops the start instead of failing at 7:10.
 */
export function assertSourceSettings(settings: Settings): void {
  // Every connector, available here or not: the same files serve the home machine.
  for (const connector of CONNECTORS) {
    const entry = sourceSettings(settings, connector.name);
    if (connector.params && !connector.params.safeParse(entry.params ?? {}).success) {
      throw new Error(`collect.sources.${connector.name}.params does not fit the connector`);
    }
  }
}

/** In commercial mode, a source reserved for personal use can neither be switched on nor run. */
export function lockedByUsageMode(connector: Connector, settings: Settings): boolean {
  return settings.collect.usageMode === 'commercial' && connector.personalUseOnly;
}
