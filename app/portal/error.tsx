"use client";

import ErrorScreen from "@/components/ErrorScreen";

export default function PortalError({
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
      homeHref="/portal"
      homeLabel="Employee Portal"
    />
  );
}
