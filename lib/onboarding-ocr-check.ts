// Save as lib/onboarding-ocr-check.ts
// Server-only. Connects lib/document-ocr.ts to the documents upload route.
import { createHmac } from "node:crypto";
import {
  runOCR,
  extractTextFromPDF,
  validateDocumentType,
  extractDocumentNumber,
  extractBankAccountNumber,
} from "@/lib/document-ocr";

export type OcrStatus = "verified" | "needs_review" | "rejected";

export type OcrOutcome = {
  status: OcrStatus;
  reason?: string;
  /** HMAC of the number found on the document. Never the number itself. */
  numberHash?: string;
  /** true/false when both a typed and an extracted number exist, otherwise null. */
  numberMatch: boolean | null;
};

/**
 * Form document key -> document-ocr.ts type name.
 * hard = a readable but wrong document is rejected outright.
 * Anything not listed (photo, payslips, Form 16, diploma...) skips OCR and goes to HR.
 */
const OCR_RULES: Record<string, { ocrType: string; hard: boolean }> = {
  aadhaar_card: { ocrType: "Aadhar Card", hard: true },
  pan_card: { ocrType: "PAN Card", hard: true },
  passport: { ocrType: "Passport", hard: true },
  bank_account_proof: { ocrType: "Bank Passbook", hard: false },
  education_10th: { ocrType: "10th Certificate", hard: false },
  education_12th: { ocrType: "12th Certificate", hard: false },
  education_graduation: { ocrType: "Graduation Certificate", hard: false },
  education_post_graduation: { ocrType: "Post-Graduation Certificate", hard: false },
  experience_document: { ocrType: "Experience Letter", hard: false },
  relieving_letter: { ocrType: "Relieving Letter", hard: false },
  previous_joining_letter: { ocrType: "Offer Letter", hard: false },
};

const OCR_TIMEOUT_MS = 45_000;
const MAX_CONCURRENT_OCR = 2;
let activeJobs = 0;

let pepperWarned = false;

function hmac(value: string): string | undefined {
  const pepper = process.env.ONBOARDING_OCR_PEPPER;

  if (!pepper) {
    if (!pepperWarned) {
      console.error("[OCR] ONBOARDING_OCR_PEPPER is not set. Number hashes are skipped.");
      pepperWarned = true;
    }
    return undefined;
  }

  return createHmac("sha256", pepper).update(value).digest("hex");
}

function normalizeNumber(documentType: string, value: string): string {
  const cleaned = value.replace(/[\s-]/g, "").toUpperCase();

  // Aadhaar and bank account numbers are digits only.
  if (documentType === "aadhaar_card" || documentType === "bank_account_proof") {
    return cleaned.replace(/\D/g, "");
  }

  return cleaned;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("OCR timeout")), ms);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

export async function checkDocument(
  documentType: string,
  buffer: Buffer,
  mimeType: string,
  enteredNumber?: string
): Promise<OcrOutcome> {
  const rule = OCR_RULES[documentType];

  // No OCR rule: HR reviews it manually.
  if (!rule) return { status: "needs_review", numberMatch: null };

  if (activeJobs >= MAX_CONCURRENT_OCR) {
    return {
      status: "needs_review",
      reason: "Automatic verification was busy, so HR will verify this document.",
      numberMatch: null,
    };
  }

  activeJobs++;

  let text = "";

  try {
    text = await withTimeout(
      mimeType === "application/pdf"
        ? extractTextFromPDF(buffer)
        : runOCR(buffer),
      OCR_TIMEOUT_MS
    );
  } catch (error) {
    // Password-protected e-Aadhaar PDFs and corrupt files land here.
    console.error("[OCR] Could not read document:", (error as Error)?.message);

    return {
      status: "needs_review",
      reason:
        "We could not read this file automatically. If it is password-protected, please upload an unlocked copy.",
      numberMatch: null,
    };
  } finally {
    activeJobs--;
  }

  const readable = text.replace(/[^A-Za-z0-9]/g, "").length >= 40;

  if (!readable) {
    return {
      status: "needs_review",
      reason: "The document text was not clear enough to verify. HR will check it manually.",
      numberMatch: null,
    };
  }

  if (!validateDocumentType(rule.ocrType, text)) {
    return rule.hard
      ? {
          status: "rejected",
          reason: `This does not look like a valid ${rule.ocrType}. Please upload a clear, complete copy of the correct document.`,
          numberMatch: null,
        }
      : {
          status: "needs_review",
          reason: "The document type could not be confirmed automatically. HR will check it.",
          numberMatch: null,
        };
  }

  const extractedRaw =
    documentType === "bank_account_proof"
      ? extractBankAccountNumber(text)
      : extractDocumentNumber(rule.ocrType, text);

  const extracted = extractedRaw ? normalizeNumber(documentType, extractedRaw) : null;
  const entered = enteredNumber ? normalizeNumber(documentType, enteredNumber) : "";

  if (extracted && entered) {
    const same = extracted === entered;

    return {
      status: same ? "verified" : "needs_review",
      numberMatch: same,
      numberHash: hmac(extracted),
      reason: same
        ? undefined
        : "The number on the document does not match the number you entered. Please check both.",
    };
  }

  return {
    status: "verified",
    numberMatch: null,
    numberHash: extracted ? hmac(extracted) : undefined,
  };
}