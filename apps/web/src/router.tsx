import { type MailLinkOutcome, mailLinkOutcomes } from '@job4me/contracts';
import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { sessionQuery } from './api/queries';
import { AppShell } from './components/AppShell';
import { AdminPage } from './routes/admin/AdminPage';
import { EnrollPage } from './routes/EnrollPage';
import { HomePage } from './routes/HomePage';
import { LoginPage } from './routes/LoginPage';
import { ApplicationPage } from './routes/applications/ApplicationPage';
import { ApplicationsPage } from './routes/applications/ApplicationsPage';
import { DocumentsPage } from './routes/documents/DocumentsPage';
import { DossierPage } from './routes/documents/DossierPage';
import { MasterCvPage } from './routes/documents/MasterCvPage';
import { ProfilePage } from './routes/profile/ProfilePage';
import { SecurityPage } from './routes/settings/SecurityPage';
import { AiPage } from './routes/settings/AiPage';
import { MailPage } from './routes/settings/MailPage';
import { SendingPage } from './routes/settings/SendingPage';
import { SubscriptionPage } from './routes/settings/SubscriptionPage';
import { CoachPage } from './routes/coach/CoachPage';
import { ImportReviewPage } from './routes/profile/ImportReviewPage';
import { OfferPage } from './routes/offers/OfferPage';
import { OffersPage } from './routes/offers/OffersPage';
import { SourcesPage } from './routes/sources/SourcesPage';

interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: Outlet });

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginPage,
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.fetchQuery(sessionQuery);
    if (session.authenticated) throw redirect({ to: '/' });
  },
});

const enrollRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/enroll',
  component: EnrollPage,
  beforeLoad: async ({ context }) => {
    // Loads the pre-login cookie and the CSRF token before the first request.
    await context.queryClient.fetchQuery(sessionQuery);
  },
});

/** Every signed-in screen goes through this layout, which sends strangers to /login. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  component: AppShell,
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.fetchQuery(sessionQuery);
    if (!session.authenticated) throw redirect({ to: '/login' });
  },
});

const homeRoute = createRoute({ getParentRoute: () => appRoute, path: '/', component: HomePage });
const offersRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/offers',
  component: OffersPage,
});
const offerRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/offers/$offerId',
  component: OfferPage,
});
const sourcesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/sources',
  component: SourcesPage,
});
const applicationsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/applications',
  component: ApplicationsPage,
});
const applicationRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/applications/$applicationId',
  component: ApplicationPage,
});
const documentsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/documents',
  component: DocumentsPage,
});
const masterCvRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/documents/cv/$masterCvId',
  component: MasterCvPage,
});
const dossierRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/documents/dossiers/$dossierId',
  component: DossierPage,
});
const profileRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/profile',
  component: ProfilePage,
});
const importReviewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/profile/imports/$importId',
  component: ImportReviewPage,
});
const securityRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings/security',
  component: SecurityPage,
});
const aiRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings/ai',
  component: AiPage,
});
const mailRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings/mail',
  // Google's return lands here with its outcome (ADR 0023): only a known one is kept.
  validateSearch: (search: Record<string, unknown>): { link?: MailLinkOutcome } => {
    const link = mailLinkOutcomes.find((value) => value === search.link);
    return link ? { link } : {};
  },
  component: MailPage,
});
const sendingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings/sending',
  component: SendingPage,
});
const subscriptionRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings/subscription',
  component: SubscriptionPage,
});
const coachRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/coach',
  component: CoachPage,
});

// The admin space (ADR 0031): the server refuses anyone else; the menu shows it to the owner only.
const adminRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/admin',
  component: AdminPage,
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.fetchQuery(sessionQuery);
    if (!session.user?.isAdmin) throw redirect({ to: '/' });
  },
});

const devRoutes = import.meta.env.DEV
  ? [
      createRoute({
        getParentRoute: () => rootRoute,
        path: '/dev/design',
        component: lazyRouteComponent(() => import('./dev/DesignPage'), 'DesignPage'),
      }),
    ]
  : [];

const routeTree = rootRoute.addChildren([
  loginRoute,
  enrollRoute,
  appRoute.addChildren([
    homeRoute,
    offersRoute,
    offerRoute,
    sourcesRoute,
    applicationsRoute,
    applicationRoute,
    documentsRoute,
    masterCvRoute,
    dossierRoute,
    profileRoute,
    importReviewRoute,
    securityRoute,
    aiRoute,
    mailRoute,
    sendingRoute,
    subscriptionRoute,
    coachRoute,
    adminRoute,
  ]),
  ...devRoutes,
]);

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
