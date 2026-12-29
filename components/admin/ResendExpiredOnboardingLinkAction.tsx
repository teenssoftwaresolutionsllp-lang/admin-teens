"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";
import { showAppAlert, showAppConfirm } from "@/lib/app-dialog";

interface Props {
  candidateId: string;
  verificationCompleted?: boolean;
}

export default function ResendExpiredOnboardingLinkAction({
  candidateId,
  verificationCompleted = false,
}: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleResend() {
    if (loading || verificationCompleted) return;

    const confirmed = await showAppConfirm(
      "The previous onboarding link has expired. Send a new secure onboarding link with a fresh 7-day validity to the candidate's registered personal email?",
      {
        title: "Resend onboarding link",
        confirmLabel: "Send link",
      }
    );

    if (!confirmed) return;

    setLoading(true);

    try {
      const response = await fetch(
        `/api/joining/${encodeURIComponent(candidateId)}/onboarding/send-link`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            resendExpiredMode: true,
          }),
          cache: "no-store",
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Unable to resend the expired onboarding link."
        );
      }

      await showAppAlert(
        result.message || "A new onboarding link was sent successfully.",
        "Onboarding link sent"
      );

      router.refresh();
    } catch (error) {
      console.error("[Expired Onboarding Link] Resend failed:", error);

      await showAppAlert(
        error instanceof Error
          ? error.message
          : "Unable to resend the onboarding link.",
        "Unable to resend link"
      );
    } finally {
      setLoading(false);
    }
  }

  if (verificationCompleted) return null;

  return (
    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
      <p className="text-xs font-semibold text-amber-800">
        Expired Onboarding Link
      </p>

      <p className="mt-1 text-[11px] leading-4 text-amber-700">
        If the candidate&apos;s previous link has expired, HR can send a new
        link. Existing saved onboarding information and documents will
        remain preserved.
      </p>

      <button
        type="button"
        onClick={handleResend}
        disabled={loading}
        className="mt-3 inline-flex items-center justify-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Resending...
          </>
        ) : (
          <>
            <RefreshCw className="h-4 w-4" />
            Resend Expired Link
          </>
        )}
      </button>
    </div>
  );
}
