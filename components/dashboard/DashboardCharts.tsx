"use client";

import DepartmentEmployeesWidget from "./DepartmentEmployeesWidget";
import type { DashboardEmployee } from "@/lib/types";

interface DashboardChartsProps {
  employees: DashboardEmployee[];
}

export default function DashboardCharts({ employees }: DashboardChartsProps) {
  return <DepartmentEmployeesWidget employees={employees} />;
}

export { DepartmentEmployeesWidget };
