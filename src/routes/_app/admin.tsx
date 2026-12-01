import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/admin")({
  beforeLoad: ({ context }) => {
    if (!context.profile) throw redirect({ to: "/login" });
    if (context.profile.role !== "admin") throw redirect({ to: "/app" });
  },
  component: () => <Outlet />,
});
