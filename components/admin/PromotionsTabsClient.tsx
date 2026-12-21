"use client";

import PromotionsManager from "./PromotionsManager";

interface EmployeeOption {
  id: string;
  employee_id: string | null;
  first_name: string | null;
  last_name: string | null;
  designation: string | null;
  department?: string | null;
  salary: number | string | null;
}

interface Props {
  role: "hr" | "ceo";
  employees: EmployeeOption[];
}

export default function PromotionsTabsClient({ role, employees }: Props) {
  return <PromotionsManager role={role} employees={employees} />;
}
