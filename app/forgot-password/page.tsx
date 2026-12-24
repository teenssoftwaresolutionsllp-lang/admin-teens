import Image from "next/image";
import CognitoForgotPasswordForm from "../../components/CognitoForgotPasswordForm";

export default function ForgotPasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 via-indigo-50/20 to-slate-100/60 px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mb-5 inline-block rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm">
            <Image src="/logo.png" alt="Teens Software Solutions Logo" width={220} height={60} priority className="max-w-[220px] object-contain" style={{ width: "100%", height: "auto" }} />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Reset Your Password</h1>
          <p className="mt-1.5 text-sm font-medium text-slate-500">Verify your registered email and choose a new password.</p>
        </div>
        <div className="rounded-2xl border border-slate-200/90 bg-white p-7 shadow-xl shadow-slate-200/50 sm:p-8">
          <CognitoForgotPasswordForm />
        </div>
      </div>
    </main>
  );
}
