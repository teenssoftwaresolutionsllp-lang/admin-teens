"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

export default function PortalContentGuard({
  children,
  restrictedResignedAccess,
}: {
  children: React.ReactNode;
  restrictedResignedAccess: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const isDashboard = pathname === "/portal";

  useEffect(() => {
    if (restrictedResignedAccess && isDashboard) {
      router.replace("/portal/profile");
    }
  }, [restrictedResignedAccess, isDashboard, router]);

  // Do not display Dashboard content to restricted employees
  if (restrictedResignedAccess && isDashboard) {
    return null;
  }

  return <>{children}</>;
}