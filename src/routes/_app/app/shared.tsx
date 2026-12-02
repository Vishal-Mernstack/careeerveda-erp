import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { SharedWithMe } from "@/components/app/SharedWithMe";
import { AdminMockInterviews } from "@/components/app/AdminMockInterviews";
import { useSessionProfile } from "@/lib/auth/session-context";
import { Button } from "@/components/ui/button";

// Individual candidate grants are independent of legacy shared resources.
export const Route = createFileRoute("/_app/app/shared")({
  component: SharedWorkspace,
});
function SharedWorkspace(){
  const profile=useSessionProfile();
  const [legacy,setLegacy]=useState(false);
  const legacyAllowed=profile.role==="admin"||profile.navPermissions.shared;
  return <div className="min-w-0 space-y-4">
    <div><h1 className="text-2xl font-semibold">Shared With Me</h1><p className="text-sm text-muted-foreground">Access candidates and instructions shared with your account.</p></div>
    {legacyAllowed&&<div className="flex flex-wrap gap-2"><Button variant={legacy?"outline":"default"} onClick={()=>setLegacy(false)}>Shared candidates</Button><Button variant={legacy?"default":"outline"} onClick={()=>setLegacy(true)}>Other shared resources</Button></div>}
    {legacy&&legacyAllowed?<SharedWithMe/>:<AdminMockInterviews mode="shared"/>}
  </div>;
}
