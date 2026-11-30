import {
  type MailLinkStart,
  mailLinkOutcomes,
  type MailTestResult,
  type MailUnlinkResult,
} from '@job4me/contracts';
import { formatDateTime } from '@job4me/i18n';
import { Alert, Button, Card, Dialog } from '@job4me/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../api/client';
import { mailStatusQuery } from '../../api/mail';
import { errorMessage } from '../../components/errors';
import { useWithReauth } from '../../components/ReauthProvider';
import { SettingsTabs } from './SettingsTabs';

const SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const EMAIL_SCOPES = new Set(['openid', 'email', 'https://www.googleapis.com/auth/userinfo.email']);

/**
 * Settings > Mailbox (phase 5 plan, section 4; ADR 0023): the Gmail mailbox applications will
 * leave from, linked with Google, disconnected, and a test mail to Mehdi's own address.
 */
export function MailPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const withReauth = useWithReauth();
  const status = useQuery(mailStatusQuery);
  const search: { link?: unknown } = useSearch({ strict: false });
  const outcome = mailLinkOutcomes.find((value) => value === search.link);
  const [busy, setBusy] = useState<'link' | 'test' | 'unlink' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const data = status.data;

  const refresh = () => queryClient.invalidateQueries({ queryKey: mailStatusQuery.queryKey });

  const link = async (readAlerts = false) => {
    setBusy('link');
    setError(null);
    try {
      const { url } = await withReauth(() =>
        api.post<MailLinkStart>('/api/mail-account/link', { readAlerts }),
      );
      // Google's consent page, then back to this page with the outcome.
      window.location.assign(url);
    } catch (caught) {
      setError(errorMessage(t, caught));
      setBusy(null);
    }
  };

  const sendTest = async () => {
    setBusy('test');
    setError(null);
    setNotice(null);
    try {
      const result = await api.post<MailTestResult>('/api/mail-account/test', {});
      setNotice(t('mailbox.testSent', { address: result.to }));
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const unlink = async () => {
    setConfirming(false);
    setBusy('unlink');
    setError(null);
    setNotice(null);
    try {
      const result = await api.delete<MailUnlinkResult>('/api/mail-account');
      setNotice(result.revoked ? t('mailbox.unlinked') : t('mailbox.unlinkedNotRevoked'));
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const scopes = (granted: string[]) => [
    ...new Set(
      granted.map((scope) =>
        scope === SEND_SCOPE
          ? t('mailbox.scopes.send')
          : scope === READ_SCOPE
            ? t('mailbox.scopes.read')
            : EMAIL_SCOPES.has(scope)
              ? t('mailbox.scopes.email')
              : scope,
      ),
    ),
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{t('mailbox.title')}</h1>
        <p className="text-muted">{t('mailbox.intro')}</p>
      </div>
      <SettingsTabs />
      {outcome ? (
        <Alert tone={outcome === 'done' ? 'info' : 'error'}>
          {t(`mailbox.outcomes.${outcome}`)}
        </Alert>
      ) : null}
      {status.isError ? <Alert tone="error">{errorMessage(t, status.error)}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? (
        <p role="status" className="text-sm font-medium">
          {notice}
        </p>
      ) : null}
      {data ? (
        <>
          <Card aria-labelledby="mailbox-account-title">
            <div className="flex flex-col gap-3">
              <h2 id="mailbox-account-title" className="text-lg font-semibold">
                {t('mailbox.accountTitle')}
              </h2>
              <p className="text-sm text-muted">{t(`mailbox.transports.${data.transport}`)}</p>
              {data.account ? (
                <>
                  <p className="font-semibold">{data.account.address}</p>
                  <ul className="list-disc pl-5 text-sm">
                    {scopes(data.account.scopes).map((scope) => (
                      <li key={scope}>{scope}</li>
                    ))}
                  </ul>
                  <p className="text-sm text-muted">
                    {[
                      t('mailbox.linkedAt', { date: formatDateTime(data.account.linkedAt) }),
                      data.account.lastUsedAt
                        ? t('mailbox.lastUsedAt', {
                            date: formatDateTime(data.account.lastUsedAt),
                          })
                        : t('mailbox.neverUsed'),
                    ].join(' · ')}
                  </p>
                  {data.account.valid ? null : <Alert tone="error">{t('mailbox.invalid')}</Alert>}
                  <div className="flex flex-wrap gap-3">
                    {data.linking === 'web' ? (
                      <Button
                        variant="secondary"
                        loading={busy === 'link'}
                        disabled={busy !== null}
                        onClick={() => void link()}
                      >
                        {t('mailbox.relink')}
                      </Button>
                    ) : null}
                    <Button
                      variant="danger"
                      loading={busy === 'unlink'}
                      disabled={busy !== null}
                      onClick={() => setConfirming(true)}
                    >
                      {t('mailbox.unlink')}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm">{t('mailbox.none')}</p>
                  {data.linking === 'web' ? (
                    <>
                      <p className="text-sm">{t('mailbox.linkHint')}</p>
                      <Button
                        className="self-start"
                        loading={busy === 'link'}
                        disabled={busy !== null}
                        onClick={() => void link()}
                      >
                        {t('mailbox.link')}
                      </Button>
                    </>
                  ) : data.linking === 'command' ? (
                    <>
                      <p className="text-sm">{t('mailbox.commandHint')}</p>
                      <code className="self-start rounded-md bg-surface-muted px-3 py-2 text-sm break-all">
                        {t('mailbox.commandLine')}
                      </code>
                    </>
                  ) : (
                    <p className="text-sm text-muted">{t(`mailbox.linkings.${data.linking}`)}</p>
                  )}
                </>
              )}
            </div>
          </Card>

          {data.account && data.account.valid ? (
            <Card aria-labelledby="mailbox-alerts-title">
              <div className="flex flex-col gap-3">
                <h2 id="mailbox-alerts-title" className="text-lg font-semibold">
                  {t('mailbox.alertsTitle')}
                </h2>
                <p className="text-sm">{t('mailbox.alertsIntro')}</p>
                {data.alerts.granted && data.alerts.alias ? (
                  <p className="text-sm font-medium break-all">
                    {t('mailbox.alertsGranted', { alias: data.alerts.alias })}
                  </p>
                ) : data.linking === 'web' ? (
                  <>
                    <p className="text-sm text-muted">{t('mailbox.alertsAsk')}</p>
                    <Button
                      className="self-start"
                      variant="secondary"
                      loading={busy === 'link'}
                      disabled={busy !== null}
                      onClick={() => void link(true)}
                    >
                      {t('mailbox.alertsGrant')}
                    </Button>
                  </>
                ) : data.linking === 'command' ? (
                  <>
                    <p className="text-sm">{t('mailbox.alertsCommand')}</p>
                    <code className="self-start rounded-md bg-surface-muted px-3 py-2 text-sm break-all">
                      {t('mailbox.alertsCommandLine')}
                    </code>
                  </>
                ) : null}
              </div>
            </Card>
          ) : null}

          <Card aria-labelledby="mailbox-test-title">
            <div className="flex flex-col gap-3">
              <h2 id="mailbox-test-title" className="text-lg font-semibold">
                {t('mailbox.testTitle')}
              </h2>
              <p className="text-sm">
                {data.testAddress
                  ? t('mailbox.testHint', { address: data.testAddress })
                  : t('mailbox.testUnavailable')}
              </p>
              <Button
                className="self-start"
                variant="secondary"
                loading={busy === 'test'}
                disabled={!data.testAddress || busy !== null}
                onClick={() => void sendTest()}
              >
                {t('mailbox.test')}
              </Button>
            </div>
          </Card>
        </>
      ) : null}
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t('mailbox.unlinkTitle')}
      >
        <p className="text-sm">{t('mailbox.unlinkBody')}</p>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setConfirming(false)}>
            {t('mailbox.cancel')}
          </Button>
          <Button variant="danger" onClick={() => void unlink()}>
            {t('mailbox.unlinkConfirm')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
