"use client";

import { useEffect, useState } from "react";
import { useNavigationLoading } from "@/components/NavigationLoadingProvider";
import HRMLoader from "@/components/HRMLoader";

interface LoadingScreenProps {
  fullScreen?: boolean;
  label?: string;
  sublabel?: string;
  /** Minimum wait in ms before showing the loading UI so fast transitions don't flash. */
  delayMs?: number;
  /** True when rendered as the global navigation overlay itself. */
  isOverlay?: boolean;
}

/**
 * Waits `delayMs` before appearing so quick navigations stay seamless.
 */
export default function LoadingScreen({
  fullScreen = false,
  label = "Loading workspace...",
  sublabel = "Please wait while we prepare your data",
  delayMs = 350,
  isOverlay = false,
}: LoadingScreenProps) {
  const [visible, setVisible] = useState(delayMs <= 0);
  const { registerRouteLoader, stopNavigation } = useNavigationLoading();

  useEffect(() => {
    if (isOverlay) return;
    const unregister = registerRouteLoader();
    return () => {
      unregister();
      stopNavigation();
    };
  }, [isOverlay, registerRouteLoader, stopNavigation]);

  useEffect(() => {
    if (delayMs <= 0) return;

    const timer = window.setTimeout(() => {
      setVisible(true);
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [delayMs]);

  if (!visible) {
    return null;
  }

  const containerClass = fullScreen
    ? "h-screen w-full overflow-y-auto"
    : "h-full min-h-[60vh] w-full";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`${containerClass} flex items-center justify-center p-4 sm:p-6`}
    >
      <div className="animate-fade-in flex w-full flex-col items-center gap-5 text-center">
        <HRMLoader text={label} />
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-slate-600">{sublabel}</p>
        </div>

        <span className="sr-only">{label}</span>
      </div>
    </div>
  );
}
