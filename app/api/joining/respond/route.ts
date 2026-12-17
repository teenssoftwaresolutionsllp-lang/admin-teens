import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type OfferAction = "accept_offer" | "decline_offer";

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function isValidAction(value: unknown): value is OfferAction {
  return value === "accept_offer" || value === "decline_offer";
}

function noStoreHeaders() {
  return {
    "Cache-Control": "no-store, no-cache, must-revalidate",
    Pragma: "no-cache",
    Expires: "0",
  };
}

function invalidLink() {
  return NextResponse.json(
    {
      valid: false,
      error: "This link is invalid, expired, or unavailable.",
    },
    {
      status: 400,
      headers: noStoreHeaders(),
    }
  );
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const token = url.searchParams.get("token") ?? "";
    const action = url.searchParams.get("action");

    if (!isValidAction(action)) return invalidLink();

    if (!/^[a-f0-9]{64}$/i.test(token)) {
      return invalidLink();
    }

    const tokenHash = hashToken(token);

    // 1. Find the exact response token.
    const tokenResult = await pool.query(
      `
        SELECT
          candidate_id,
          document_id,
          activated_at,
          expires_at,
          used_at,
          revoked_at
        FROM public.joining_action_tokens
        WHERE token_hash = $1
          AND action = $2
        LIMIT 1
      `,
      [tokenHash, action]
    );

    const tokenRecord = tokenResult.rows[0];

    // Only activated tokens linked to an exact offer document are valid.
    if (
      !tokenRecord ||
      !tokenRecord.document_id ||
      !tokenRecord.activated_at ||
      tokenRecord.used_at ||
      tokenRecord.revoked_at ||
      !tokenRecord.expires_at ||
      new Date(tokenRecord.expires_at).getTime() <= Date.now()
    ) {
      return invalidLink();
    }

    // 2. Candidate must still be awaiting an offer decision.
    const candidateResult = await pool.query(
      `
        SELECT
          id,
          first_name,
          status,
          accepted_offer_document_id
        FROM public.joining_candidates
        WHERE id = $1
        LIMIT 1
      `,
      [tokenRecord.candidate_id]
    );

    const candidate = candidateResult.rows[0];

    if (
      !candidate ||
      candidate.status !== "offer_sent" ||
      candidate.accepted_offer_document_id !== null
    ) {
      return invalidLink();
    }

    // 3. Verify the exact document belongs to this candidate.
    const documentResult = await pool.query(
      `
        SELECT id, version, sent_at, offer_snapshot
        FROM public.joining_documents
        WHERE id = $1
          AND candidate_id = $2
          AND document_type = 'offer_letter'
        LIMIT 1
      `,
      [tokenRecord.document_id, tokenRecord.candidate_id]
    );

    const offerDocument = documentResult.rows[0];

    if (
      !offerDocument ||
      !offerDocument.sent_at ||
      !offerDocument.offer_snapshot ||
      typeof offerDocument.offer_snapshot !== "object" ||
      Array.isArray(offerDocument.offer_snapshot)
    ) {
      return invalidLink();
    }

    // 4. Only the latest offer revision can be accepted or declined.
    // Include unsent revisions so an older sent offer cannot remain valid
    // when a newer revision has already been created.
    const latestOfferResult = await pool.query(
      `
        SELECT id, version
        FROM public.joining_documents
        WHERE candidate_id = $1
          AND document_type = 'offer_letter'
        ORDER BY version DESC
        LIMIT 1
      `,
      [tokenRecord.candidate_id]
    );

    const latestOffer = latestOfferResult.rows[0];

    if (
      !latestOffer ||
      latestOffer.id !== offerDocument.id ||
      Number(latestOffer.version) !== Number(offerDocument.version)
    ) {
      return invalidLink();
    }

    return NextResponse.json(
      {
        valid: true,
        firstName: candidate.first_name,
        action,
      },
      {
        headers: noStoreHeaders(),
      }
    );
  } catch (error) {
    console.error("[Offer Response] Validation failed:", error);

    return NextResponse.json(
      {
        error: "Unable to validate this offer link. Please try again.",
      },
      {
        status: 500,
        headers: noStoreHeaders(),
      }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const token = body?.token;
    const action = body?.action;

    if (!isValidAction(action)) return invalidLink();

    if (
      typeof token !== "string" ||
      !/^[a-f0-9]{64}$/i.test(token)
    ) {
      return invalidLink();
    }

    const tokenHash = hashToken(token);

    // Find the candidate before the atomic database function consumes
    // the token. The function remains responsible for authoritative
    // validation and recording the decision.
    const tokenOwnerResult = await pool.query(
      `
        SELECT candidate_id
        FROM public.joining_action_tokens
        WHERE token_hash = $1
          AND action = $2
        LIMIT 1
      `,
      [tokenHash, action]
    );

    const tokenOwner = tokenOwnerResult.rows[0];

    let candidateOwner: {
      id: string;
      first_name: string;
      last_name: string;
      created_by: string | null;
    } | null = null;

    if (tokenOwner?.candidate_id) {
      const candidateLookup = await pool.query(
        `
          SELECT id, first_name, last_name, created_by
          FROM public.joining_candidates
          WHERE id = $1
          LIMIT 1
        `,
        [tokenOwner.candidate_id]
      );

      candidateOwner = candidateLookup.rows[0] ?? null;
    }

    // The existing database function atomically validates and consumes
    // the token, checks the exact offer version, and records the decision.
    const responseResult = await pool.query(
      `
        SELECT public.respond_to_joining_offer(
          $1::text,
          $2::text
        ) AS result
      `,
      [tokenHash, action]
    );

    const data = responseResult.rows[0]?.result;

    if (!data?.success) {
      return NextResponse.json(
        {
          success: false,
          error:
            data?.message ??
            "This offer link is no longer available.",
        },
        {
          status: 409,
          headers: noStoreHeaders(),
        }
      );
    }

    // Notify the HR user who created the candidate.
    // Notification failure must not undo the recorded candidate decision.
    if (candidateOwner?.created_by) {
      const accepted = action === "accept_offer";

      const candidateName =
        `${candidateOwner.first_name} ${candidateOwner.last_name}`.trim();

      try {
        await pool.query(
          `
            INSERT INTO public.notifications (
              recipient_user_id,
              employee_id,
              title,
              message,
              type,
              is_read
            )
            VALUES ($1, NULL, $2, $3, $4, false)
          `,
          [
            candidateOwner.created_by,
            accepted
              ? "Joining Offer Accepted"
              : "Joining Offer Declined",
            `${candidateName} has ${
              accepted ? "accepted" : "declined"
            } the joining offer.`,
            "joining",
          ]
        );
      } catch (notificationError) {
        console.error(
          "[Offer Response] HR notification insert failed:",
          notificationError
        );
      }
    }

    return NextResponse.json(
      {
        success: true,
        status: data.status,
        message: data.message,
      },
      {
        headers: noStoreHeaders(),
      }
    );
  } catch (error) {
    console.error("[Offer Response] Request failed:", error);

    return NextResponse.json(
      {
        error: "Unable to process your decision. Please try again.",
      },
      {
        status: 500,
        headers: noStoreHeaders(),
      }
    );
  }
}
