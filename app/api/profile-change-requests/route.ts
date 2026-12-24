import { NextRequest, NextResponse } from 'next/server';
import { withCognitoTransaction } from '@/lib/cognito-identity';

export const dynamic = 'force-dynamic';

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

function getAccessToken(request: NextRequest) {
  return request.cookies.get('hrms_access_token')?.value;
}

function errorStatus(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : '';
  if (code === '42501') return 403;
  if (code === '22023' || code === '22P02') return 400;
  if (code === '23505') return 409;
  if (/unauthorized|authentication required|invalid token|token expired/i.test(message)) return 401;
  if (/not authorized|permission denied|42501/i.test(message)) return 403;
  if (/not found/i.test(message)) return 404;
  if (/already linked|no longer pending|23505/i.test(message)) return 409;
  if (/invalid|must be|supporting document|required|22023/i.test(message)) return 400;
  return 500;
}

const SENSITIVE_DOCUMENT_TYPES = [
  'aadhar card',
  'aadhaar card',
  'pan card',
  'passport',
  'bank passbook',
];

const SENSITIVE_PROFILE_FIELDS = [
  'bank_name',
  'bank_account_number',
  'ifsc_code',
  'aadhar_number',
  'aadhaar_number',
  'pan_number',
  'passport_number',
];

const CERTIFICATION_DOCUMENT_TYPE =
  'professional certification';

const CERTIFICATION_TEXT_FIELDS = [
  'professional_certification_name',
  'professional_certification_organization',
  'professional_certification_credential_id',
];

const CERTIFICATION_DATE_FIELDS = [
  'professional_certification_issue_date',
  'professional_certification_expiry_date',
];

// Qualification Details fields stored inside JSONB.
const EDUCATION_FIELDS: string[] = [
  'education_10th_institution',
  'education_10th_board',
  'education_10th_year',
  'education_10th_result_type',
  'education_10th_result',

  'education_12th_institution',
  'education_12th_board',
  'education_12th_year',
  'education_12th_result_type',
  'education_12th_result',

  'education_graduation_institution',
  'education_graduation_board',
  'education_graduation_year',
  'education_graduation_result_type',
  'education_graduation_result',

  'education_post_graduation_institution',
  'education_post_graduation_board',
  'education_post_graduation_year',
  'education_post_graduation_result_type',
  'education_post_graduation_result',

  'education_diploma_institution',
  'education_diploma_board',
  'education_diploma_year',
  'education_diploma_result_type',
  'education_diploma_result',
];

// These fields are updated directly.
// They do not require HR approval.
const DIRECT_UPDATE_FIELDS = [
  ...CERTIFICATION_TEXT_FIELDS,
  ...CERTIFICATION_DATE_FIELDS,
  'technical_skills',
  'educational_details',
];

// ======================================================
// DATE VALIDATION
// ======================================================

function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}



// GET: HR and CEO only. Authorization is enforced inside the SECURITY DEFINER function.
export async function GET(request: NextRequest) {
  const token = getAccessToken(request);
  if (!token) return json({ error: 'Unauthorized' }, 401);

  try {
    const requests = await withCognitoTransaction(token, async (client) => {
      const result = await client.query<{ result: unknown }>(
        'SELECT public.get_profile_change_requests_data() AS result'
      );
      return result.rows[0]?.result ?? [];
    });
    return json(requests);
  } catch (error: unknown) {
    console.error('GET profile change requests error:', error);
    return json({
      error: error instanceof Error ? error.message : 'Unable to load profile change requests.',
    }, errorStatus(error));
  }
}

// POST: employee submission. Validation is retained from the original Supabase route;
// the SQL function repeats ownership/document checks and commits all database changes atomically.
export async function POST(request: NextRequest) {
  const token = getAccessToken(request);
  if (!token) return json({ error: 'Unauthorized' }, 401);

  try {
    const body = await request.json();
    const {
      employeeId, requestedChanges, previousValues,
      sensitiveDocumentIds = {}, certificationDocumentId,
    } = body ?? {};

    if (!employeeId || !requestedChanges || typeof requestedChanges !== 'object' || Array.isArray(requestedChanges)) {
      return json({ error: 'Missing or invalid employeeId or requestedChanges.' }, 400);
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(employeeId))) {
      return json({ error: 'Invalid employeeId.' }, 400);
    }
    if (!sensitiveDocumentIds || typeof sensitiveDocumentIds !== 'object' || Array.isArray(sensitiveDocumentIds)) {
      return json({ error: 'Invalid sensitiveDocumentIds.' }, 400);
    }
    if (Object.keys(requestedChanges).length === 0) {
      return json({ error: 'No profile changes were submitted.' }, 400);
    }
    if (previousValues != null && (typeof previousValues !== 'object' || Array.isArray(previousValues))) {
      return json({ error: 'Invalid previousValues.' }, 400);
    }

    // Keep original validation and normalization behavior.
    if (Object.prototype.hasOwnProperty.call(requestedChanges, 'educational_details')) {
      const education = requestedChanges.educational_details;
      if (!education || typeof education !== 'object' || Array.isArray(education)) {
        return json({ error: 'Invalid qualification details.' }, 400);
      }
      const invalidFields = Object.keys(education).filter((field) => !EDUCATION_FIELDS.includes(field));
      if (invalidFields.length) return json({ error: `Invalid qualification field: ${invalidFields[0]}` }, 400);
      const cleaned: Record<string, string> = {};
      for (const field of EDUCATION_FIELDS) {
        const value = education[field];
        if (value !== undefined && value !== null && typeof value !== 'string' && typeof value !== 'number') {
          return json({ error: `Invalid qualification field: ${field}` }, 400);
        }
        cleaned[field] = value == null ? '' : String(value).trim();
      }
      requestedChanges.educational_details = cleaned;
    }

    for (const field of CERTIFICATION_TEXT_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(requestedChanges, field)) {
        const value = requestedChanges[field];
        if (typeof value !== 'string') return json({ error: `${field.replaceAll('_', ' ')} must be text.` }, 400);
        requestedChanges[field] = value.trim();
      }
    }

    for (const field of CERTIFICATION_DATE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(requestedChanges, field)) {
        const value = requestedChanges[field];
        if (value === null || value === '') {
          requestedChanges[field] = null;
        } else if (typeof value !== 'string' || !isValidDateOnly(value.trim())) {
          return json({ error: `${field.replaceAll('_', ' ')} must be a valid date.` }, 400);
        } else {
          requestedChanges[field] = value.trim();
        }
      }
    }

    if (Object.prototype.hasOwnProperty.call(requestedChanges, 'technical_skills')) {
      const skills = requestedChanges.technical_skills;
      if (!Array.isArray(skills) || skills.some((skill: unknown) => typeof skill !== 'string')) {
        return json({ error: 'Technical skills must be an array of text values.' }, 400);
      }
      requestedChanges.technical_skills = [...new Set(
        skills.map((skill: string) => skill.trim()).filter(Boolean)
      )];
    }

    const directChanges: Record<string, unknown> = {};
    const approvalChanges: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(requestedChanges)) {
      if (DIRECT_UPDATE_FIELDS.includes(field)) directChanges[field] = value;
      else approvalChanges[field] = value;
    }

    const hasDirectChanges = Object.keys(directChanges).length > 0;
    const hasApprovalChanges = Object.keys(approvalChanges).length > 0;
    const hasSensitiveChanges = Object.keys(approvalChanges).some((field) => SENSITIVE_PROFILE_FIELDS.includes(field));

    const normalizedDocuments = Object.entries(sensitiveDocumentIds).map(([type, id]) => ({
      documentType: type.trim().toLowerCase(),
      documentId: String(id ?? '').trim(),
    }));
    if (hasSensitiveChanges && normalizedDocuments.length === 0) {
      return json({ error: 'Upload the supporting identity or bank document before submitting these sensitive profile changes.' }, 400);
    }
    if (normalizedDocuments.some(({ documentType, documentId }) =>
      !SENSITIVE_DOCUMENT_TYPES.includes(documentType) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(documentId)
    )) {
      return json({ error: 'Invalid sensitive document type or ID.' }, 400);
    }

    const certificationId = String(certificationDocumentId ?? '').trim();
    if (certificationId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(certificationId)) {
      return json({ error: 'Invalid professional certification document ID.' }, 400);
    }

    const directLabels: string[] = [];
    if (Object.prototype.hasOwnProperty.call(directChanges, 'educational_details')) directLabels.push('Qualification Details');
    if (CERTIFICATION_TEXT_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(directChanges, field)) ||
        CERTIFICATION_DATE_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(directChanges, field))) {
      directLabels.push('Professional Certification');
    }
    if (Object.prototype.hasOwnProperty.call(directChanges, 'technical_skills')) directLabels.push('Technical Skills');
    const directText = directLabels.join(', ');

    const payload = await withCognitoTransaction(token, async (client) => {
      const result = await client.query<{ result: any }>(
        `SELECT public.submit_profile_change_request_data(
          $1::uuid, $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb, $6::uuid
        ) AS result`,
        [
          employeeId,
          JSON.stringify(directChanges),
          JSON.stringify(approvalChanges),
          JSON.stringify(previousValues ?? {}),
          JSON.stringify(Object.fromEntries(normalizedDocuments.map((item) => [item.documentType, item.documentId]))),
          certificationId || null,
        ]
      );
      return result.rows[0]?.result;
    });

    if (!payload?.success) return json({ error: 'Unable to submit profile changes.' }, 500);

    let message = '';
    if (hasDirectChanges && hasApprovalChanges) {
      message = `${directText} updated successfully. Other profile changes were submitted for HR approval.`;
    } else if (hasDirectChanges) {
      message = `${directText} updated successfully.`;
    } else {
      message = 'Profile change request submitted successfully.';
    }

    return json({
      success: true,
      message,
      directUpdate: payload.directUpdate ?? directChanges,
      updatedEmployee: payload.updatedEmployee ?? null,
      request: payload.request ?? null,
      certificationDocumentReceived: Boolean(certificationId),
      certificationDocumentLinkedToApproval: false,
    }, 201);
  } catch (error: unknown) {
    console.error('Profile-change request error:', error);
    return json({
      error: error instanceof Error ? error.message : 'Unable to submit profile changes.',
    }, errorStatus(error));
  }
}
