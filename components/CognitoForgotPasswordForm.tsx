"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, KeyRound, Loader2, Mail } from "lucide-react";

export default function CognitoForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const router = useRouter();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      if (!codeSent) {
        const response = await fetch("/api/auth/forgot-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to request a reset code.");
        setCodeSent(true);
        setMessage(data.message || "Check your registered email for the verification code.");
        return;
      }

      if (
        newPassword.length < 8 ||
        newPassword.length > 128 ||
        !/[A-Z]/.test(newPassword) ||
        !/[a-z]/.test(newPassword) ||
        !/[0-9]/.test(newPassword) ||
        !/[^A-Za-z0-9]/.test(newPassword)
      ) {
        throw new Error(
          "Password must be 8–128 characters and include uppercase, lowercase, a number, and a symbol."
        );
      }
      if (newPassword !== confirmPassword) {
        throw new Error("Passwords do not match.");
      }

      const response = await fetch("/api/auth/confirm-forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code, newPassword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Password reset failed.");

      setMessage("Password reset successful. Redirecting to sign in...");
      window.setTimeout(() => router.push("/login"), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">{error}</div>}
      {message && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">{message}</div>}

      <div>
        <label htmlFor="recovery-email" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700">Email Address</label>
        <div className="relative">
          <Mail className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input id="recovery-email" type="email" required maxLength={254} disabled={codeSent} value={email} onChange={e => setEmail(e.target.value)} placeholder="you@teenssoftware.com" className="block w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:opacity-60" />
        </div>
      </div>

      {codeSent && <>
        <div>
          <label htmlFor="recovery-code" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700">Email Verification Code</label>
          <input id="recovery-code" required maxLength={32} autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} className="block w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-100" />
        </div>
        <div>
          <label htmlFor="recovery-password" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700">New Password</label>
          <KeyRound className="sr-only" />
          <input id="recovery-password" type="password" required minLength={8} maxLength={128} pattern="(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{8,128}" title="Use 8–128 characters with uppercase, lowercase, a number, and a symbol." autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} className="block w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-100" />
        </div>
        <div>
          <label htmlFor="recovery-confirm" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-700">Confirm New Password</label>
          <input id="recovery-confirm" type="password" required minLength={8} maxLength={128} pattern="(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{8,128}" title="Use 8–128 characters with uppercase, lowercase, a number, and a symbol." autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} className="block w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-100" />
        </div>
      </>}

      <button type="submit" disabled={loading} className="flex w-full items-center justify-center rounded-xl bg-indigo-600 px-4 py-3 text-xs font-bold text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-70">
        {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Please wait...</> : codeSent ? "Reset Password" : "Send Verification Code"}
      </button>

      {codeSent && <button type="button" onClick={() => { setCodeSent(false); setCode(""); setMessage(null); setError(null); }} className="w-full py-1 text-xs font-semibold text-slate-500 hover:text-slate-800">Use a different email</button>}
      <Link href="/login" className="flex items-center justify-center gap-2 py-1 text-xs font-semibold text-slate-500 hover:text-indigo-700"><ArrowLeft className="h-3.5 w-3.5" />Back to sign in</Link>
    </form>
  );
}
