import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";

export interface PromotionLetterDetails {
  employeeName: string;
  employeeCode: string;
  previousDesignation: string;
  newDesignation: string;
  previousAnnualCtc: number;
  revisedAnnualCtc: number;
  effectiveDate: string;
  promotionId: string;
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid promotion effective date.");
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export async function generatePromotionLetterPdf(
  details: PromotionLetterDetails
): Promise<Buffer> {
  if (
    !details.employeeName.trim() ||
    !details.employeeCode.trim() ||
    !details.newDesignation.trim() ||
    !Number.isFinite(details.previousAnnualCtc) ||
    !Number.isFinite(details.revisedAnnualCtc) ||
    details.revisedAnnualCtc <= 0
  ) {
    throw new Error("Invalid promotion letter details.");
  }

  const hikeAmount =
    details.revisedAnnualCtc - details.previousAnnualCtc;

  const hikePercentage =
    details.previousAnnualCtc > 0
      ? (hikeAmount / details.previousAnnualCtc) * 100
      : 0;

  const doc = new PDFDocument({
    size: "A4",
    margins: {
      top: 55,
      bottom: 55,
      left: 55,
      right: 55,
    },
    info: {
      Title: `Promotion Letter - ${details.employeeName}`,
      Author: "Teens Software Solutions LLP",
      Subject: "Employee Promotion and Salary Revision",
    },
  });

  const chunks: Buffer[] = [];

  return new Promise((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));

    doc.on("end", () => {
      resolve(Buffer.concat(chunks));
    });

    doc.on("error", reject);

    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 110;

    const navy = "#142D4E";
    const blue = "#2878C8";
    const grey = "#64748B";
    const lightBlue = "#EFF6FF";

    // Header
    doc.fillColor(navy).font("Helvetica-Bold").fontSize(19);

    const logoPath = path.join(process.cwd(), "public", "teens-hrm-logo.png");

    if (fs.existsSync(logoPath)) {
      doc.image(logoPath, 55, 35, {
        fit: [65, 55],
      });
    }

    doc.text("TEENS", 130, 42, {
      continued: false,
    });

    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor(grey)
      .text("SOFTWARE SOLUTIONS LLP", 130, 66);

    doc
      .fontSize(9)
      .fillColor(blue)
      .text("Innovate • Build • Grow", 130, 82);

    doc
      .moveTo(55, 110)
      .lineTo(pageWidth - 55, 110)
      .lineWidth(1.5)
      .strokeColor(blue)
      .stroke();

    // Letter title
    doc
      .moveDown(2)
      .fillColor(navy)
      .font("Helvetica-Bold")
      .fontSize(21)
      .text("PROMOTION LETTER", 55, 135, {
        width: contentWidth,
        align: "center",
      });

    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor(grey)
      .text("AND SALARY REVISION CONFIRMATION", {
        width: contentWidth,
        align: "center",
      });

    doc.moveDown(2);

    const letterDate = new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }).format(new Date());

    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor("#333333")
      .text(`Date: ${letterDate}`, 55, 205);

    doc.text(`Employee ID: ${details.employeeCode}`, 55, 225);

    doc.moveDown(2);

    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor(navy)
      .text(`Dear ${details.employeeName},`, 55, 260);

    doc.moveDown(1);

    doc
      .font("Helvetica")
      .fontSize(10.5)
      .fillColor("#333333")
      .text(
        `Congratulations! We are pleased to inform you that your promotion has been approved by the management of Teens Software Solutions LLP.`,
        55,
        285,
        {
          width: contentWidth,
          align: "justify",
          lineGap: 5,
        }
      );

    doc.moveDown(1.5);

    doc.text(
      "In recognition of your contributions, performance and dedication, your designation and compensation have been revised as follows:",
      {
        width: contentWidth,
        align: "justify",
        lineGap: 5,
      }
    );

    doc.moveDown(1.5);

    // Designation details
    const tableTop = doc.y + 5;
    const labelWidth = 180;
    const valueWidth = contentWidth - labelWidth;

    const rows = [
      ["Previous Designation", details.previousDesignation || "Not specified"],
      ["New Designation", details.newDesignation],
      ["Effective Date", formatDate(details.effectiveDate)],
      ["Previous Annual CTC", formatCurrency(details.previousAnnualCtc)],
      ["Revised Annual CTC", formatCurrency(details.revisedAnnualCtc)],
      ["Annual Salary Increase", formatCurrency(hikeAmount)],
      [
        "Salary Hike Percentage",
        `${hikePercentage.toFixed(2)}%`,
      ],
    ];

    let currentY = tableTop;

    rows.forEach(([label, value], index) => {
      const rowHeight = 34;

      if (index % 2 === 0) {
        doc
          .roundedRect(55, currentY, contentWidth, rowHeight, 4)
          .fill(lightBlue);
      }

      doc
        .font("Helvetica-Bold")
        .fontSize(9.5)
        .fillColor(navy)
        .text(label, 65, currentY + 11, {
          width: labelWidth - 15,
        });

      doc
        .font("Helvetica")
        .fontSize(9.5)
        .fillColor("#333333")
        .text(value, 65 + labelWidth, currentY + 11, {
          width: valueWidth - 15,
        });

      currentY += rowHeight + 3;
    });

    doc.y = currentY + 18;

    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor("#333333")
      .text(
        "All other terms and conditions of your employment will remain unchanged unless separately communicated by the company.",
        55,
        doc.y,
        {
          width: contentWidth,
          align: "justify",
          lineGap: 5,
        }
      );

    doc.moveDown(1.5);

    doc.text(
      "We appreciate your continued commitment and look forward to your contributions in your new role. We wish you every success in this next phase of your professional journey.",
      {
        width: contentWidth,
        align: "justify",
        lineGap: 5,
      }
    );

    doc.moveDown(2);

    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor(navy)
      .text("Warm regards,", 55);

    doc.moveDown(1);

    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .text("For Teens Software Solutions LLP", 55);

    doc.moveDown(2);

    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor("#333333")
      .text("Authorized Signatory", 55);

    doc
      .fontSize(8)
      .fillColor(grey)
      .text("This is a system-generated promotion letter.", 55, 755, {
        width: contentWidth,
        align: "center",
      });

    doc.end();
  });
}
