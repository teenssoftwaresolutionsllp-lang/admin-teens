export function getProfessionalTaxAmount(monthlySalary: number): number {
  if (!Number.isFinite(monthlySalary) || monthlySalary < 10_000) {
    return 0;
  }

  if (monthlySalary < 15_000) {
    return 150;
  }

  return 200;
}
