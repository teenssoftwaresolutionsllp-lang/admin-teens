import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";

import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { uploadToS3 } from "@/lib/s3";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx:
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function detectDocumentType(
  buffer: Buffer,
  extension: string
): boolean {
  if (extension === "pdf") {
    return (
      buffer.length >= 5 &&
      buffer.subarray(0, 5).toString("ascii") === "%PDF-"
    );
  }

  if (extension === "doc") {
    return (
      buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(
        Buffer.from([
          0xd0, 0xcf, 0x11, 0xe0,
          0xa1, 0xb1, 0x1a, 0xe1,
        ])
      )
    );
  }

  if (extension === "docx") {
    return (
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      [0x03, 0x05, 0x07].includes(buffer[2]) &&
      [0x04, 0x06, 0x08].includes(buffer[3])
    );
  }

  return false;
}

export async function POST(request: NextRequest) {
  try {
    const accessToken =
      request.cookies.get("hrms_access_token")?.value;

    if (
      !accessToken ||
      !(await verifyCognitoAccessToken(accessToken))
    ) {
      return NextResponse.json(
        { error: "Unauthorized." },
        { status: 401 }
      );
    }

    return await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query<{
          role: string | null;
        }>(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        if (!profileResult.rows[0]) {
          return NextResponse.json(
            { error: "Unable to verify permissions." },
            { status: 403 }
          );
        }

        const role = String(
          profileResult.rows[0].role || ""
        ).toLowerCase();

        if (role !== "hr" && role !== "ceo") {
          return NextResponse.json(
            {
              error: "Only HR and CEO can upload policy documents.",
            },
            { status: 403 }
          );
        }

        const formData = await request.formData();
        const file = formData.get("file");

        if (!(file instanceof File)) {
          return NextResponse.json(
            { error: "Please select a document." },
            { status: 400 }
          );
        }

        if (file.size === 0) {
          return NextResponse.json(
            { error: "The selected file is empty." },
            { status: 400 }
          );
        }

        if (file.size > MAX_FILE_SIZE) {
          return NextResponse.json(
            { error: "Maximum document size is 10 MB." },
            { status: 400 }
          );
        }

        const originalName = file.name
          .normalize("NFKC")
          .replace(/[\r\n"]/g, "_")
          .slice(0, 255);

        const extension =
          originalName.split(".").pop()?.toLowerCase() || "";

        if (!["pdf", "doc", "docx"].includes(extension)) {
          return NextResponse.json(
            {
              error: "Only PDF, DOC and DOCX files are allowed.",
            },
            { status: 400 }
          );
        }

        const expectedMime = MIME_TYPES[extension];
        const buffer = Buffer.from(await file.arrayBuffer());

        if (!detectDocumentType(buffer, extension)) {
          return NextResponse.json(
            {
              error: "The file content does not match its extension.",
            },
            { status: 400 }
          );
        }

        const s3Key =
          `policies/${actorId}/${randomUUID()}.${extension}`;

        const uploaded = await uploadToS3({
          key: s3Key,
          body: buffer,
          contentType: expectedMime,
          contentLength: buffer.length,
        });

        return NextResponse.json(
          {
            document: {
              s3_key: uploaded.key,
              document_name: originalName,
              document_content_type: expectedMime,
              document_url: null,
            },
          },
          { status: 201 }
        );
      }
    );
  } catch (error) {
    console.error("[Policy Upload] Failed:", error);

    return NextResponse.json(
      { error: "Failed to upload policy document." },
      { status: 500 }
    );
  }
}
