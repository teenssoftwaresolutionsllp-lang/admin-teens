"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  APP_DIALOG_EVENT,
  type AppDialogRequest,
  type AppDialogResult,
} from "@/lib/app-dialog";

export default function AppDialogHost() {
  const [queue, setQueue] = useState<AppDialogRequest[]>([]);
  const activeDialog = queue[0] ?? null;

  const finishDialog = useCallback(
    (dialog: AppDialogRequest, result: AppDialogResult) => {
      dialog.resolve(result);
      setQueue((current) => current.filter((item) => item.id !== dialog.id));
    },
    []
  );

  useEffect(() => {
    const handleDialogRequest = (event: Event) => {
      const request = (event as CustomEvent<AppDialogRequest>).detail;
      setQueue((current) => [...current, request]);
    };

    window.addEventListener(APP_DIALOG_EVENT, handleDialogRequest);
    return () => {
      window.removeEventListener(APP_DIALOG_EVENT, handleDialogRequest);
    };
  }, []);

  if (!activeDialog) return null;

  return (
    <AppDialogView
      key={activeDialog.id}
      dialog={activeDialog}
      onFinish={finishDialog}
    />
  );
}

function AppDialogView({
  dialog,
  onFinish,
}: {
  dialog: AppDialogRequest;
  onFinish: (dialog: AppDialogRequest, result: AppDialogResult) => void;
}) {
  const [promptValue, setPromptValue] = useState(dialog.defaultValue ?? "");

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onFinish(dialog, dialog.kind === "confirm" ? false : null);
      }
    };

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [dialog, onFinish]);

  const handlePromptSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (dialog.kind !== "prompt") return;
    if (dialog.required && !promptValue.trim()) return;
    onFinish(dialog, promptValue);
  };

  const isPrompt = dialog.kind === "prompt";
  const isAlert = dialog.kind === "alert";
  const confirmLabel =
    dialog.confirmLabel ?? (isAlert ? "OK" : isPrompt ? "Submit" : "Confirm");

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/45 p-4">
      <section
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`app-dialog-title-${dialog.id}`}
        aria-describedby={`app-dialog-message-${dialog.id}`}
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <h2
          id={`app-dialog-title-${dialog.id}`}
          className="text-base font-semibold text-slate-900"
        >
          {dialog.title}
        </h2>
        <p
          id={`app-dialog-message-${dialog.id}`}
          className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600"
        >
          {dialog.message}
        </p>

        {isPrompt ? (
          <form onSubmit={handlePromptSubmit}>
            <input
              autoFocus
              value={promptValue}
              onChange={(event) => setPromptValue(event.target.value)}
              placeholder={dialog.placeholder}
              aria-label={dialog.message}
              className="mt-4 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => onFinish(dialog, null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {dialog.cancelLabel ?? "Cancel"}
              </button>
              <button
                type="submit"
                disabled={Boolean(dialog.required && !promptValue.trim())}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {confirmLabel}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-5 flex justify-end gap-2">
            {!isAlert && (
              <button
                type="button"
                autoFocus
                onClick={() => onFinish(dialog, false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {dialog.cancelLabel ?? "Cancel"}
              </button>
            )}
            <button
              type="button"
              autoFocus={isAlert}
              onClick={() =>
                onFinish(dialog, isAlert ? undefined : true)
              }
              className={`rounded-lg px-4 py-2 text-sm font-semibold text-white ${
                dialog.destructive
                  ? "bg-rose-600 hover:bg-rose-700"
                  : "bg-indigo-600 hover:bg-indigo-700"
              }`}
            >
              {confirmLabel}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
