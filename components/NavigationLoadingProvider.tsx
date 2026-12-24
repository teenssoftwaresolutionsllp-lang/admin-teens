"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useRouter } from "next/navigation";

type NavigationLoadingContextValue = {
  startNavigation: (targetHref?: string) => void;
  stopNavigation: () => void;
  registerRouteLoader: () => () => void;
};

const NavigationLoadingContext = createContext<NavigationLoadingContextValue>({
  startNavigation: () => {},
  stopNavigation: () => {},
  registerRouteLoader: () => () => {},
});

export function useNavigationLoading() {
  return useContext(NavigationLoadingContext);
}

export function useAppRouter() {
  const router = useRouter();
  const { startNavigation } = useNavigationLoading();

  return useMemo(
    () => ({
      ...router,
      push: (href: string, options?: Parameters<typeof router.push>[1]) => {
        startNavigation(href);
        router.push(href, options);
      },
      replace: (href: string, options?: Parameters<typeof router.replace>[1]) => {
        startNavigation(href);
        router.replace(href, options);
      },
    }),
    [router, startNavigation]
  );
}

export function NavigationLoadingProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
