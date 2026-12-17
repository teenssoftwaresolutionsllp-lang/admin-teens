// Save as lib/document-ocr.ts
// Shared OCR + document validation, moved out of the employee upload route.
// Server-side only: import it from API routes, never from a "use client" file.
import { PDFParse } from "pdf-parse";
import { getPath } from "pdf-parse/worker";
import { createWorker, PSM } from "tesseract.js";
import path from "path";

PDFParse.setWorker(getPath());

const TESSERACT_WORKER_PATH = path.join(
  process.cwd(),
  "node_modules",
  "tesseract.js",
  "src",
  "worker-script",
  "node",
  "index.js"
);

/* ======================================================
   OCR
   ====================================================== */

export async function runOCR(imageBuffer: Buffer): Promise<string> {
  const worker = await createWorker("eng", 1, {
    workerPath: TESSERACT_WORKER_PATH,
  });

  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
    });

    const normalResult = await worker.recognize(imageBuffer);
    const normalText = normalResult.data.text || "";

    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
    });

    const sparseResult = await worker.recognize(imageBuffer);
    const sparseText = sparseResult.data.text || "";

    return [normalText, sparseText].filter(Boolean).join("\n");
  } catch (error) {
    console.error("OCR failed:", error);
    return "";
  } finally {
    await worker.terminate();
  }
}

/* ======================================================
   PDF TEXT (falls back to OCR for scanned PDFs)
   ====================================================== */

export async function extractTextFromPDF(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer });

  try {
    const textResult = await parser.getText();

    const extractedText = (textResult.text || "")
      .replace(/--\s*\d+\s+of\s+\d+\s*--/gi, "")
      .trim();

    const meaningfulText = extractedText.replace(/[^A-Za-z0-9]/g, "");

    if (meaningfulText.length > 10) {
      return extractedText;
    }

    // The PDF has no real text, so it is a scan. Use OCR.
    let ocrText = "";

    try {
      const imageResult = await parser.getImage({
        imageThreshold: 0,
        imageBuffer: true,
        imageDataUrl: false,
      });

      for (const page of imageResult.pages || []) {
        for (const image of page.images || []) {
          if (!image.data) continue;

          const pageText = await runOCR(Buffer.from(image.data));

          if (pageText.trim()) {
            ocrText += `\n${pageText}`;
          }
        }
      }
    } catch (imageError) {
      console.error("Embedded image extraction failed:", imageError);
    }

    if (!ocrText.trim()) {
      try {
        const screenshotResult = await parser.getScreenshot({
          first: 3,
          desiredWidth: 3000,
          imageBuffer: true,
          imageDataUrl: false,
        });

        for (const page of screenshotResult.pages || []) {
          if (!page.data) continue;

          const pageText = await runOCR(Buffer.from(page.data));

          if (pageText.trim()) {
            ocrText += `\n${pageText}`;
          }
        }
      } catch (screenshotError) {
        console.error("PDF screenshot OCR failed:", screenshotError);
      }
    }

    return ocrText.trim();
  } finally {
    await parser.destroy();
  }
}

/* ======================================================
   EXTRACT AADHAAR NUMBER
   ====================================================== */

export function extractAadhaar(text: string): string | null {
  const normalized = text
    .replace(/\r/g, "\n")
    .replace(/[^\S\r\n]+/g, " ")
    .trim();

  const standardMatches = normalized.match(
    /\b\d{4}\s*[-]?\s*\d{4}\s*[-]?\s*\d{4}\b/g
  );

  if (standardMatches) {
    for (const match of standardMatches) {
      const digits = match.replace(/\D/g, "");

      if (digits.length === 12) {
        return digits;
      }
    }
  }

  const lines = normalized.split("\n");

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (/aadhaar|aadhar|uidai|unique identification/i.test(line)) {
      const nearbyText = lines
        .slice(Math.max(0, i - 2), Math.min(lines.length, i + 4))
        .join(" ");

      const nearbyMatch = nearbyText.match(
        /\b\d{4}\s*[-]?\s*\d{4}\s*[-]?\s*\d{4}\b/
      );

      if (nearbyMatch) {
        const digits = nearbyMatch[0].replace(/\D/g, "");

        if (digits.length === 12) {
          return digits;
        }
      }
    }
  }

  const groups = normalized.match(/\b\d{4}\b/g) || [];

  for (let i = 0; i < groups.length - 2; i++) {
    const candidate = groups[i] + groups[i + 1] + groups[i + 2];

    if (
      candidate.startsWith("0101") ||
      candidate.startsWith("0102") ||
      candidate.startsWith("0103") ||
      candidate.startsWith("011")
    ) {
      continue;
    }

    if (candidate.length === 12) {
      return candidate;
    }
  }

  return null;
}

/* ======================================================
   EXTRACT PAN NUMBER
   ====================================================== */

export function extractPAN(text: string): string | null {
  const normalized = text.toUpperCase().replace(/\r/g, "\n");

  const contextMatch = normalized.match(
    /(?:PAN|PERMANENT ACCOUNT NUMBER)[\s:#-]*([A-Z]{5}[\s-]?\d{4}[\s-]?[A-Z])/i
  );

  if (contextMatch?.[1]) {
    const pan = contextMatch[1].replace(/[^A-Z0-9]/gi, "").toUpperCase();

    if (/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) {
      return pan;
    }
  }

  const matches = normalized.match(/\b[A-Z]{5}[\s-]?\d{4}[\s-]?[A-Z]\b/g);

  if (matches) {
    for (const value of matches) {
      const pan = value.replace(/[^A-Z0-9]/gi, "").toUpperCase();

      if (/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) {
        return pan;
      }
    }
  }

  return null;
}

/* ======================================================
   EXTRACT PASSPORT NUMBER
   ====================================================== */

export function extractPassport(text: string): string | null {
  const normalized = text
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .toUpperCase()
    .trim();

  const contextMatch = normalized.match(
    /(?:PASSPORT|PASSPORT NO|PASSPORT NUMBER|DOCUMENT NO)[\s:#-]*([A-Z]\d{7})/i
  );

  if (contextMatch?.[1]) {
    const passport = contextMatch[1].replace(/[\s-]/g, "").toUpperCase();

    if (/^[A-Z]\d{7}$/.test(passport)) {
      return passport;
    }
  }

  const matches = normalized.match(/\b[A-Z]\d{7}\b/g);

  if (matches) {
    for (const match of matches) {
      const passport = match.replace(/[\s-]/g, "").toUpperCase();

      if (/^[A-Z]\d{7}$/.test(passport)) {
        return passport;
      }
    }
  }

  return null;
}

/* ======================================================
   EXTRACT NUMBER BASED ON DOCUMENT TYPE
   ====================================================== */

export function extractDocumentNumber(
  documentType: string,
  text: string
): string | null {
  switch (documentType) {
    case "Aadhar Card":
      return extractAadhaar(text);

    case "PAN Card":
      return extractPAN(text);

    case "Passport":
      return extractPassport(text);

    default:
      return null;
  }
}

/* ======================================================
   EXTRACT BANK DETAILS
   ====================================================== */

export function extractIFSC(text: string): string | null {
  const match = text.toUpperCase().match(/\b[A-Z]{4}0[A-Z0-9]{6}\b/);

  return match?.[0] ?? null;
}

export function extractBankAccountNumber(text: string): string | null {
  const normalized = text.replace(/\r/g, "\n").replace(/[ \t]+/g, " ");

  const patterns = [
    /(?:ACCOUNT|A\/C|ACCT)\s*(?:NO\.?|NUMBER|#)\s*[:.-]?\s*([0-9][0-9 -]{7,24}[0-9])/i,
    /(?:ACCOUNT NUMBER|ACCOUNT NO|A\/C NO)\s*[:.-]?\s*([0-9][0-9 -]{7,24}[0-9])/i,
  ];

  for (const pattern of patterns) {
    const match = normalized.match(pattern);

    if (match?.[1]) {
      const digits = match[1].replace(/\D/g, "");

      if (/^\d{9,18}$/.test(digits)) {
        return digits;
      }
    }
  }

  return null;
}

export function extractBankName(text: string): string | null {
  const normalized = text.toUpperCase().replace(/\s+/g, " ");

  const knownBanks = [
    "STATE BANK OF INDIA",
    "HDFC BANK",
    "ICICI BANK",
    "AXIS BANK",
    "KOTAK MAHINDRA BANK",
    "PUNJAB NATIONAL BANK",
    "BANK OF BARODA",
    "CANARA BANK",
    "UNION BANK OF INDIA",
    "INDIAN BANK",
    "BANK OF INDIA",
    "INDUSIND BANK",
    "IDFC FIRST BANK",
    "YES BANK",
    "FEDERAL BANK",
    "BANK OF MAHARASHTRA",
    "CENTRAL BANK OF INDIA",
    "INDIAN OVERSEAS BANK",
    "UCO BANK",
    "BANDHAN BANK",
    "KARNATAKA BANK",
    "CITY UNION BANK",
    "SOUTH INDIAN BANK",
    "RBL BANK",
    "TAMILNAD MERCANTILE BANK",
    "JAMMU AND KASHMIR BANK",
    "UNITY BANK",
    "SUNRISE BANK",
    "GLOBAL TRUST BANK",
  ];

  return knownBanks.find((bank) => normalized.includes(bank)) ?? null;
}

export function validateBankPassbook(text: string): boolean {
  const normalized = text.toUpperCase().replace(/\s+/g, " ");

  const hasBankIndicator =
    /\bBANK\b|\bPASSBOOK\b|\bSAVINGS ACCOUNT\b|\bCURRENT ACCOUNT\b/.test(
      normalized
    );

  const hasRecognizedBank = !!extractBankName(normalized);
  const hasIFSC = !!extractIFSC(normalized);
  const hasAccountNumber = !!extractBankAccountNumber(text);

  const hasAccountLabel =
    /ACCOUNT\s*(?:NO\.?|NUMBER|#)|A\/C\s*(?:NO\.?|NUMBER|#)|ACCT\s*(?:NO\.?|NUMBER|#)/i.test(
      normalized
    );

  return (
    hasBankIndicator &&
    hasRecognizedBank &&
    hasIFSC &&
    hasAccountNumber &&
    hasAccountLabel
  );
}

/* ======================================================
   DOCUMENT TYPE VALIDATION
   ====================================================== */

export function validateDocumentType(
  documentType: string,
  text: string
): boolean {
  const normalized = text
    .toUpperCase()
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();

  if (!normalized) {
    return false;
  }

  const containsAny = (keywords: string[]): boolean =>
    keywords.some((keyword) => normalized.includes(keyword));

  const hasKeywordGroups = (
    groups: string[][],
    minimumGroups: number
  ): boolean => {
    let matchedGroups = 0;

    for (const group of groups) {
      if (containsAny(group)) {
        matchedGroups++;
      }
    }

    return matchedGroups >= minimumGroups;
  };

  switch (documentType) {
    case "Aadhar Card": {
      const aadhaarNumber = extractAadhaar(normalized);

      const aadhaarGroups = [
        ["AADHAAR", "AADHAR", "UIDAI", "UNIQUE IDENTIFICATION"],
        ["GOVERNMENT OF INDIA"],
        ["DATE OF BIRTH", "DOB", "YEAR OF BIRTH"],
        ["MALE", "FEMALE", "TRANSGENDER"],
      ];

      const matched = aadhaarGroups.filter((group) => containsAny(group));

      return !!aadhaarNumber && matched.length >= 2;
    }

    case "PAN Card": {
      const panNumber = extractPAN(normalized);

      const panGroups = [
        ["PERMANENT ACCOUNT NUMBER", "PAN"],
        ["INCOME TAX DEPARTMENT", "INCOME TAX"],
        ["GOVERNMENT OF INDIA", "GOVT OF INDIA"],
        ["NAME", "FATHER", "FATHER'S NAME"],
        ["DATE OF BIRTH", "DOB"],
      ];

      const matched = panGroups.filter((group) => containsAny(group));

      return !!panNumber && matched.length >= 2;
    }

    case "Passport": {
      const passportNumber = extractPassport(normalized);

      const passportGroups = [
        ["PASSPORT"],
        ["REPUBLIC OF INDIA"],
        ["SURNAME", "GIVEN NAME"],
        ["NATIONALITY", "INDIAN"],
        ["DATE OF BIRTH", "DATE OF ISSUE", "DATE OF EXPIRY"],
        ["PLACE OF BIRTH", "PLACE OF ISSUE"],
      ];

      const matched = passportGroups.filter((group) => containsAny(group));

      return !!passportNumber && matched.length >= 3;
    }

    case "Resume": {
      const resumeGroups = [
        ["RESUME", "CURRICULUM VITAE", "CV"],
        ["CAREER OBJECTIVE", "OBJECTIVE", "PROFESSIONAL SUMMARY", "SUMMARY"],
        ["WORK EXPERIENCE", "PROFESSIONAL EXPERIENCE", "EMPLOYMENT HISTORY", "EXPERIENCE"],
        ["EDUCATION", "EDUCATIONAL QUALIFICATION", "ACADEMIC QUALIFICATION"],
        ["SKILLS", "TECHNICAL SKILLS", "CORE SKILLS"],
        ["PROJECTS", "PROJECT EXPERIENCE"],
        ["CERTIFICATIONS", "CERTIFICATION"],
      ];

      return hasKeywordGroups(resumeGroups, 4);
    }

    case "10th Certificate": {
      const tenthGroups = [
        ["SECONDARY SCHOOL CERTIFICATE", "SECONDARY SCHOOL", "SECONDARY EDUCATION", "SSC"],
        ["10TH CLASS", "10TH STANDARD", "TENTH CLASS", "TENTH STANDARD", "CLASS X", "STANDARD X", "X STANDARD"],
        ["MATRICULATION", "HIGH SCHOOL CERTIFICATE"],
        ["BOARD OF SECONDARY EDUCATION", "BOARD OF EDUCATION", "SECONDARY EDUCATION BOARD"],
        ["MARKS", "MARKS OBTAINED", "MARKSHEET", "MARK SHEET", "GRADE", "PERCENTAGE"],
        ["CERTIFICATE", "CERTIFIED"],
      ];

      return hasKeywordGroups(tenthGroups, 3);
    }

    case "12th Certificate": {
      const twelfthGroups = [
        ["HIGHER SECONDARY CERTIFICATE", "HIGHER SECONDARY", "HIGHER SECONDARY EDUCATION", "HSC"],
        ["12TH CLASS", "12TH STANDARD", "TWELFTH CLASS", "TWELFTH STANDARD", "CLASS XII", "STANDARD XII", "XII STANDARD"],
        ["INTERMEDIATE", "SENIOR SECONDARY", "SENIOR SECONDARY CERTIFICATE"],
        ["BOARD OF INTERMEDIATE EDUCATION", "BOARD OF SECONDARY EDUCATION", "BOARD OF EDUCATION"],
        ["MARKS", "MARKS OBTAINED", "MARKSHEET", "MARK SHEET", "GRADE", "PERCENTAGE"],
        ["CERTIFICATE", "CERTIFIED"],
      ];

      return hasKeywordGroups(twelfthGroups, 3);
    }

    case "Bank Passbook": {
      return validateBankPassbook(normalized);
    }

    case "Graduation Certificate": {
      const graduationGroups = [
        ["BACHELOR", "BACHELOR OF TECHNOLOGY", "BACHELOR OF ENGINEERING", "BACHELOR OF SCIENCE", "BACHELOR OF COMMERCE", "BACHELOR OF ARTS", "BACHELOR OF COMPUTER APPLICATIONS", "BACHELOR OF BUSINESS ADMINISTRATION", "B.TECH", "B.E.", "B.SC", "B.COM", "B.A.", "BCA", "BBA"],
        ["DEGREE", "GRADUATION", "UNDERGRADUATE"],
        ["UNIVERSITY", "COLLEGE", "INSTITUTE"],
        ["DEGREE CERTIFICATE", "PROVISIONAL CERTIFICATE", "CONVOCATION", "CERTIFICATE"],
        ["AWARDED", "CONFERRED", "SUCCESSFULLY COMPLETED", "COMPLETED"],
      ];

      return hasKeywordGroups(graduationGroups, 3);
    }

    case "Post-Graduation Certificate": {
      const postGraduationGroups = [
        ["MASTER", "MASTER OF TECHNOLOGY", "MASTER OF ENGINEERING", "MASTER OF SCIENCE", "MASTER OF COMMERCE", "MASTER OF ARTS", "MASTER OF COMPUTER APPLICATIONS", "MASTER OF BUSINESS ADMINISTRATION", "M.TECH", "M.E.", "M.SC", "M.COM", "M.A.", "MCA", "MBA"],
        ["POST GRADUATION", "POSTGRADUATION", "POST-GRADUATE", "POST GRADUATE"],
        ["DEGREE", "MASTER DEGREE", "POSTGRADUATE DEGREE"],
        ["UNIVERSITY", "COLLEGE", "INSTITUTE"],
        ["DEGREE CERTIFICATE", "PROVISIONAL CERTIFICATE", "CONVOCATION", "CERTIFICATE"],
        ["AWARDED", "CONFERRED", "SUCCESSFULLY COMPLETED", "COMPLETED"],
      ];

      return hasKeywordGroups(postGraduationGroups, 3);
    }

    case "Experience Letter": {
      const experienceGroups = [
        ["EXPERIENCE LETTER", "CERTIFICATE OF EXPERIENCE", "EMPLOYMENT CERTIFICATE", "EXPERIENCE CERTIFICATE"],
        ["WORK EXPERIENCE", "EMPLOYED WITH", "WORKED WITH", "DURING HIS EMPLOYMENT", "DURING HER EMPLOYMENT", "DURING THE PERIOD OF EMPLOYMENT"],
        ["DESIGNATION", "POSITION", "ROLE", "JOB TITLE"],
        ["DATE OF JOINING", "JOINING DATE", "DATE OF COMMENCEMENT"],
        ["DATE OF RELIEVING", "RELIEVING DATE", "LAST WORKING DAY", "LAST WORKING DATE"],
        ["TENURE", "PERIOD", "YEARS", "MONTHS"],
        ["TO WHOMSOEVER IT MAY CONCERN", "TO WHOM IT MAY CONCERN"],
      ];

      return hasKeywordGroups(experienceGroups, 4);
    }

    case "Relieving Letter": {
      const relievingGroups = [
        ["RELIEVING LETTER", "RELIEVING CERTIFICATE"],
        ["RELIEVED FROM", "RELIEVED OF", "RELIEVED FROM SERVICES", "RELIEVED"],
        ["LAST WORKING DAY", "LAST WORKING DATE", "DATE OF RELIEVING", "RELIEVING DATE"],
        ["EMPLOYMENT", "EMPLOYED", "SERVICES", "TENURE"],
        ["FULL AND FINAL", "NO DUES", "HANDOVER"],
        ["DESIGNATION", "POSITION", "ROLE"],
      ];

      return hasKeywordGroups(relievingGroups, 4);
    }

    case "Offer Letter": {
      const offerGroups = [
        ["OFFER LETTER", "LETTER OF OFFER", "OFFER OF EMPLOYMENT", "EMPLOYMENT OFFER"],
        ["EMPLOYMENT", "APPOINTMENT", "EMPLOYMENT TERMS", "TERMS OF EMPLOYMENT"],
        ["JOINING DATE", "DATE OF JOINING", "START DATE"],
        ["CTC", "COMPENSATION", "SALARY", "REMUNERATION"],
        ["DESIGNATION", "POSITION", "JOB TITLE", "ROLE"],
        ["TERMS AND CONDITIONS", "TERMS & CONDITIONS", "CONDITIONS OF EMPLOYMENT"],
      ];

      return hasKeywordGroups(offerGroups, 4);
    }

    case "Other": {
      const meaningfulText = normalized.replace(/[^A-Z0-9]/g, "");

      return meaningfulText.length >= 30;
    }

    default:
      return false;
  }
}