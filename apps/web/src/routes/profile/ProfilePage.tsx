import type { CompletenessRubric } from '@job4me/contracts';
import { Card } from '@job4me/ui';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { completenessQuery } from '../../api/profile';
import {
  IdentitySection,
  MotivationsSection,
  PracticalSection,
  ScoringSection,
} from './DocumentSections';
import { ImportsSection } from './ImportsSection';
import { KeywordProposer } from './KeywordProposer';
import { KeywordRelevance } from './KeywordRelevance';
import { type RubricSection, rubricSections } from './fields';
import { ListSection } from './ListSection';

/** Where each completeness rubric is filled in on the page. */
const anchors: Record<CompletenessRubric, string> = {
  identity: 'profile-identity',
  practical: 'profile-practical',
  motivations: 'profile-motivations',
  targetJobs: 'rubric-target-jobs',
  keywords: 'rubric-keywords',
  experiences: 'rubric-experiences',
  facts: 'rubric-facts',
  skills: 'rubric-skills',
  languages: 'rubric-languages',
  education: 'rubric-education',
};

function CompletenessCard() {
  const { t } = useTranslation();
  const completeness = useQuery(completenessQuery);
  if (!completeness.data) return null;
  const { percent, rubrics } = completeness.data;
  const missing = rubrics.filter((rubric) => !rubric.done);
  return (
    <Card aria-labelledby="completeness-title">
      <div className="flex flex-col gap-3">
        <h2 id="completeness-title" className="text-lg font-semibold">
          {t('profile.completeness.title')}
        </h2>
        <p className="text-2xl font-bold tabular-nums">
          {t('profile.completeness.percent', { percent })}
        </p>
        <div
          role="progressbar"
          aria-label={t('profile.completeness.title')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="h-2 overflow-hidden rounded-full bg-line"
        >
          <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
        </div>
        {missing.length === 0 ? (
          <p className="text-sm text-muted">{t('profile.completeness.complete')}</p>
        ) : (
          <div className="flex flex-col gap-1">
            <p className="text-sm font-semibold">{t('profile.completeness.missing')}</p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {missing.map((rubric) => (
                <li key={rubric.rubric}>
                  <a
                    href={`#${anchors[rubric.rubric]}`}
                    className="text-sm font-medium text-accent underline underline-offset-4"
                  >
                    {t('profile.completeness.item', {
                      rubric: t(`profile.rubrics.${rubric.rubric}`),
                      count: rubric.count,
                      min: rubric.min,
                    })}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}

/** The groups of the page, in order: what Job4me searches first, the rest after. */
const GROUPS = ['search', 'career', 'me', 'filters'] as const;
type Group = (typeof GROUPS)[number];

type Slug = RubricSection['slug'];

/** Where each list of the profile goes, in order; the type makes a new rubric need a place. */
const PLACES: Record<Slug, { group: Group; wide?: boolean }> = {
  'target-jobs': { group: 'search' },
  keywords: { group: 'search', wide: true },
  experiences: { group: 'career', wide: true },
  skills: { group: 'career' },
  languages: { group: 'career' },
  education: { group: 'career' },
  certifications: { group: 'career' },
  facts: { group: 'career', wide: true },
  sectors: { group: 'filters' },
  'excluded-companies': { group: 'filters' },
  eliminations: { group: 'filters' },
  'title-filters': { group: 'filters' },
};

function ProfileGroup({ group, children }: { group: Group; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div id={`profile-group-${group}`} className="flex scroll-mt-20 flex-col gap-4">
      <div className="flex flex-col gap-1 border-b border-line pb-3">
        <h2 className="text-xl font-bold tracking-tight">{t(`profile.groups.${group}.title`)}</h2>
        <p className="text-sm text-muted">{t(`profile.groups.${group}.intro`)}</p>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">{children}</div>
    </div>
  );
}

/** A card of a group: half the width on a computer, or all of it when `wide`. */
function Cell({ wide = false, children }: { wide?: boolean; children: ReactNode }) {
  return <div className={wide ? 'min-w-0 lg:col-span-2' : 'min-w-0'}>{children}</div>;
}

export function ProfilePage() {
  const { t } = useTranslation();
  const completeness = useQuery(completenessQuery);
  const keywords = completeness.data?.rubrics.find((rubric) => rubric.rubric === 'keywords');
  const sections = new Map(rubricSections.map((section) => [section.slug, section]));
  const lists = (group: Group) =>
    (Object.keys(PLACES) as Slug[])
      .filter((slug) => PLACES[slug].group === group)
      .map((slug) => list(slug, PLACES[slug].wide));
  const list = (slug: Slug, wide = false) => {
    const section = sections.get(slug);
    if (!section) return null;
    return (
      <Cell key={slug} wide={wide}>
        <ListSection
          section={section}
          advice={
            slug === 'keywords' && keywords
              ? t('profile.keywordsAdvice', { count: keywords.count, min: keywords.min })
              : undefined
          }
          extra={slug === 'keywords' ? <KeywordProposer /> : undefined}
          after={slug === 'keywords' ? <KeywordRelevance /> : undefined}
        />
      </Cell>
    );
  };
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{t('profile.title')}</h1>
        <p className="text-muted">{t('profile.intro')}</p>
      </div>
      <CompletenessCard />
      <nav aria-label={t('profile.groups.nav')} className="flex flex-wrap gap-2">
        {GROUPS.map((group) => (
          <a
            key={group}
            href={`#profile-group-${group}`}
            className="rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-medium shadow-sm transition-colors hover:border-line-strong hover:text-accent"
          >
            {t(`profile.groups.${group}.title`)}
          </a>
        ))}
      </nav>
      <ProfileGroup group="search">
        <Cell>
          <PracticalSection />
        </Cell>
        {lists('search')}
      </ProfileGroup>
      <ProfileGroup group="career">{lists('career')}</ProfileGroup>
      <ProfileGroup group="me">
        <Cell>
          <IdentitySection />
        </Cell>
        <Cell>
          <MotivationsSection />
        </Cell>
        <Cell wide>
          <ImportsSection />
        </Cell>
      </ProfileGroup>
      <ProfileGroup group="filters">
        <Cell wide>
          <ScoringSection />
        </Cell>
        {lists('filters')}
      </ProfileGroup>
    </div>
  );
}
