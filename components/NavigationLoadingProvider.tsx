"use client";

import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import LoadingScreen from "@/components/LoadingScreen";

interface NavigationLoadingContextValue {
  startNavigation: (targetHref?: string) => void;
  stopNavigation: () => void;
  registerRouteLoader: () => () => void;
}

const NavigationLoadingContext = createContext<NavigationLoadingContextValue>({
  startNavigation: () => {},
  stopNavigation: () => {},
  registerRouteLoader: () => () => {},
});

export function useNavigationLoading() {
  return useContext(NavigationLoadingContext);
}

/**
 * Drop-in replacement for Next's `useRouter()` that notifies NavigationLoadingProvider
 * when `push` or `replace` starts a slow navigation.
 */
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
      replace: (
        href: string,
        options?: Parameters<typeof router.replace>[1]
      ) => {
        startNavigation(href);
        router.replace(href, options);
      },
    }),
    [router, startNavigation]
  );
}

function getNormalizedRouteKey(href: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    const url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin) return null;
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

function NavigationRouteWatcher({ onRouteChange }: { onRouteChange: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();
  const initialRenderRef = useRef(true);

  useEffect(() => {
    if (initialRenderRef.current) {
      initialRenderRef.current = false;
      return;
    }
    onRouteChange();
  }, [pathname, searchKey, onRouteChange]);

  return null;
}

interface NavigationLoadingProviderProps {
  children: ReactNode;
  /** Minimum wait in ms before displaying the overlay for slow transitions. */
  delayMs?: number;
}

/**
 * Tracks Next.js route navigations (Links, query-param changes, layout-blocked transitions,
 * and programmatic router.push calls) and shows LoadingScreen only when navigation takes
 * longer than `delayMs` and no segment `loading.tsx` is already visible.
 */
export function NavigationLoadingProvider({
  children,
  delayMs = 350,
}: NavigationLoadingProviderProps) {
  const [overlayVisible, setOverlayVisible] = useState(false);
  const [routeLoaderCount, setRouteLoaderCount] = useState(0);

  const delayTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (delayTimerRef.current !== null) {
      window.clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const stopNavigation = useCallback(() => {
    clearTimers();
    setOverlayVisible(false);
  }, [clearTimers]);

  const startNavigation = useCallback(
    (targetHref?: string) => {
      if (typeof window === "undefined") return;

      if (targetHref) {
        const targetKey = getNormalizedRouteKey(targetHref);
        const currentKey = `${window.location.pathname}${window.location.search}`;
        if (!targetKey || targetKey === currentKey) {
          return;
        }
        if (targetKey.startsWith("/api/")) {
          return;
        }
      }

      clearTimers();

      delayTimerRef.current = window.setTimeout(() => {
        setOverlayVisible(true);
      }, delayMs);

      // Failsafe so an aborted or no-op navigation never leaves the overlay stuck
      safetyTimerRef.current = window.setTimeout(() => {
        clearTimers();
        setOverlayVisible(false);
      }, 12000);
    },
    [clearTimers, delayMs]
  );

  const registerRouteLoader = useCallback(() => {
    setRouteLoaderCount((count) => count + 1);
    return () => {
      setRouteLoaderCount((count) => Math.max(0, count - 1));
    };
  }, []);

  // Intercept internal link clicks across the entire app
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) return;

      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;

      if (
        anchor.hasAttribute("download") ||
        (anchor.target && anchor.target !== "_self")
      ) {
        return;
      }

      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#")) return;

      startNavigation(anchor.href);
    };

    const handlePopState = () => {
      startNavigation();
    };

    document.addEventListener("click", handleClick, true);
    window.addEventListener("popstate", handlePopState);

    return () => {
      document.removeEventListener("click", handleClick, true);
      window.removeEventListener("popstate", handlePopState);
      clearTimers();
    };
  }, [clearTimers, startNavigation]);

  const showOverlay = overlayVisible && routeLoaderCount === 0;

  return (
    <NavigationLoadingContext.Provider
      value={{ startNavigation, stopNavigation, registerRouteLoader }}
    >
      <Suspense fallback={null}>
        <NavigationRouteWatcher onRouteChange={stopNavigation} />
      </Suspense>

      {children}

      {showOverlay && (
        <div className="fixed inset-0 z-50">
          <LoadingScreen
            fullScreen
            delayMs={0}
            isOverlay
            label="Loading page..."
            sublabel="Please wait while we load your workspace"
          />
        </div>
      )}
    </NavigationLoadingContext.Provider>
  );
}
