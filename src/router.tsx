import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import {createIsomorphicFn,getGlobalStartContext} from "@tanstack/react-start";
import { routeTree } from "./routeTree.gen";

const getNonce=createIsomorphicFn().server(()=>{
 try{return (getGlobalStartContext() as {cspNonce?:string|null}|undefined)?.cspNonce??undefined;}catch{return undefined;}
}).client(()=>document.querySelector<HTMLMetaElement>("meta[property='csp-nonce']")?.content||undefined);
export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  const queryClient = new QueryClient();

  const nonce=getNonce();
  const router = createRouter({
    ...(nonce?{ssr:{nonce}}:{}),
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Lets Query own freshness; set caching defaults on the QueryClient, not the router.
    defaultPreloadStaleTime: 0,
  });

  return router;
};
