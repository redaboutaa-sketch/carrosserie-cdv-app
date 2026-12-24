import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  redirect,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { RegistryProvider } from "@/components/registry-provider";
import { QuotesProvider } from "@/components/quotes-provider";
import { WorkshopProvider } from "@/components/workshop-provider";
import { PartsProvider } from "@/components/parts-provider";
import { ProfitProvider } from "@/components/profit-provider";
import { getAccess } from "@/lib/auth/access.functions";
import { isPublicPath, reasonFor, safeNext, type Access } from "@/lib/auth/access";
import { DEMO_BUILD } from "@/lib/demo";
import type { Role } from "@/lib/workshop";
import { Toaster } from "@/components/ui/sonner";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page introuvable</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Cette page n’existe pas ou a été déplacée.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Revenir à l’atelier
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Cette page n’a pas pu être chargée
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Réessayez ou revenez au tableau de bord.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Réessayer
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Revenir à l’atelier
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  // Protection centralisée, refus par défaut : exécutée par le serveur avant le rendu, puis à chaque navigation.
  beforeLoad: async ({ location }): Promise<{ authorized: boolean; role?: Role }> => {
    if (DEMO_BUILD) return { authorized: true };
    if (isPublicPath(location.pathname)) return { authorized: false };
    const access: Access = await getAccess().catch(() => ({ status: "unavailable" as const }));
    if (access.status === "ok") return { authorized: true, role: access.role };
    const motif = reasonFor(access.status);
    const suite = safeNext(location.href);
    throw redirect({
      to: "/connexion",
      search: { ...(motif ? { motif } : {}), ...(suite !== "/" ? { suite } : {}) },
    });
  },
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Carrosserie de Vendeville" },
      {
        name: "description",
        content: "Suivi sécurisé des véhicules et des interventions de votre atelier.",
      },
      { name: "author", content: "Carrosserie de Vendeville" },
      { property: "og:title", content: "Carrosserie de Vendeville" },
      {
        property: "og:description",
        content: "Suivi sécurisé des véhicules et des interventions de votre atelier.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;450;500;550;600;650;700;750&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient, authorized } = Route.useRouteContext();

  // Pages publiques (ou accès non confirmé) : aucun fournisseur de données métier n'est monté.
  if (!authorized) {
    return (
      <QueryClientProvider client={queryClient}>
        <Outlet />
        <Toaster />
      </QueryClientProvider>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <WorkshopProvider><RegistryProvider><Outlet /><Toaster /></RegistryProvider></WorkshopProvider> breaks all child routes. */}
      <WorkshopProvider>
        <RegistryProvider>
          <QuotesProvider>
            <PartsProvider>
              <ProfitProvider>
                <Outlet />
                <Toaster />
              </ProfitProvider>
            </PartsProvider>
          </QuotesProvider>
        </RegistryProvider>
      </WorkshopProvider>
    </QueryClientProvider>
  );
}
