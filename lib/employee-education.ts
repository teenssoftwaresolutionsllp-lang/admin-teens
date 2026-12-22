type EducationDetails = Record<string, unknown> | null | undefined;

const qualifications = [
  { key: "post_graduation", label: "Post Graduation" },
  { key: "graduation", label: "Graduation" },
  { key: "diploma", label: "Diploma" },
  { key: "12th", label: "12th Standard" },
  { key: "10th", label: "10th Standard" },
] as const;

export function getEducationRecordsFromDetails(
  details: EducationDetails
): Record<string, string>[] {
  if (!details) return [];

  return qualifications.flatMap(({ key, label }) => {
    const prefix = `education_${key}_`;
    const course = String(details[`${prefix}course`] ?? "").trim();
    const specialization = String(
      details[`${prefix}specialization`] ?? ""
    ).trim();
    const institution = String(
      details[`${prefix}institution`] ?? ""
    ).trim();
    const board = String(
      details[`${prefix}board`] ?? ""
    ).trim();
    const year = String(details[`${prefix}year`] ?? "").trim();

    if (!course && !specialization && !institution && !board && !year) {
      return [];
    }

    return [
      {
        qualification_name: course || label,
        qualification_type: label,
        course: course || label,
        specialization,
        institution_name: institution,
        university: board,
        year_of_passing: year,
      },
    ];
  });
}
