import type { Config } from '@job4me/config';
import { type Database, eq, schema, withUser } from '@job4me/db';
import { weeklyCosts } from '@job4me/plans';
import { CliError } from './commands';

// `pnpm job4me plans:cost`: the real cost of each week by usage, and Basic on the same week from
// its real unit costs (criterion 3 of phase 6, decision D3). Amounts only, never a content.

const euros = (value: number) =>
  `${new Intl.NumberFormat('fr-BE', { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value)} €`;

export async function plansCost(
  db: Database,
  config: Config,
  options: { email: string; weeks?: number; print: (line: string) => void },
) {
  const [user] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, options.email.trim().toLowerCase()));
  if (!user) throw new CliError('Aucun compte avec cette adresse.');
  const settings = config.settings;
  const weeks = await withUser(db, user.id, (tx) =>
    weeklyCosts(tx, settings, user.id, options.weeks ?? settings.plans.costWeeks, new Date()),
  );
  for (const week of weeks) {
    const day = new Intl.DateTimeFormat('fr-BE', { timeZone: settings.plans.timeZone }).format(
      week.weekStart,
    );
    options.print(
      `Semaine du ${day} (${week.plans.join(', ') || 'aucun appel'}) : ${euros(week.totalEur)} ; Basic sur cette semaine : ${euros(week.basicEstimateEur)}`,
    );
    options.print(
      `  offres notées par l'IA ${week.units.aiScoredOffers}, dossiers ${week.units.dossiers}, offres proposées ${week.units.proposedOffers}, envois ${week.units.mails}`,
    );
    for (const usage of week.byUsage) {
      options.print(`  ${usage.usage} : ${euros(usage.eur)} (${usage.calls} appels)`);
    }
  }
}
