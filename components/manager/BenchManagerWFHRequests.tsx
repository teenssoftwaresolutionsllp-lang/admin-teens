"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type WFHRequest = {
  id: string;
  employee_id: string;
  employeeName: string;
  request_date: string;
  reason: string;
  status: string;
  created_at: string;
};

export default function TeamWFHRequests({
  requests,
  showToggle = true,
}: {
  requests: WFHRequest[];
  showToggle?: boolean;
}) {
  const router = useRouter();

  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [selectedRequest, setSelectedRequest] =
    useState<WFHRequest | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"pending" | "history">("pending");

  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const normalizedRequests = requests.map((r) => {
    const isPending = ["pending", "pending_manager"].includes(
      String(r.status || "").trim().toLowerCase()
    );
    const isExpired = isPending && Boolean(r.request_date && r.request_date < today);
    return {
      ...r,
      status: isExpired ? "expired" : r.status,
    };
  });

  const pendingRequests = normalizedRequests.filter((r) =>
    ["pending", "pending_manager"].includes(
      String(r.status || "").trim().toLowerCase()
    )
  );
  const historyRequests = normalizedRequests.filter(
    (r) =>
      !["pending", "pending_manager"].includes(
        String(r.status || "").trim().toLowerCase()
      )
  );
  const visibleRequests = tab === "pending" ? pendingRequests : historyRequests;
  const [success, setSuccess] = useState("");

  async function reviewRequest(
    requestId: string,
    status: "approved" | "rejected",
    reason = ""
  ) {
    setLoadingId(requestId);
    setError("");
    setSuccess("");

    try {
      const response = await fetch(
        `/api/bench-manager/wfh/${requestId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "same-origin",
          body: JSON.stringify({
            status,
            rejectionReason: reason,
          }),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to review request.");
      }

      setSuccess(result.message || "Request updated successfully.");
      setSelectedRequest(null);
      setRejectionReason("");

      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong."
      );
    } finally {
      setLoadingId(null);
    }
  }

  function rejectRequest() {
    if (!selectedRequest) return;

    if (!rejectionReason.trim()) {
      setError("Please enter a rejection reason.");
      return;
    }

    reviewRequest(
      selectedRequest.id,
      "rejected",
      rejectionReason.trim()
    );
  }

  return (
    <div className="space-y-4">
      {success && (
        <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">
          {success}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {showToggle && (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setTab("pending")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === "pending"
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            Pending ({pendingRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === "history"
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            History ({historyRequests.length})
          </button>
        </div>
      )}

      {visibleRequests.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 p-8 text-center">
          <p className="font-medium text-gray-700">
            No pending WFH requests
          </p>
          <p className="mt-1 text-sm text-gray-500">
            New team WFH requests will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleRequests.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-gray-200 bg-white p-4"
            >
              <div className="flex flex-col justify-between gap-3 sm:flex-row">
                <div>
                  <h3 className="font-semibold text-gray-900">
                    {item.employeeName}
                  </h3>

                  <p className="mt-1 text-sm text-gray-600">
                    WFH Date:{" "}
                    <span className="font-medium">
                      {item.request_date}
                    </span>
                  </p>

                  <p className="mt-2 text-sm text-gray-700">
                    Reason: {item.reason}
                  </p>

                  <p className="mt-2 text-xs text-gray-500">
                    Submitted:{" "}
                    {item.created_at
                      ? new Date(item.created_at).toLocaleString()
                      : "—"}
                  </p>
                </div>

                <div className="flex h-fit items-center gap-2">
                  {["pending", "pending_manager"].includes(
                    String(item.status || "").trim().toLowerCase()
                  ) ? (
                    <>
                      <button
                        type="button"
                        disabled={loadingId === item.id}
                        onClick={() =>
                          reviewRequest(item.id, "approved")
                        }
                        className="rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {loadingId === item.id
                          ? "Processing..."
                          : "Approve"}
                      </button>

                      <button
                        type="button"
                        disabled={loadingId === item.id}
                        onClick={() => {
                          setError("");
                          setSelectedRequest(item);
                        }}
                        className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </>
                  ) : (
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                        String(item.status || "").toLowerCase() === "approved"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {item.status}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-gray-900">
              Reject WFH Request
            </h2>

            <p className="mt-2 text-sm text-gray-600">
              Employee: {selectedRequest.employeeName}
            </p>

            <p className="text-sm text-gray-600">
              Date: {selectedRequest.request_date}
            </p>

            <label className="mt-4 block text-sm font-medium text-gray-700">
              Rejection reason
            </label>

            <textarea
              value={rejectionReason}
              onChange={(event) =>
                setRejectionReason(event.target.value)
              }
              rows={4}
              maxLength={1000}
              placeholder="Enter the reason for rejection..."
              className="mt-2 w-full rounded-lg border border-gray-300 p-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedRequest(null);
                  setRejectionReason("");
                  setError("");
                }}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={rejectRequest}
                disabled={
                  !rejectionReason.trim() ||
                  loadingId === selectedRequest.id
                }
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loadingId === selectedRequest.id
                  ? "Rejecting..."
                  : "Confirm Reject"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}