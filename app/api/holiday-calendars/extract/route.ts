import { NextRequest, NextResponse } from "next/server";
import { PDFParse } from "pdf-parse";
import { getPath } from "pdf-parse/worker";
import { createWorker, PSM } from "tesseract.js";
import { getS3Object } from "@/lib/s3";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import path from "path";

export const runtime = "nodejs";
export const maxDuration = 60;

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

const MAX_DOWNLOAD_SIZE = 5 * 1024 * 1024;

type HolidayCandidate = {
  holiday_date: string;
  title: string;
  is_optional: boolean;
  is_working_day: boolean;
  confidence: "review";
  source_line: string;
};

async function runOCR(buffer: Buffer): Promise<string> {
  const worker = await createWorker("eng", 1, {
    workerPath: TESSERACT_WORKER_PATH,
  });

  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
    });

    const normal = await worker.recognize(buffer);

    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
    });

    const sparse = await worker.recognize(buffer);

    return [
      normal.data.text || "",
      sparse.data.text || "",
    ]
      .filter(Boolean)
      .join("\n");
  } finally {
    await worker.terminate();
  }
}

async function extractPDFText(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer });

  try {
    const result = await parser.getText();
    const text = (result.text || "")
      .replace(/--\s*\d+\s+of\s+\d+\s*--/gi, "")
      .trim();

    if (text.replace(/[^A-Za-z0-9]/g, "").length > 10) {
      return text;
    }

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
    } catch (error) {
      console.error("Embedded PDF image OCR failed:", error);
    }

    if (!ocrText.trim()) {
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
    }

    return ocrText.trim();
  } finally {
    await parser.destroy();
  }
}

function normalizeDate(
  year: number,
  month: number,
  day: number
): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function extractCandidates(
  text: string,
  calendarYear: number
): HolidayCandidate[] {
  const candidates: HolidayCandidate[] = [];
  const seen = new Set<string>();

  const monthNames =
    "January|February|March|April|May|June|July|August|September|October|November|December";

  const patterns = [
    // YYYY-MM-DD
    /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/,

    // DD-MM-YYYY or DD/MM/YYYY
    /\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/,

    // 1 January 2026
    new RegExp(
      `\\b(\\d{1,2})\\s+(${monthNames})\\s+(20\\d{2})\\b`,
      "i"
    ),

    // January 1, 2026
    new RegExp(
      `\\b(${monthNames})\\s+(\\d{1,2}),?\\s+(20\\d{2})\\b`,
      "i"
    ),
  ];

  const monthIndex = (name: string) =>
    new Date(`${name} 1, 2000`).getMonth() + 1;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+/g, " ").trim();

    if (!line || line.length > 300) continue;

    let date: string | null = null;
    let matchedText = "";

    for (let i = 0; i < patterns.length; i++) {
      const match = line.match(patterns[i]);

      if (!match) continue;

      matchedText = match[0];

      if (i === 0) {
        date = normalizeDate(
          Number(match[1]),
          Number(match[2]),
          Number(match[3])
        );
      } else if (i === 1) {
        date = normalizeDate(
          Number(match[3]),
          Number(match[2]),
          Number(match[1])
        );
      } else if (i === 2) {
        date = normalizeDate(
          Number(match[3]),
          monthIndex(match[2]),
          Number(match[1])
        );
      } else {
        date = normalizeDate(
          Number(match[3]),
          monthIndex(match[1]),
          Number(match[2])
        );
      }

      break;
    }

    if (!date || !matchedText) continue;

    if (Number(date.slice(0, 4)) !== calendarYear) continue;

    const title = line
      .replace(matchedText, "")
      .replace(/^[\s\-–—:|,]+|[\s\-–—:|,]+$/g, "")
      .trim();

    if (!title) continue;

    const key = `${date}|${title.toLowerCase()}`;

    if (seen.has(key)) continue;
    seen.add(key);

    candidates.push({
      holiday_date: date,
      title,
      is_optional: false,
      is_working_day: false,
      confidence: "review",
      source_line: line,
    });
  }

  return candidates.sort((a, b) =>
    a.holiday_date.localeCompare(b.holiday_date)
  );
}



async function getAccessToken(request: NextRequest) {
  const token = request.cookies.get("hrms_access_token")?.value;
  if (!token || !(await verifyCognitoAccessToken(token))) return null;
  return token;
}

export async function POST(request: NextRequest) {
  try {
    const accessToken = await getAccessToken(request);
    if (!accessToken) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const calendarId = String(body?.calendar_id || "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(calendarId)) {
      return NextResponse.json({ error: "A valid calendar ID is required." }, { status: 400 });
    }

    const calendarResult = await withCognitoTransaction(accessToken, async (client) => {
      const query = await client.query<{ result: { status?: number; body?: Record<string, unknown> } }>(
        "SELECT public.get_holiday_calendar_document_data($1::uuid) AS result",
        [calendarId]
      );
      return query.rows[0]?.result ?? null;
    });

    if (!calendarResult || calendarResult.status !== 200) {
      return NextResponse.json(
        calendarResult?.body ?? { error: "Could not retrieve holiday calendar." },
        { status: calendarResult?.status ?? 500 }
      );
    }

    const calendar = calendarResult.body ?? {};
    if (calendar.document_status === "imported") {
      return NextResponse.json({ error: "This calendar has already been imported." }, { status: 409 });
    }
    if (!calendar.document_file_name) {
      return NextResponse.json({ error: "Upload a holiday document before extracting." }, { status: 400 });
    }
    if (typeof calendar.document_s3_key !== "string" || !calendar.document_s3_key) {
      return NextResponse.json({ error: "This document has not yet been migrated to AWS S3." }, { status: 404 });
    }
    if (typeof calendar.calendar_year !== "number") {
      return NextResponse.json({ error: "Calendar year is missing." }, { status: 400 });
    }

    const isPdf = String(calendar.document_file_name).toLowerCase().endsWith(".pdf");
    const s3Object = await getS3Object(calendar.document_s3_key);
    if (!s3Object.Body) throw new Error("S3 returned an empty document.");

    const fileBytes = await s3Object.Body.transformToByteArray();
    if (fileBytes.byteLength > MAX_DOWNLOAD_SIZE) {
      return NextResponse.json({ error: "The uploaded document exceeds the 5 MB limit." }, { status: 413 });
    }

    const buffer = Buffer.from(fileBytes);
    const extractedText = isPdf
      ? await extractPDFText(buffer)
      : await runOCR(buffer);

    if (!extractedText.trim()) {
      return NextResponse.json(
        { error: "No readable text was found. Please upload a clearer document." },
        { status: 422 }
      );
    }

    const candidates = extractCandidates(extractedText, calendar.calendar_year);
    if (candidates.length === 0) {
      return NextResponse.json(
        {
          error: "No holiday dates could be identified. Please check the document format or upload a clearer copy.",
          extracted_text: extractedText,
        },
        { status: 422 }
      );
    }

    const saved = await withCognitoTransaction(accessToken, async (client) => {
      const query = await client.query<{ result: { status?: number; body?: Record<string, unknown> } }>(
        "SELECT public.save_holiday_calendar_extraction_data($1::uuid, $2::jsonb) AS result",
        [calendarId, JSON.stringify(candidates)]
      );
      return query.rows[0]?.result ?? null;
    });

    if (!saved || saved.status !== 200) {
      return NextResponse.json(
        saved?.body ?? { error: "Could not save extracted holiday candidates." },
        { status: saved?.status ?? 500 }
      );
    }

    return NextResponse.json({
      ...(saved.body ?? {}),
      message: "Holiday document extracted. Please review every candidate.",
      candidate_count: candidates.length,
    });
  } catch (error) {
    console.error("Holiday document extraction error:", error);
    return NextResponse.json({ error: "Failed to extract the holiday document." }, { status: 500 });
  }
}
