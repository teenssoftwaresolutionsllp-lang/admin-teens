"use client";

import ErrorScreen from "@/components/ErrorScreen";

export default function DashboardError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <ErrorScreen
      error={error}
      onRetry={retry}
      fullScreen={false}
      homeHref="/dashboard"
      homeLabel="Dashboard"
    />
  );
}
