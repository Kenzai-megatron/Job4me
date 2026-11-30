import { describe, expect, it } from 'vitest';
import { type AlertMessage, parseAlert, siteOfSender } from './email-alerts';

// Fictitious alerts shaped like the sites' mails: made-up jobs and ids, no real mail of anyone.

const date = new Date('2026-11-30T07:00:00Z');
const alert = (from: string, html: string): AlertMessage => ({
  from,
  subject: 'Nouvelles offres',
  date,
  html,
  text: null,
});

describe('the e-mail alerts', () => {
  it('knows the sites by their sender', () => {
    expect(siteOfSender('LinkedIn <jobalerts-noreply@linkedin.com>')?.name).toBe('linkedin');
    expect(siteOfSender('alert@be.indeed.com')?.name).toBe('indeed');
    expect(siteOfSender('Jobat <noreply@jobat.be>')?.name).toBe('jobat');
    expect(siteOfSender('promo@exemple.invalid')).toBeNull();
  });

  it("takes the links to the sender's offers, their text as the title, once each", () => {
    const { offers, links } = parseAlert(
      alert(
        'LinkedIn <jobalerts-noreply@linkedin.com>',
        `<table>
          <tr><td><a href="https://www.linkedin.com/comm/jobs/view/4000000001/?trackingId=abc&refId=x">
            Comptable (H/F/X)
          </a></td></tr>
          <tr><td><a href="https://www.linkedin.com/comm/jobs/view/4000000001/?trackingId=def">Comptable (H/F/X)</a></td></tr>
          <tr><td><a href="https://www.linkedin.com/comm/jobs/view/4000000002">Contrôleur de gestion junior</a></td></tr>
          <tr><td><a href="https://www.linkedin.com/comm/jobs/view/4000000003">Voir l’offre</a></td></tr>
          <tr><td><a href="https://www.linkedin.com/comm/jobs/search?keywords=comptable">Toutes les offres</a></td></tr>
          <tr><td><a href="https://www.linkedin.com/comm/psettings/email-unsubscribe?x=1">Se désinscrire</a></td></tr>
          <tr><td><a href="https://autre-site.example/jobs/view/1">Comptable chez un autre site</a></td></tr>
        </table>`,
      ),
      'Europe/Brussels',
    );
    expect(offers).toEqual([
      {
        externalId: 'linkedin-4000000001',
        title: 'Comptable (H/F/X)',
        company: null,
        location: null,
        postedAt: '2026-11-30',
        url: 'https://www.linkedin.com/jobs/view/4000000001',
        description: null,
        details: null,
      },
      expect.objectContaining({
        externalId: 'linkedin-4000000002',
        title: 'Contrôleur de gestion junior',
      }),
    ]);
    expect(links).toBe(3);
  });

  it('keeps the offer id of Indeed and drops the tracking of the others', () => {
    const indeed = parseAlert(
      alert(
        'Indeed <alert@indeed.com>',
        `<a href="https://be.indeed.com/rc/clk?jk=a1b2c3d4e5f60718&from=ja&utm_source=mail">Aide-comptable (H/F)</a>
         <a href="https://be.indeed.com/">Indeed</a>
         <a href="https://be.indeed.com/m/unsubscribe?id=1">Se désinscrire de cette alerte</a>`,
      ),
      'Europe/Brussels',
    );
    expect(indeed.offers).toMatchObject([
      {
        externalId: 'indeed-a1b2c3d4e5f60718',
        title: 'Aide-comptable (H/F)',
        url: 'https://be.indeed.com/rc/clk?jk=a1b2c3d4e5f60718',
      },
    ]);
    const jobat = parseAlert(
      alert(
        'Jobat <noreply@jobat.be>',
        `<a href="https://www.jobat.be/fr/emplois/comptable-bruxelles-12345?utm_campaign=alert">Comptable à Bruxelles</a>
         <a href="https://www.jobat.be/fr/compte/alertes">Gérer mes alertes</a>`,
      ),
      'Europe/Brussels',
    );
    expect(jobat.offers).toMatchObject([
      {
        title: 'Comptable à Bruxelles',
        url: 'https://www.jobat.be/fr/emplois/comptable-bruxelles-12345',
      },
    ]);
    expect(jobat.offers[0]?.externalId).toMatch(/^jobat-[0-9a-f]{24}$/);
  });

  it('reads nothing from an unknown sender or a mail without HTML', () => {
    expect(
      parseAlert(
        alert('promo@exemple.invalid', '<a href="https://exemple.invalid/x">Une offre</a>'),
        'Europe/Brussels',
      ),
    ).toEqual({ offers: [], links: 0 });
    expect(parseAlert({ ...alert('alert@indeed.com', ''), html: null }, 'Europe/Brussels')).toEqual(
      { offers: [], links: 0 },
    );
  });
});
