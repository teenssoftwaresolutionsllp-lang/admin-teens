"use client";

import "./globals.css";
import { useEffect } from "react";

export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    if (error) {
      console.error("[Global Error]", error);
    }
  }, [error]);

  const digest =
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string"
      ? (error as { digest: string }).digest
      : null;

  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : null;

  return (
    <html lang="en">
      <head>
        <title>Application Error | Teens Software Solutions</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <main className="flex h-screen w-full items-center justify-center overflow-y-auto bg-gradient-to-br from-slate-50 via-indigo-50/20 to-slate-100/70 p-4 sm:p-6">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xl shadow-slate-200/50 sm:p-8">
            <div className="mb-6 flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="rounded-xl border border-slate-200/80 bg-white px-2.5 py-1.5 shadow-xs">
                {/* Standard img ensures logo loads even when Next layout/image runtime fails */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/logo.png"
                  alt="Teens Software Solutions Logo"
                  className="h-auto w-24 object-contain sm:w-28"
                />
              </div>
              <span className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
                Critical Error
              </span>
            </div>

            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-red-200/80 bg-red-50 text-red-600">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-7 w-7"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                <path d="M12 9v4" />
                <path d="M12 17h.01" />
              </svg>
            </div>

            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Something Went Wrong
            </h1>

            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              A critical application error occurred. Try reloading the page or
              return to the home screen.
            </p>

            <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => retry()}
                className="inline-flex cursor-pointer items-center justify-center rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700"
              >
                Try Again
              </button>

              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
              >
                Reload Page
              </button>

              {/* Full document navigation intentionally resets root layout/router state */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/"
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100"
              >
                Return Home
              </a>
            </div>

            {(digest || message) && (
              <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left font-mono text-xs text-slate-600">
                {digest && (
                  <p className="break-all">
                    <span className="font-semibold text-slate-500">
                      Reference ID:{" "}
                    </span>
                    {digest}
                  </p>
                )}
                {message && (
                  <p className="mt-1 break-words">
                    <span className="font-semibold text-slate-500">
                      Message:{" "}
                    </span>
                    {message}
                  </p>
                )}
              </div>
            )}
          </div>
        </main>
      </body>
    </html>
  );
}
