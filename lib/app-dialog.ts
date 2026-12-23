export type AppDialogResult = boolean | string | null | undefined;
export type AppDialogKind = "alert" | "confirm" | "prompt";

export interface AppDialogRequest {
  id: number;
  kind: AppDialogKind;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  resolve: (result: AppDialogResult) => void;
}

export const APP_DIALOG_EVENT = "teens:app-dialog";

let nextDialogId = 0;

function requestAppDialog(
  request: Omit<AppDialogRequest, "id" | "resolve">
): Promise<AppDialogResult> {
  if (typeof window === "undefined") {
    throw new Error("App dialogs can only be opened in the browser.");
  }

  return new Promise((resolve) => {
    window.dispatchEvent(
      new CustomEvent<AppDialogRequest>(APP_DIALOG_EVENT, {
        detail: {
          ...request,
          id: ++nextDialogId,
          resolve,
        },
      })
    );
  });
}

export async function showAppAlert(
  message: string,
  title = "Notice"
): Promise<void> {
  await requestAppDialog({ kind: "alert", title, message });
}

export async function showAppConfirm(
  message: string,
  options: {
    title?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    destructive?: boolean;
  } = {}
): Promise<boolean> {
  const result = await requestAppDialog({
    kind: "confirm",
    title: options.title ?? "Please confirm",
    message,
    confirmLabel: options.confirmLabel,
    cancelLabel: options.cancelLabel,
    destructive: options.destructive,
  });
  return result === true;
}

export async function showAppPrompt(
  message: string,
  options: {
    title?: string;
    defaultValue?: string;
    placeholder?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    required?: boolean;
  } = {}
): Promise<string | null> {
  const result = await requestAppDialog({
    kind: "prompt",
    title: options.title ?? "Enter details",
    message,
    defaultValue: options.defaultValue,
    placeholder: options.placeholder,
    confirmLabel: options.confirmLabel,
    cancelLabel: options.cancelLabel,
    required: options.required,
  });
  return typeof result === "string" ? result : null;
}
