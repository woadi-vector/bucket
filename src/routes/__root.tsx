import { MotionConfig } from "framer-motion";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";

import appCss from "../styles.css?url";
import { Toaster } from "@/components/ui/sonner";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

// Router hands the boundary an `unknown` error, not an Error — typing it as Error
// here is what made this file fail `tsc` in the export.
function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "theme-color", content: "#faf9f5" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "Bucket" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      // Inlined rather than pulled from module consts: the router plugin extracts `head`
      // into its own chunk, where module scope is not available (it throws
      // "BUCKET_TITLE is not defined" at runtime).
      { title: "Bucket — Decide before you spend" },
      {
        name: "description",
        content:
          "A calm budgeting app that pauses you before each purchase to decide want vs. need and pick a bucket.",
      },
      { name: "author", content: "Jason Wold" },
      { property: "og:title", content: "Bucket — Decide before you spend" },
      {
        property: "og:description",
        content:
          "A calm budgeting app that pauses you before each purchase to decide want vs. need and pick a bucket.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Bucket — Decide before you spend" },
      {
        name: "twitter:description",
        content:
          "A calm budgeting app that pauses you before each purchase to decide want vs. need and pick a bucket.",
      },
      // og:image / twitter:image intentionally absent: the export pointed them at a
      // Lovable preview on a third-party R2 bucket we do not control. Add a real card
      // image before submission rather than restoring that URL.
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      // Installable: Add to Home Screen opens Bucket full screen with its own icon.
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      {
        rel: "icon",
        type: "image/svg+xml",
        href: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23006b4f'/%3E%3Cpath d='M9 12h14l-2 11H11z' fill='white'/%3E%3C/svg%3E",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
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
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Honors the phone's reduce-motion setting for every framer-motion animation. */}
      <MotionConfig reducedMotion="user">
        <Outlet />
        <Toaster position="bottom-center" />
      </MotionConfig>
    </QueryClientProvider>
  );
}
