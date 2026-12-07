"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useNavigationLoading } from "@/components/NavigationLoadingProvider";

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
 * Branded loading screen featuring the Teens Software Solutions logo from /public/logo.png.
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
    ? "h-screen w-full overflow-y-auto bg-gradient-to-br from-slate-50 via-indigo-50/30 to-slate-100/70"
    : "h-full min-h-[60vh] w-full";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`${containerClass} flex items-center justify-center p-4 sm:p-6`}
    >
      <div className="animate-fade-in flex w-full max-w-sm flex-col items-center rounded-2xl border border-slate-200/80 bg-white/95 px-8 py-10 text-center shadow-lg shadow-slate-200/50 backdrop-blur-sm">
        {/* Animated Logo Container */}
        <div className="relative mb-6 flex items-center justify-center">
          <div
            aria-hidden="true"
            className="absolute -inset-3 rounded-2xl bg-indigo-500/10 animate-pulse"
          />
          <div className="relative flex items-center justify-center rounded-2xl border border-slate-200/90 bg-white px-5 py-3.5 shadow-sm">
            <Image
              src="/logo.png"
              alt="Teens Software Solutions Logo"
              width={180}
              height={52}
              priority
              className="h-auto w-36 sm:w-44 object-contain"
            />
          </div>
        </div>

        {/* Indeterminate Progress Bar */}
        <div
          aria-hidden="true"
          className="mb-5 h-1.5 w-48 overflow-hidden rounded-full bg-slate-100"
        >
          <div className="animate-loading-progress h-full w-2/5 rounded-full bg-gradient-to-r from-indigo-500 via-indigo-600 to-indigo-500" />
        </div>

        {/* Status Text */}
        <div className="space-y-1.5">
          <p className="text-sm font-semibold tracking-tight text-slate-800 sm:text-base">
            {label}
          </p>
          <p className="text-xs font-medium text-slate-500">{sublabel}</p>
        </div>

        <span className="sr-only">{label}</span>
      </div>
    </div>
  );
}
