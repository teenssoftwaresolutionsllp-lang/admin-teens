import PDFDocument from "pdfkit";
import { NextResponse } from "next/server";
import { createAdminClient, createClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type ReportCandidate = {
  name: string;
  email: string;
  mobile: string;
  designation: string;
  department: string;
  employmentType: string;
  workLocation: string;
  gender: string;
  experience: string;
  annualCtc: string;
  joiningDate: string;
  status: string;
  createdDate: string;
  rejectionReason: string;
  pfEligible: string;
  esiEligible: string;
  ptEligible: string;
  tdsEligible: string;
};

type ReportGroup = {
  label: string;
  candidates: ReportCandidate[];
};

const reportCandidateFields: Array<keyof ReportCandidate> = [
  "name",
  "email",
  "mobile",
  "designation",
  "department",
  "employmentType",
  "workLocation",
  "gender",
  "experience",
  "annualCtc",
  "joiningDate",
  "status",
  "createdDate",
  "rejectionReason",
  "pfEligible",
  "esiEligible",
  "ptEligible",
  "tdsEligible",
];

const reportGroupLabels = new Set([
  "Selected Candidates",
  "Offer Sent Candidates",
  "Offer Accepted Candidates",
  "Offer Rejected Candidates",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isReportCandidate(value: unknown): value is ReportCandidate {
  return (
    isRecord(value) &&
    reportCandidateFields.every(
      (field) =>
        typeof value[field] === "string" && value[field].length <= 1000
    )
  );
}

function isReportGroup(value: unknown): value is ReportGroup {
  return (
    isRecord(value) &&
    typeof value.label === "string" &&
    reportGroupLabels.has(value.label) &&
    Array.isArray(value.candidates) &&
    value.candidates.length <= 1000 &&
    value.candidates.every(isReportCandidate)
  );
}

async function getAuthorizedHr() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: "Unauthorized", status: 401 as const };
  }

  const admin = await createAdminClient();
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    console.error("Candidate report role check failed:", profileError.message);
    return { error: "Unable to verify access", status: 500 as const };
  }

  if (profile?.role !== "hr") {
    return { error: "HR access required", status: 403 as const };
  }

  return null;
}

function generateCandidateReportPdf(
  groups: ReportGroup[],
  dateRange: string
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({
      size: "A4",
      margins: { top: 42, bottom: 42, left: 42, right: 42 },
      info: {
        Title: "Candidate Report",
        Subject: "Candidate offer status report",
      },
    });
    const chunks: Buffer[] = [];

    document.on("data", (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.from(chunk));
    });
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);

    const contentLeft = 42;
    const contentWidth = document.page.width - 84;
    const columnGap = 12;
    const cellWidth = (contentWidth - columnGap) / 2;
    const pageBottom = () => document.page.height - 42;

    const writeContinuationHeader = () => {
      document
        .font("Helvetica-Bold")
        .fontSize(10)
        .fillColor("#1e293b")
        .text(`Candidate Report - continued`, contentLeft);
      document.moveDown(0.8);
    };

    document
      .font("Helvetica-Bold")
      .fontSize(20)
      .fillColor("#172554")
      .text("Candidate Report", { align: "center" });
    document
      .moveDown(0.35)
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#64748b")
      .text(`Candidate added date: ${dateRange}`, { align: "center" });
    document
      .moveDown(0.25)
      .fontSize(8)
      .text(`Generated ${new Date().toLocaleDateString("en-IN")}`, {
        align: "center",
      });
    document.moveDown(1.2);

    for (const group of groups) {
      if (document.y + 38 > pageBottom()) {
        document.addPage();
        writeContinuationHeader();
      }

      document
        .font("Helvetica-Bold")
        .fontSize(12)
        .fillColor("#1e293b")
        .text(`${group.label} (${group.candidates.length})`, contentLeft);
      document.moveDown(0.55);

      if (group.candidates.length === 0) {
        document
          .font("Helvetica")
          .fontSize(9)
          .fillColor("#64748b")
          .text("No candidates in this status.", contentLeft);
        document.moveDown(1);
        continue;
      }

      for (const candidate of group.candidates) {
        const fields: Array<[string, string]> = [
          ["Email", candidate.email],
          ["Mobile", candidate.mobile],
          ["Designation", candidate.designation],
          ["Department", candidate.department],
          ["Employment type", candidate.employmentType],
          ["Work location", candidate.workLocation],
          ["Gender", candidate.gender],
          ["Experience", candidate.experience],
          ["Annual CTC", candidate.annualCtc],
          ["Joining date", candidate.joiningDate],
          ["Status", candidate.status],
          ["Added date", candidate.createdDate],
          ["Rejection reason", candidate.rejectionReason],
          ["PF eligible", candidate.pfEligible],
          ["ESI eligible", candidate.esiEligible],
          ["PT eligible", candidate.ptEligible],
          ["TDS eligible", candidate.tdsEligible],
        ];
        const fieldRows: Array<Array<[string, string]>> = [];

        for (let index = 0; index < fields.length; index += 2) {
          fieldRows.push(fields.slice(index, index + 2));
        }

        const rowHeights = fieldRows.map((row) => {
          const valueHeights = row.map(([, value]) => {
            document.font("Helvetica").fontSize(8);
            return document.heightOfString(value || "—", {
              width: cellWidth - 10,
            });
          });
          return Math.max(23, ...valueHeights.map((height) => height + 15));
        });
        const cardHeight = 27 + rowHeights.reduce((sum, height) => sum + height, 0) + 10;

        if (document.y + cardHeight > pageBottom()) {
          document.addPage();
          writeContinuationHeader();
          document
            .font("Helvetica-Bold")
            .fontSize(10)
            .fillColor("#1e293b")
            .text(group.label, contentLeft);
          document.moveDown(0.5);
        }

        const cardTop = document.y;
        document
          .roundedRect(contentLeft, cardTop, contentWidth, cardHeight, 5)
          .lineWidth(0.7)
          .strokeColor("#cbd5e1")
          .stroke();
        document
          .font("Helvetica-Bold")
          .fontSize(10)
          .fillColor("#0f172a")
          .text(candidate.name || "Unnamed candidate", contentLeft + 8, cardTop + 7, {
            width: contentWidth - 16,
          });

        let rowTop = cardTop + 27;
        fieldRows.forEach((row, rowIndex) => {
          if (rowIndex % 2 === 0) {
            document
              .rect(contentLeft + 1, rowTop, contentWidth - 2, rowHeights[rowIndex])
              .fill("#f8fafc");
          }

          row.forEach(([label, value], columnIndex) => {
            const x =
              contentLeft + 6 + columnIndex * (cellWidth + columnGap);
            document
              .font("Helvetica-Bold")
              .fontSize(6.5)
              .fillColor("#64748b")
              .text(label, x, rowTop + 3, { width: cellWidth - 10 });
            document
              .font("Helvetica")
              .fontSize(8)
              .fillColor("#1e293b")
              .text(value || "—", x, rowTop + 11, {
                width: cellWidth - 10,
              });
          });

          rowTop += rowHeights[rowIndex];
        });

        document.y = cardTop + cardHeight + 10;
      }

      document.moveDown(0.5);
    }

    document.end();
  });
}

export async function POST(request: Request) {
  try {
    const auth = await getAuthorizedHr();

    if (auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "The report request body must be valid JSON." },
        { status: 400 }
      );
    }

    if (
      !isRecord(body) ||
      typeof body.dateRange !== "string" ||
      body.dateRange.length > 100 ||
      !Array.isArray(body.groups) ||
      body.groups.length > 4 ||
      !body.groups.every(isReportGroup)
    ) {
      return NextResponse.json(
        { error: "Invalid candidate report data." },
        { status: 400 }
      );
    }

    const groups = body.groups;
    const totalCandidates = groups.reduce(
      (total, group) => total + group.candidates.length,
      0
    );

    if (totalCandidates > 2000) {
      return NextResponse.json(
        { error: "The report exceeds the maximum of 2,000 candidates." },
        { status: 413 }
      );
    }

    const pdf = await generateCandidateReportPdf(groups, body.dateRange);

    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="candidate-report.pdf"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Candidate report PDF generation failed:", error);
    return NextResponse.json(
      { error: "Unable to generate the candidate report PDF." },
      { status: 500 }
    );
  }
}
