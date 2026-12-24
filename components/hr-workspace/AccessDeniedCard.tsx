import Link from "next/link";
import { ShieldAlert, ArrowLeft } from "lucide-react";

interface Props {
  title?: string;
  message?: string;
  backHref?: string;
  backLabel?: string;
}

export default function AccessDeniedCard({
  title = "Access Denied",
  message = "You do not have an active HR assignment or permission to access this module.",
  backHref = "/hr-workspace",
  backLabel = "Return to HR Workspace",
}: Props) {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
        <ShieldAlert className="h-6 w-6" />
      </div>
      <h2 className="mt-4 text-xl font-bold text-slate-900">{title}</h2>
      <p className="mt-2 text-sm text-slate-600">{message}</p>
      <div className="mt-6">
        <Link
          href={backHref}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
        >
          <ArrowLeft className="h-4 w-4" />
          {backLabel}
        </Link>
      </div>
    </div>
  );
}
