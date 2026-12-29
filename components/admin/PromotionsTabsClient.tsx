"use client";

import { useState } from "react";
import PromotionsManager from "./PromotionsManager";
import HrAssignmentsManager from "./HrAssignmentsManager";
import { Award, ShieldCheck } from "lucide-react";

interface EmployeeOption {
  id: string;
  employee_id: string | null;
  first_name: string | null;
  last_name: string | null;
  email?: string | null;
  designation: string | null;
  department?: string | null;
  salary: number | string | null;
}

interface Props {
  role: "hr" | "ceo";
  employees: EmployeeOption[];
}

export default function PromotionsTabsClient({ role, employees }: Props) {
  const [showManageRoles, setShowManageRoles] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setShowManageRoles((prev) => !prev)}
          className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100"
        >
          {showManageRoles ? (
            <>
              <Award className="h-4 w-4" />
              Promotions
            </>
          ) : (
            <>
              <ShieldCheck className="h-4 w-4" />
              Manage, Edit &amp; Revoke HR Roles
            </>
          )}
        </button>
      </div>

      {showManageRoles ? (
        <HrAssignmentsManager employees={employees} />
      ) : (
        <PromotionsManager role={role} employees={employees} />
      )}
    </div>
  );
}
