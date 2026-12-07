"use client";

import Image from "next/image";
import Link from "next/link";
import { useAppRouter } from "@/components/NavigationLoadingProvider";
import { useEffect, useState, type ElementType } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  FileQuestion,
  Home,
  Lock,
  LogIn,
  RefreshCw,
  ServerCrash,
  ShieldAlert,
  WifiOff,
} from "lucide-react";

export type ErrorCode = 400 | 401 | 403 | 404 | 408 | 500 | 502 | 503 | "network";

interface ErrorMeta {
  codeLabel: string;
  title: string;
  description: string;
  icon: ElementType;
  badgeClass: string;
  iconBgClass: string;
  iconColorClass: string;
}

const ERROR_META_MAP: Record<ErrorCode, ErrorMeta> = {
  400: {
    codeLabel: "Error 400",
    title: "Invalid Request",
    description:
      "The request could not be processed. Please check the URL or your input and try again.",
    icon: AlertTriangle,
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
    iconBgClass: "bg-amber-50 border-amber-200/80",
    iconColorClass: "text-amber-600",
  },
  401: {
    codeLabel: "Error 401",
    title: "Authentication Required",
    description:
      "Your session may have expired or you are not signed in. Please sign in to access this page.",
    icon: Lock,
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    iconBgClass: "bg-indigo-50 border-indigo-200/80",
    iconColorClass: "text-indigo-600",
  },
  403: {
    codeLabel: "Error 403",
    title: "Access Denied",
    description:
      "You do not have permission to access this resource. Contact your HR administrator if you believe this is a mistake.",
    icon: ShieldAlert,
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    iconBgClass: "bg-rose-50 border-rose-200/80",
    iconColorClass: "text-rose-600",
  },
  404: {
    codeLabel: "Error 404",
    title: "Page Not Found",
    description:
      "The page you are looking for does not exist, was removed, or has been moved to another location.",
    icon: FileQuestion,
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    iconBgClass: "bg-slate-100 border-slate-200/80",
    iconColorClass: "text-slate-600",
  },
  408: {
    codeLabel: "Error 408",
    title: "Request Timed Out",
    description:
      "The server took too long to respond. Please check your internet connection and try again.",
    icon: Clock,
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
    iconBgClass: "bg-amber-50 border-amber-200/80",
    iconColorClass: "text-amber-600",
  },
  502: {
    codeLabel: "Error 502",
    title: "Bad Gateway",
    description:
      "An upstream service returned an invalid response. Please try again in a few moments.",
    icon: ServerCrash,
    badgeClass: "bg-red-50 text-red-700 border-red-200",
    iconBgClass: "bg-red-50 border-red-200/80",
    iconColorClass: "text-red-600",
  },
  503: {
    codeLabel: "Error 503",
    title: "Service Temporarily Unavailable",
    description:
      "The system or authentication service is temporarily unavailable. Please wait a moment and try again.",
    icon: ServerCrash,
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
    iconBgClass: "bg-amber-50 border-amber-200/80",
    iconColorClass: "text-amber-600",
  },
  network: {
    codeLabel: "Connection Error",
    title: "Unable to Connect",
    description:
      "We could not reach the server. Please verify your internet connection and try again.",
    icon: WifiOff,
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
    iconBgClass: "bg-amber-50 border-amber-200/80",
    iconColorClass: "text-amber-600",
  },
  500: {
    codeLabel: "Error 500",
    title: "Something Went Wrong",
    description:
      "An unexpected error occurred while loading this page. Try again or return to your workspace.",
    icon: AlertTriangle,
    badgeClass: "bg-red-50 text-red-700 border-red-200",
    iconBgClass: "bg-red-50 border-red-200/80",
    iconColorClass: "text-red-600",
  },
};

function extractErrorDetails(error: unknown): {
  message: string | null;
  name: string | null;
  digest: string | null;
  status: number | null;
} {
  if (!error) {
    return { message: null, name: null, digest: null, status: null };
  }

  if (error instanceof Error) {
    const record = error as Error & {
      digest?: unknown;
      status?: unknown;
      statusCode?: unknown;
    };
    const rawStatus =
      typeof record.status === "number"
        ? record.status
        : typeof record.statusCode === "number"
          ? record.statusCode
          : null;

    return {
      message: error.message || null,
      name: error.name || null,
      digest: typeof record.digest === "string" ? record.digest : null,
      status: rawStatus,
    };
  }

  if (typeof error === "object") {
    const record = error as Record<string, unknown>;
    const rawStatus =
      typeof record.status === "number"
        ? record.status
        : typeof record.statusCode === "number"
          ? record.statusCode
          : null;

    return {
      message: typeof record.message === "string" ? record.message : null,
      name: typeof record.name === "string" ? record.name : null,
      digest: typeof record.digest === "string" ? record.digest : null,
      status: rawStatus,
    };
  }

  return {
    message: typeof error === "string" ? error : String(error),
    name: null,
    digest: null,
    status: null,
  };
}

function resolveErrorCode(
  explicitCode: ErrorCode | undefined,
  details: ReturnType<typeof extractErrorDetails>,
  isOffline: boolean
): ErrorCode {
  if (explicitCode !== undefined) {
    return explicitCode;
  }

  if (isOffline) {
    return "network";
  }

  if (details.status && details.status in ERROR_META_MAP) {
    return details.status as ErrorCode;
  }

  const haystack = `${details.name ?? ""} ${details.message ?? ""}`.toLowerCase();

  if (
    haystack.includes("failed to fetch") ||
    haystack.includes("fetch failed") ||
    haystack.includes("networkerror") ||
    haystack.includes("load failed") ||
    haystack.includes("econnrefused") ||
    haystack.includes("enotfound")
  ) {
    return "network";
  }

  if (
    haystack.includes("aborterror") ||
    haystack.includes("timed out") ||
    haystack.includes("timeout") ||
    haystack.includes("408")
  ) {
    return 408;
  }

  if (
    haystack.includes("unauthorized") ||
    haystack.includes("not authenticated") ||
    haystack.includes("invalid jwt") ||
    haystack.includes("401")
  ) {
    return 401;
  }

  if (
    haystack.includes("forbidden") ||
    haystack.includes("permission denied") ||
    haystack.includes("access denied") ||
    haystack.includes("403")
  ) {
    return 403;
  }

  if (haystack.includes("not found") || haystack.includes("404")) {
    return 404;
  }

  if (
    haystack.includes("temporarily unavailable") ||
    haystack.includes("service unavailable") ||
    haystack.includes("authretryablefetcherror") ||
    haystack.includes("503")
  ) {
    return 503;
  }

  if (haystack.includes("bad gateway") || haystack.includes("502")) {
    return 502;
  }

  if (haystack.includes("bad request") || haystack.includes("400")) {
    return 400;
  }

  return 500;
}

export interface ErrorScreenProps {
  error?: unknown;
  onRetry?: () => void;
  statusCode?: ErrorCode;
  title?: string;
  description?: string;
  fullScreen?: boolean;
  homeHref?: string;
  homeLabel?: string;
}

/**
 * Unified branded error UI covering runtime, HTTP, network, auth, and not-found errors.
 */
export default function ErrorScreen({
  error,
  onRetry,
  statusCode,
  title,
  description,
  fullScreen = true,
  homeHref = "/",
  homeLabel = "Return Home",
}: ErrorScreenProps) {
  const router = useAppRouter();
  const [showDetails, setShowDetails] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    if (error) {
      console.error("[Application Error]", error);
    }
  }, [error]);

  useEffect(() => {
    const syncNetworkStatus = () => {
      setIsOffline(typeof navigator !== "undefined" && !navigator.onLine);
    };

    syncNetworkStatus();
    window.addEventListener("online", syncNetworkStatus);
    window.addEventListener("offline", syncNetworkStatus);
    return () => {
      window.removeEventListener("online", syncNetworkStatus);
      window.removeEventListener("offline", syncNetworkStatus);
    };
  }, []);

  const details = extractErrorDetails(error);
  const resolvedCode = resolveErrorCode(statusCode, details, isOffline);
  const meta = ERROR_META_MAP[resolvedCode];
  const Icon = meta.icon;

  const displayTitle = title ?? meta.title;
  const displayDescription = description ?? meta.description;
  const hasTechnicalDetails = Boolean(details.message || details.digest);

  const handlePrimaryAction = () => {
    if (onRetry) {
      onRetry();
      return;
    }
    router.refresh();
    window.location.reload();
  };

  const handleGoBack = () => {
    if (window.history.length > 1) {
      router.back();
    } else {
      router.push(homeHref);
    }
  };

  const wrapperClass = fullScreen
    ? "h-screen w-full overflow-y-auto bg-gradient-to-br from-slate-50 via-indigo-50/20 to-slate-100/70"
    : "h-full min-h-[60vh] w-full";

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`${wrapperClass} flex items-center justify-center p-4 sm:p-6`}
    >
      <div className="animate-slide-in w-full max-w-lg rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-xl shadow-slate-200/50">
        {/* Brand Header */}
        <div className="mb-6 flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-slate-200/80 bg-white px-2.5 py-1.5 shadow-xs">
              <Image
                src="/logo.png"
                alt="Teens Software Solutions Logo"
                width={120}
                height={34}
                priority
                className="h-auto w-24 sm:w-28 object-contain"
              />
            </div>
          </div>

          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${meta.badgeClass}`}
          >
            {meta.codeLabel}
          </span>
        </div>

        {/* Main Error Content */}
        <div className="flex flex-col items-center text-center">
          <div
            className={`mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border ${meta.iconBgClass}`}
          >
            <Icon className={`h-7 w-7 ${meta.iconColorClass}`} />
          </div>

          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            {displayTitle}
          </h1>

          <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-600">
            {displayDescription}
          </p>

          {/* Action Buttons */}
          <div className="mt-6 flex w-full flex-col gap-2.5 sm:flex-row sm:justify-center">
            {resolvedCode === 401 ? (
              <Link
                href="/login"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              >
                <LogIn className="h-4 w-4" />
                Sign In
              </Link>
            ) : resolvedCode === 403 || resolvedCode === 404 ? (
              <Link
                href={homeHref}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              >
                <Home className="h-4 w-4" />
                {homeLabel}
              </Link>
            ) : (
              <button
                type="button"
                onClick={handlePrimaryAction}
                className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              >
                <RefreshCw className="h-4 w-4" />
                {onRetry ? "Try Again" : "Reload Page"}
              </button>
            )}

            <button
              type="button"
              onClick={handleGoBack}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <ArrowLeft className="h-4 w-4" />
              Go Back
            </button>

            {resolvedCode !== 403 && resolvedCode !== 404 ? (
              <Link
                href={homeHref}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                <Home className="h-4 w-4" />
                {homeLabel}
              </Link>
            ) : (
              onRetry && (
                <button
                  type="button"
                  onClick={handlePrimaryAction}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
                >
                  <RefreshCw className="h-4 w-4" />
                  Try Again
                </button>
              )
            )}
          </div>
        </div>

        {/* Technical Details Accordion */}
        {hasTechnicalDetails && (
          <div className="mt-6 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setShowDetails((prev) => !prev)}
              className="flex w-full cursor-pointer items-center justify-between text-xs font-medium text-slate-500 transition-colors hover:text-slate-700"
            >
              <span>Technical details</span>
              {showDetails ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>

            {showDetails && (
              <div className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left font-mono text-xs text-slate-700">
                {details.digest && (
                  <p className="break-all">
                    <span className="font-semibold text-slate-500">
                      Reference ID:{" "}
                    </span>
                    {details.digest}
                  </p>
                )}
                {details.message && (
                  <p className="break-words text-slate-600">
                    <span className="font-semibold text-slate-500">
                      Message:{" "}
                    </span>
                    {details.message}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
