import { createContext, useContext } from "react";
import type { SessionProfile } from "@/lib/backend/session";

const SessionContext = createContext<SessionProfile | null>(null);

export function SessionProvider({
  value,
  children,
}: {
  value: SessionProfile;
  children: React.ReactNode;
}) {
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSessionProfile() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSessionProfile must be used within SessionProvider");
  return ctx;
}
