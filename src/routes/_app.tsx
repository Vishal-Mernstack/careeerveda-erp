import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/app/AppShell";
import { SessionProvider } from "@/lib/auth/session-context";
import { getSessionProfile } from "@/lib/backend/session";

export const Route = createFileRoute("/_app")({
  beforeLoad: async () => {
    try {
      const profile = await getSessionProfile();
      if (!profile?.active) throw redirect({ to: "/login" });
      return { profile };
    } catch {
      throw redirect({ to: "/login" });
    }
  },
  component: AppLayout,
});

function AppLayout() {
  const { profile } = Route.useRouteContext();
  return (
    <SessionProvider value={profile}>
      <AppShell />
    </SessionProvider>
  );
}
