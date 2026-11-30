import type { KeywordRelevance as Figures } from '@job4me/contracts';
import { formatDate, localeFor } from '@job4me/i18n';
import { Alert, Badge } from '@job4me/ui';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { keywordsRelevanceQuery } from '../../api/collect';
import { errorMessage } from '../../components/errors';

function KeywordLine({ figures }: { figures: Figures }) {
  const { t, i18n } = useTranslation();
  const list = new Intl.ListFormat(localeFor(i18n.language), { type: 'conjunction' });
  const sources = figures.sources.map((name) => t(`sources.names.${name}`, { defaultValue: name }));
  return (
    <li className="flex flex-col gap-1 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium break-words">{figures.keyword}</span>
        {figures.priority ? <Badge>{t('profile.priority')}</Badge> : null}
      </div>
      <span className="text-sm text-muted">
        {[
          t('profile.keywordRelevance.brought', { count: figures.brought }),
          t('profile.keywordRelevance.top', { count: figures.top }),
          sources.length > 0
            ? t('profile.keywordRelevance.sources', { list: list.format(sources) })
            : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
      {figures.flag ? (
        <span className="text-sm font-semibold text-danger">
          {t('profile.keywordRelevance.flag', {
            count: figures.flag.minTop,
            days: figures.flag.days,
          })}
        </span>
      ) : null}
    </li>
  );
}

/** What each validated keyword brought over the last weeks (ADR 0028), to refine them. */
export function KeywordRelevance() {
  const { t } = useTranslation();
  const relevance = useQuery(keywordsRelevanceQuery);
  if (relevance.isError) return <Alert tone="error">{errorMessage(t, relevance.error)}</Alert>;
  const data = relevance.data;
  if (!data || data.keywords.length === 0) return null;
  return (
    <section aria-labelledby="keyword-relevance-title" className="flex flex-col gap-2">
      <h3 id="keyword-relevance-title" className="font-semibold">
        {t('profile.keywordRelevance.title')}
      </h3>
      <p className="text-sm text-muted">
        {data.measuredSince === null
          ? t('profile.keywordRelevance.notMeasured')
          : t('profile.keywordRelevance.intro', { date: formatDate(data.since) })}
      </p>
      {data.measuredSince === null ? null : (
        <ul className="flex flex-col divide-y divide-line">
          {data.keywords.map((figures) => (
            <KeywordLine key={figures.id} figures={figures} />
          ))}
        </ul>
      )}
    </section>
  );
}
