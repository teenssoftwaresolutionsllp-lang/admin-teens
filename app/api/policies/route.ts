import { NextRequest, NextResponse } from "next/server";
import type { PoolClient } from "pg";

import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";

const VALID_STATUSES = ["Draft", "Active", "Inactive"];
const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_CATEGORY_LENGTH = 100;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ALLOWED_DOCUMENT_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

type PolicyAction = (
  client: PoolClient,
  actorId: string
) => Promise<NextResponse>;

async function withPolicyManager(
  request: NextRequest,
  action: PolicyAction
) {
  const accessToken = request.cookies.get("hrms_access_token")?.value;

  if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401 }
    );
  }

  return withCognitoTransaction(accessToken, async (client, actorId) => {
    const profileResult = await client.query<{ role: string | null }>(
      `SELECT role
       FROM public.profiles
       WHERE id = $1
       LIMIT 1`,
      [actorId]
    );

    if (!profileResult.rows[0]) {
      return NextResponse.json(
        { error: "Unable to verify user permissions." },
        { status: 403 }
      );
    }

    const role = String(profileResult.rows[0].role || "").toLowerCase();

    if (role !== "hr" && role !== "ceo") {
      return NextResponse.json(
        { error: "Only HR and CEO can manage company policies." },
        { status: 403 }
      );
    }

    return action(client, actorId);
  });
}

function getDocumentFields(body: Record<string, unknown>) {
  const s3Key =
    typeof body.s3_key === "string" ? body.s3_key.trim() : null;

  const name =
    typeof body.document_name === "string"
      ? body.document_name.trim()
      : null;

  const contentType =
    typeof body.document_content_type === "string"
      ? body.document_content_type.trim()
      : null;

  if (s3Key && !s3Key.startsWith("policies/")) {
    throw new Error("Invalid policy document reference.");
  }

  if (name && name.length > 255) {
    throw new Error("Document filename is too long.");
  }

  if (contentType && !ALLOWED_DOCUMENT_TYPES.includes(contentType)) {
    throw new Error("Unsupported policy document type.");
  }

  return {
    s3_key: s3Key,
    document_name: name,
    document_content_type: contentType,
    document_url: null,
  };
}

function readBody(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

function getValidationError(
  body: Record<string, unknown>,
  isUpdate: boolean
): string | null {
  const title =
    typeof body.title === "string" ? body.title.trim() : "";

  const category =
    typeof body.category === "string"
      ? body.category.trim()
      : isUpdate
        ? ""
        : "General";

  const description =
    typeof body.description === "string"
      ? body.description.trim()
      : "";

  const status = body.status ?? (isUpdate ? undefined : "Draft");

  if (!title || title.length > MAX_TITLE_LENGTH) {
    return "Please provide a valid policy title.";
  }

  if (!category || category.length > MAX_CATEGORY_LENGTH) {
    return "Please provide a valid policy category.";
  }

  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return "Policy description is too long.";
  }

  if (
    typeof status !== "string" ||
    !VALID_STATUSES.includes(status)
  ) {
    return "Invalid policy status.";
  }

  return null;
}

function getDocumentValidationError(body: Record<string, unknown>) {
  try {
    getDocumentFields(body);
    return null;
  } catch (error) {
    return error instanceof Error
      ? error.message
      : "Invalid document details.";
  }
}

export async function GET(request: NextRequest) {
  try {
    return await withPolicyManager(request, async (client) => {
      const result = await client.query(
        `SELECT *
         FROM public.policies
         ORDER BY created_at DESC`
      );

      return NextResponse.json({
        policies: result.rows,
      });
    });
  } catch (error) {
    console.error("GET policies error:", error);
    return NextResponse.json(
      { error: "Failed to fetch policies." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    return await withPolicyManager(request, async (client, actorId) => {
      const body = readBody(await request.json());

      if (!body) {
        return NextResponse.json(
          { error: "Invalid request body." },
          { status: 400 }
        );
      }

      const validationError = getValidationError(body, false);

      if (validationError) {
        return NextResponse.json(
          { error: validationError },
          { status: 400 }
        );
      }

      const documentError = getDocumentValidationError(body);

      if (documentError) {
        return NextResponse.json(
          { error: documentError },
          { status: 400 }
        );
      }

      const title = (body.title as string).trim();
      const category =
        typeof body.category === "string" && body.category.trim()
          ? body.category.trim()
          : "General";
      const description =
        typeof body.description === "string"
          ? body.description.trim()
          : "";
      const effectiveDate =
        typeof body.effective_date === "string" && body.effective_date
          ? body.effective_date
          : null;
      const status = body.status ?? "Draft";
      const documentFields = getDocumentFields(body);

      const result = await client.query(
        `INSERT INTO public.policies (
           title,
           category,
           description,
           effective_date,
           status,
           created_by,
           s3_key,
           document_name,
           document_content_type,
           document_url
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          title,
          category,
          description || null,
          effectiveDate,
          status,
          actorId,
          documentFields.s3_key,
          documentFields.document_name,
          documentFields.document_content_type,
          null,
        ]
      );

      return NextResponse.json(
        { policy: result.rows[0] },
        { status: 201 }
      );
    });
  } catch (error) {
    console.error("POST policies error:", error);
    return NextResponse.json(
      { error: "Failed to create policy." },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    return await withPolicyManager(request, async (client) => {
      const body = readBody(await request.json());

      if (!body) {
        return NextResponse.json(
          { error: "Invalid request body." },
          { status: 400 }
        );
      }

      const id = body.id;

      if (typeof id !== "string" || !UUID_REGEX.test(id)) {
        return NextResponse.json(
          { error: "A valid policy ID is required." },
          { status: 400 }
        );
      }

      const validationError = getValidationError(body, true);

      if (validationError) {
        return NextResponse.json(
          { error: validationError },
          { status: 400 }
        );
      }

      const documentError = getDocumentValidationError(body);

      if (documentError) {
        return NextResponse.json(
          { error: documentError },
          { status: 400 }
        );
      }

      const documentFields = getDocumentFields(body);

      const result = await client.query(
        `UPDATE public.policies
         SET title = $1,
             category = $2,
             description = $3,
             effective_date = $4,
             status = $5,
             s3_key = $6,
             document_name = $7,
             document_content_type = $8,
             document_url = $9,
             updated_at = NOW()
         WHERE id = $10
         RETURNING *`,
        [
          (body.title as string).trim(),
          (body.category as string).trim(),
          typeof body.description === "string"
            ? body.description.trim() || null
            : null,
          typeof body.effective_date === "string" && body.effective_date
            ? body.effective_date
            : null,
          body.status,
          documentFields.s3_key,
          documentFields.document_name,
          documentFields.document_content_type,
          null,
          id,
        ]
      );

      if (result.rowCount === 0) {
        return NextResponse.json(
          { error: "Policy not found." },
          { status: 404 }
        );
      }

      return NextResponse.json({ policy: result.rows[0] });
    });
  } catch (error) {
    console.error("PUT policies error:", error);
    return NextResponse.json(
      { error: "Failed to update policy." },
      { status: 500 }
    );
  }
}

// Archive a policy without deleting its history.
export async function PATCH(request: NextRequest) {
  try {
    return await withPolicyManager(request, async (client) => {
      const body = readBody(await request.json());
      const id = body?.id;

      if (typeof id !== "string" || !UUID_REGEX.test(id)) {
        return NextResponse.json(
          { error: "A valid policy ID is required." },
          { status: 400 }
        );
      }

      const result = await client.query(
        `UPDATE public.policies
         SET status = 'Inactive',
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [id]
      );

      if (result.rowCount === 0) {
        return NextResponse.json(
          { error: "Policy not found." },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        policy: result.rows[0],
      });
    });
  } catch (error) {
    console.error("PATCH policies error:", error);
    return NextResponse.json(
      { error: "Failed to archive policy." },
      { status: 500 }
    );
  }
}

// Backward compatibility: DELETE archives instead of deleting.
export async function DELETE(request: NextRequest) {
  try {
    return await withPolicyManager(request, async (client) => {
      const id = request.nextUrl.searchParams.get("id");

      if (!id || !UUID_REGEX.test(id)) {
        return NextResponse.json(
          { error: "A valid policy ID is required." },
          { status: 400 }
        );
      }

      const result = await client.query(
        `UPDATE public.policies
         SET status = 'Inactive',
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [id]
      );

      if (result.rowCount === 0) {
        return NextResponse.json(
          { error: "Policy not found." },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        policy: result.rows[0],
      });
    });
  } catch (error) {
    console.error("DELETE policies error:", error);
    return NextResponse.json(
      { error: "Failed to archive policy." },
      { status: 500 }
    );
  }
}
