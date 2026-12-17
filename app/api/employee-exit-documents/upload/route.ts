import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { uploadToS3 } from "@/lib/s3";

export const runtime = "nodejs";

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const ALLOWED_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

type EmployeeUploadRow = {
  id: string;
  user_id: string | null;
  status: string | null;
};

export async function POST(request: NextRequest) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken) {
    return NextResponse.json(
      { error: "Unauthorized. Please sign in again." },
      { status: 401 }
    );
  }

  try {
    const formData = await request.formData();

    const employeeId = formData.get("employee_id");
    const purpose = formData.get("purpose");
    const file = formData.get("file");

    if (
      typeof employeeId !== "string" ||
      !employeeId.trim() ||
      typeof purpose !== "string" ||
      !["resignation", "termination"].includes(purpose) ||
      !file ||
      typeof file === "string"
    ) {
      return NextResponse.json(
        { error: "Employee, upload purpose, and document are required." },
        { status: 400 }
      );
    }

    if (file.size === 0 || file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "Document must be between 1 byte and 5 MB." },
        { status: 400 }
      );
    }

    const extension = file.name.split(".").pop()?.toLowerCase();

    if (
      !extension ||
      !Object.prototype.hasOwnProperty.call(ALLOWED_TYPES, extension) ||
      file.type !== ALLOWED_TYPES[extension]
    ) {
      return NextResponse.json(
        { error: "Only PDF, JPG, JPEG, and PNG documents are allowed." },
        { status: 400 }
      );
    }

    // Verify the user's role and target employee using Cognito identity + RDS.
    const authorization = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query<{ role: string | null }>(
          `SELECT role
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId]
        );

        const profile = profileResult.rows[0];

        if (!profile) {
          return {
            error: "Unable to verify your account permissions.",
            status: 403,
          };
        }

        const role = String(profile.role || "").toLowerCase();
        const isHRorCEO = role === "hr" || role === "ceo";

        const employeeResult = await client.query<EmployeeUploadRow>(
          `SELECT id, user_id, status
           FROM public.employees
           WHERE id = $1
           LIMIT 1`,
          [employeeId]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return {
            error: "Employee not found.",
            status: 404,
          };
        }

        if (purpose === "resignation") {
          // Employees may upload resignation documents only for themselves.
          if (
            employee.user_id !== actorId ||
            employee.status !== "active"
          ) {
            return {
              error:
                "You are not authorized to upload this resignation document.",
              status: 403,
            };
          }
        } else if (!isHRorCEO) {
          // Termination and layoff documents are restricted to HR and CEO.
          return {
            error: "Only HR or CEO can upload termination documents.",
            status: 403,
          };
        }

        return { employee };
      }
    );

    if ("error" in authorization) {
      return NextResponse.json(
        { error: authorization.error },
        { status: authorization.status }
      );
    }

    // Upload to the existing private S3 bucket after authorization succeeds.
    const key =
      `employee-exit-documents/${authorization.employee.id}/` +
      `${randomUUID()}.${extension}`;

    await uploadToS3({
      key,
      body: Buffer.from(await file.arrayBuffer()),
      contentType: ALLOWED_TYPES[extension],
      contentLength: file.size,
    });

    // Preserve the response contract used by both frontend components.
    return NextResponse.json({
      path: key,
      name: file.name,
    });
  } catch (error) {
    console.error("Employee exit document upload failed:", error);

    const message = error instanceof Error ? error.message : "";

    if (message.startsWith("Unauthorized:")) {
      return NextResponse.json(
        { error: "Unauthorized. Please sign in again." },
        { status: 401 }
      );
    }

    if (message.includes("profile identity could not be resolved")) {
      return NextResponse.json(
        { error: "Unable to verify your account permissions." },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { error: "Unable to upload the document. Please try again." },
      { status: 500 }
    );
  }
}
