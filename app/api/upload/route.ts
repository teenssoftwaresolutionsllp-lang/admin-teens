import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from 'node:crypto';
import { uploadToS3, deleteS3Object } from '@/lib/s3';
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { revalidatePath } from 'next/cache';
import { getPath } from 'pdf-parse/worker';
import { PDFParse } from 'pdf-parse';
import { createWorker, PSM } from 'tesseract.js';
import path from 'path';

export const runtime = 'nodejs';
export const maxDuration = 60;

PDFParse.setWorker(getPath());

// ======================================================
// TESSERACT WORKER
// ======================================================

const TESSERACT_WORKER_PATH = path.join(
  process.cwd(),
  'node_modules',
  'tesseract.js',
  'src',
  'worker-script',
  'node',
  'index.js'
);


// ======================================================
// CONSTANTS
// ======================================================

const HR_VERIFICATION_DOCUMENT_TYPES = [
  'Aadhar Card',
  'Aadhaar Card',
  'PAN Card',
  'Passport',
  'Bank Passbook',
];

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const ALLOWED_FILE_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/jpg',
];

const MULTIPLE_DOCUMENT_TYPES = [
  'Experience Letter',
  'Other',
];

const ID_DOCUMENT_TYPES = [
  'Aadhar Card',
  'PAN Card',
  'Passport',
];

// EXTRACT AADHAAR NUMBER
// ======================================================

function extractAadhaar(text: string): string | null {
  const normalized = text
    .replace(/\r/g, '\n')
    .replace(/[^\S\r\n]+/g, ' ')
    .trim();

  const standardMatches = normalized.match(
    /\b\d{4}\s*[-]?\s*\d{4}\s*[-]?\s*\d{4}\b/g
  );

  if (standardMatches) {
    for (const match of standardMatches) {
      const digits = match.replace(/\D/g, '');

      if (digits.length === 12) {
        return digits;
      }
    }
  }

  const lines = normalized.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (/aadhaar|aadhar|uidai|unique identification/i.test(line)) {
      const nearbyText = lines
        .slice(
          Math.max(0, i - 2),
          Math.min(lines.length, i + 4)
        )
        .join(' ');

      const nearbyMatch = nearbyText.match(
        /\b\d{4}\s*[-]?\s*\d{4}\s*[-]?\s*\d{4}\b/
      );

      if (nearbyMatch) {
        const digits = nearbyMatch[0].replace(/\D/g, '');

        if (digits.length === 12) {
          return digits;
        }
      }
    }
  }

  const groups = normalized.match(/\b\d{4}\b/g) || [];

  for (let i = 0; i < groups.length - 2; i++) {
    const candidate =
      groups[i] +
      groups[i + 1] +
      groups[i + 2];

    if (
      candidate.startsWith('0101') ||
      candidate.startsWith('0102') ||
      candidate.startsWith('0103') ||
      candidate.startsWith('011')
    ) {
      continue;
    }

    if (candidate.length === 12) {
      return candidate;
    }
  }

  console.log('NO RELIABLE AADHAAR NUMBER FOUND');

  return null;
}

// ======================================================
// EXTRACT PAN NUMBER
// ======================================================

function extractPAN(text: string): string | null {
  const normalized = text
    .toUpperCase()
    .replace(/\r/g, '\n');

  const contextMatch = normalized.match(
    /(?:PAN|PERMANENT ACCOUNT NUMBER)[\s:#-]*([A-Z]{5}[\s-]?\d{4}[\s-]?[A-Z])/i
  );

  if (contextMatch?.[1]) {
    const pan = contextMatch[1]
      .replace(/[^A-Z0-9]/gi, '')
      .toUpperCase();

    if (/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) {
      return pan;
    }
  }

  const matches = normalized.match(
    /\b[A-Z]{5}[\s-]?\d{4}[\s-]?[A-Z]\b/g
  );

  if (matches) {
    for (const value of matches) {
      const pan = value
        .replace(/[^A-Z0-9]/gi, '')
        .toUpperCase();

      if (/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) {
        console.log('PAN found - standard:', pan);
        return pan;
      }
    }
  }

  console.log('NO RELIABLE PAN NUMBER FOUND');

  return null;
}

// ======================================================
// EXTRACT PASSPORT NUMBER
// ======================================================

function extractPassport(text: string): string | null {
  const normalized = text
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .toUpperCase()
    .trim();

  const contextMatch = normalized.match(
    /(?:PASSPORT|PASSPORT NO|PASSPORT NUMBER|DOCUMENT NO)[\s:#-]*([A-Z]\d{7})/i
  );

  if (contextMatch?.[1]) {
    const passport = contextMatch[1]
      .replace(/[\s-]/g, '')
      .toUpperCase();

    if (/^[A-Z]\d{7}$/.test(passport)) {
      console.log('Passport found - context:', passport);
      return passport;
    }
  }

  const matches = normalized.match(/\b[A-Z]\d{7}\b/g);

  if (matches) {
    for (const match of matches) {
      const passport = match
        .replace(/[\s-]/g, '')
        .toUpperCase();

      if (/^[A-Z]\d{7}$/.test(passport)) {
        return passport;
      }
    }
  }

  console.log('NO RELIABLE PASSPORT NUMBER FOUND');

  return null;
}

// ======================================================
// EXTRACT NUMBER BASED ON DOCUMENT TYPE
// ======================================================

function extractDocumentNumber(
  documentType: string,
  text: string
): string | null {
  switch (documentType) {
    case 'Aadhar Card':
      return extractAadhaar(text);

    case 'PAN Card':
      return extractPAN(text);

    case 'Passport':
      return extractPassport(text);

    default:
      return null;
  }
}

// ======================================================
// EXTRACT BANK DETAILS
// ======================================================

function extractIFSC(text: string): string | null {
  const match = text
    .toUpperCase()
    .match(/\b[A-Z]{4}0[A-Z0-9]{6}\b/);

  return match?.[0] ?? null;
}

function extractBankAccountNumber(text: string): string | null {
  const normalized = text
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ');

  const patterns = [
    /(?:ACCOUNT|A\/C|ACCT)\s*(?:NO\.?|NUMBER|#)\s*[:.-]?\s*([0-9][0-9 -]{7,24}[0-9])/i,
    /(?:ACCOUNT NUMBER|ACCOUNT NO|A\/C NO)\s*[:.-]?\s*([0-9][0-9 -]{7,24}[0-9])/i,
  ];

  for (const pattern of patterns) {
    const match = normalized.match(pattern);

    if (match?.[1]) {
      const digits = match[1].replace(/\D/g, '');

      if (/^\d{9,18}$/.test(digits)) {
        return digits;
      }
    }
  }

  return null;
}

function extractBankName(text: string): string | null {
  const normalized = text
    .toUpperCase()
    .replace(/\s+/g, ' ');

  const knownBanks = [
    'STATE BANK OF INDIA',
    'HDFC BANK',
    'ICICI BANK',
    'AXIS BANK',
    'KOTAK MAHINDRA BANK',
    'PUNJAB NATIONAL BANK',
    'BANK OF BARODA',
    'CANARA BANK',
    'UNION BANK OF INDIA',
    'INDIAN BANK',
    'BANK OF INDIA',
    'INDUSIND BANK',
    'IDFC FIRST BANK',
    'YES BANK',
    'FEDERAL BANK',
    'BANK OF MAHARASHTRA',
    'CENTRAL BANK OF INDIA',
    'INDIAN OVERSEAS BANK',
    'UCO BANK',
    'BANDHAN BANK',
    'KARNATAKA BANK',
    'CITY UNION BANK',
    'SOUTH INDIAN BANK',
    'RBL BANK',
    'TAMILNAD MERCANTILE BANK',
    'JAMMU AND KASHMIR BANK',
    'UNITY BANK',
    'SUNRISE BANK',
    'GLOBAL TRUST BANK',
  ];

  return knownBanks.find((bank) =>
    normalized.includes(bank)
  ) ?? null;
}

function validateBankPassbook(text: string): boolean {
  const normalized = text
    .toUpperCase()
    .replace(/\s+/g, ' ');

  const hasBankIndicator =
    /\bBANK\b|\bPASSBOOK\b|\bSAVINGS ACCOUNT\b|\bCURRENT ACCOUNT\b/.test(
      normalized
    );

  const hasRecognizedBank =
    !!extractBankName(normalized);

  const hasIFSC =
    !!extractIFSC(normalized);

  const hasAccountNumber =
    !!extractBankAccountNumber(text);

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

// ======================================================
// DOCUMENT TYPE VALIDATION
// ======================================================

function validateDocumentType(
  documentType: string,
  text: string
): boolean {
  const normalized = text
    .toUpperCase()
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();

  if (!normalized) {
    console.log(
      `Document validation failed: ${documentType} has no OCR text`
    );

    return false;
  }

  const containsAny = (keywords: string[]): boolean => {
    return keywords.some((keyword) =>
      normalized.includes(keyword)
    );
  };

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

    console.log(
      `${documentType} matched keyword groups:`,
      matchedGroups,
      '/',
      groups.length
    );

    return matchedGroups >= minimumGroups;
  };

  switch (documentType) {
    case 'Aadhar Card': {
      const aadhaarNumber = extractAadhaar(normalized);

      const aadhaarGroups = [
        ['AADHAAR', 'AADHAR', 'UIDAI', 'UNIQUE IDENTIFICATION'],
        ['GOVERNMENT OF INDIA'],
        ['DATE OF BIRTH', 'DOB', 'YEAR OF BIRTH'],
        ['MALE', 'FEMALE', 'TRANSGENDER'],
      ];

      const matched = aadhaarGroups.filter((group) =>
        containsAny(group)
      );

      console.log('Aadhaar number found:', !!aadhaarNumber);
      console.log('Aadhaar matched groups:', matched.length);

      return !!aadhaarNumber && matched.length >= 2;
    }

    case 'PAN Card': {
      const panNumber = extractPAN(normalized);

      const panGroups = [
        ['PERMANENT ACCOUNT NUMBER', 'PAN'],
        ['INCOME TAX DEPARTMENT', 'INCOME TAX'],
        ['GOVERNMENT OF INDIA', 'GOVT OF INDIA'],
        ['NAME', 'FATHER', "FATHER'S NAME"],
        ['DATE OF BIRTH', 'DOB'],
      ];

      const matched = panGroups.filter((group) =>
        containsAny(group)
      );

      console.log('PAN number found:', !!panNumber);
      console.log('PAN matched groups:', matched.length);

      return !!panNumber && matched.length >= 2;
    }

    case 'Passport': {
      const passportNumber = extractPassport(normalized);

      const passportGroups = [
        ['PASSPORT'],
        ['REPUBLIC OF INDIA'],
        ['SURNAME', 'GIVEN NAME'],
        ['NATIONALITY', 'INDIAN'],
        ['DATE OF BIRTH', 'DATE OF ISSUE', 'DATE OF EXPIRY'],
        ['PLACE OF BIRTH', 'PLACE OF ISSUE'],
      ];

      const matched = passportGroups.filter((group) =>
        containsAny(group)
      );

      console.log('Passport number found:', !!passportNumber);
      console.log('Passport matched groups:', matched.length);

      return !!passportNumber && matched.length >= 3;
    }

    case 'Resume': {
      const resumeGroups = [
        ['RESUME', 'CURRICULUM VITAE', 'CV'],
        ['CAREER OBJECTIVE', 'OBJECTIVE', 'PROFESSIONAL SUMMARY', 'SUMMARY'],
        ['WORK EXPERIENCE', 'PROFESSIONAL EXPERIENCE', 'EMPLOYMENT HISTORY', 'EXPERIENCE'],
        ['EDUCATION', 'EDUCATIONAL QUALIFICATION', 'ACADEMIC QUALIFICATION'],
        ['SKILLS', 'TECHNICAL SKILLS', 'CORE SKILLS'],
        ['PROJECTS', 'PROJECT EXPERIENCE'],
        ['CERTIFICATIONS', 'CERTIFICATION'],
      ];

      const result = hasKeywordGroups(resumeGroups, 4);

      console.log('Resume validation:', result);

      return result;
    }

    case '10th Certificate': {
      const tenthGroups = [
        ['SECONDARY SCHOOL CERTIFICATE', 'SECONDARY SCHOOL', 'SECONDARY EDUCATION', 'SSC'],
        ['10TH CLASS', '10TH STANDARD', 'TENTH CLASS', 'TENTH STANDARD', 'CLASS X', 'STANDARD X', 'X STANDARD'],
        ['MATRICULATION', 'HIGH SCHOOL CERTIFICATE'],
        ['BOARD OF SECONDARY EDUCATION', 'BOARD OF EDUCATION', 'SECONDARY EDUCATION BOARD'],
        ['MARKS', 'MARKS OBTAINED', 'MARKSHEET', 'MARK SHEET', 'GRADE', 'PERCENTAGE'],
        ['CERTIFICATE', 'CERTIFIED'],
      ];

      return hasKeywordGroups(tenthGroups, 3);
    }

    case '12th Certificate': {
      const twelfthGroups = [
        ['HIGHER SECONDARY CERTIFICATE', 'HIGHER SECONDARY', 'HIGHER SECONDARY EDUCATION', 'HSC'],
        ['12TH CLASS', '12TH STANDARD', 'TWELFTH CLASS', 'TWELFTH STANDARD', 'CLASS XII', 'STANDARD XII', 'XII STANDARD'],
        ['INTERMEDIATE', 'SENIOR SECONDARY', 'SENIOR SECONDARY CERTIFICATE'],
        ['BOARD OF INTERMEDIATE EDUCATION', 'BOARD OF SECONDARY EDUCATION', 'BOARD OF EDUCATION'],
        ['MARKS', 'MARKS OBTAINED', 'MARKSHEET', 'MARK SHEET', 'GRADE', 'PERCENTAGE'],
        ['CERTIFICATE', 'CERTIFIED'],
      ];

      const result = hasKeywordGroups(twelfthGroups, 3);

      console.log('12th Certificate validation:', result);

      return result;
    }

    case 'Bank Passbook': {
      return validateBankPassbook(normalized);
    }

    case 'Graduation Certificate': {
      const graduationGroups = [
        ['BACHELOR', 'BACHELOR OF TECHNOLOGY', 'BACHELOR OF ENGINEERING', 'BACHELOR OF SCIENCE', 'BACHELOR OF COMMERCE', 'BACHELOR OF ARTS', 'BACHELOR OF COMPUTER APPLICATIONS', 'BACHELOR OF BUSINESS ADMINISTRATION', 'B.TECH', 'B.E.', 'B.SC', 'B.COM', 'B.A.', 'BCA', 'BBA'],
        ['DEGREE', 'GRADUATION', 'UNDERGRADUATE'],
        ['UNIVERSITY', 'COLLEGE', 'INSTITUTE'],
        ['DEGREE CERTIFICATE', 'PROVISIONAL CERTIFICATE', 'CONVOCATION', 'CERTIFICATE'],
        ['AWARDED', 'CONFERRED', 'SUCCESSFULLY COMPLETED', 'COMPLETED'],
      ];

      return hasKeywordGroups(graduationGroups, 3);
    }

    case 'Post-Graduation Certificate': {
      const postGraduationGroups = [
        ['MASTER', 'MASTER OF TECHNOLOGY', 'MASTER OF ENGINEERING', 'MASTER OF SCIENCE', 'MASTER OF COMMERCE', 'MASTER OF ARTS', 'MASTER OF COMPUTER APPLICATIONS', 'MASTER OF BUSINESS ADMINISTRATION', 'M.TECH', 'M.E.', 'M.SC', 'M.COM', 'M.A.', 'MCA', 'MBA'],
        ['POST GRADUATION', 'POSTGRADUATION', 'POST-GRADUATE', 'POST GRADUATE'],
        ['DEGREE', 'MASTER DEGREE', 'POSTGRADUATE DEGREE'],
        ['UNIVERSITY', 'COLLEGE', 'INSTITUTE'],
        ['DEGREE CERTIFICATE', 'PROVISIONAL CERTIFICATE', 'CONVOCATION', 'CERTIFICATE'],
        ['AWARDED', 'CONFERRED', 'SUCCESSFULLY COMPLETED', 'COMPLETED'],
      ];

      const result = hasKeywordGroups(postGraduationGroups, 3);

      console.log('Post-Graduation Certificate validation:', result);

      return result;
    }

    case 'Experience Letter': {
      const experienceGroups = [
        ['EXPERIENCE LETTER', 'CERTIFICATE OF EXPERIENCE', 'EMPLOYMENT CERTIFICATE', 'EXPERIENCE CERTIFICATE'],
        ['WORK EXPERIENCE', 'EMPLOYED WITH', 'WORKED WITH', 'DURING HIS EMPLOYMENT', 'DURING HER EMPLOYMENT', 'DURING THE PERIOD OF EMPLOYMENT'],
        ['DESIGNATION', 'POSITION', 'ROLE', 'JOB TITLE'],
        ['DATE OF JOINING', 'JOINING DATE', 'DATE OF COMMENCEMENT'],
        ['DATE OF RELIEVING', 'RELIEVING DATE', 'LAST WORKING DAY', 'LAST WORKING DATE'],
        ['TENURE', 'PERIOD', 'YEARS', 'MONTHS'],
        ['TO WHOMSOEVER IT MAY CONCERN', 'TO WHOM IT MAY CONCERN'],
      ];

      const result = hasKeywordGroups(experienceGroups, 4);

      console.log('Experience Letter validation:', result);

      return result;
    }

    case 'Relieving Letter': {
      const relievingGroups = [
        ['RELIEVING LETTER', 'RELIEVING CERTIFICATE'],
        ['RELIEVED FROM', 'RELIEVED OF', 'RELIEVED FROM SERVICES', 'RELIEVED'],
        ['LAST WORKING DAY', 'LAST WORKING DATE', 'DATE OF RELIEVING', 'RELIEVING DATE'],
        ['EMPLOYMENT', 'EMPLOYED', 'SERVICES', 'TENURE'],
        ['FULL AND FINAL', 'NO DUES', 'HANDOVER'],
        ['DESIGNATION', 'POSITION', 'ROLE'],
      ];

      const result = hasKeywordGroups(relievingGroups, 4);

      console.log('Relieving Letter validation:', result);

      return result;
    }

    case 'Offer Letter': {
      const offerGroups = [
        ['OFFER LETTER', 'LETTER OF OFFER', 'OFFER OF EMPLOYMENT', 'EMPLOYMENT OFFER'],
        ['EMPLOYMENT', 'APPOINTMENT', 'EMPLOYMENT TERMS', 'TERMS OF EMPLOYMENT'],
        ['JOINING DATE', 'DATE OF JOINING', 'START DATE'],
        ['CTC', 'COMPENSATION', 'SALARY', 'REMUNERATION'],
        ['DESIGNATION', 'POSITION', 'JOB TITLE', 'ROLE'],
        ['TERMS AND CONDITIONS', 'TERMS & CONDITIONS', 'CONDITIONS OF EMPLOYMENT'],
      ];

      const result = hasKeywordGroups(offerGroups, 4);

      console.log('Offer Letter validation:', result);

      return result;
    }

    case 'Other': {
      const meaningfulText = normalized.replace(/[^A-Z0-9]/g, '');

      console.log(
        'Other document meaningful text length:',
        meaningfulText.length
      );

      return meaningfulText.length >= 30;
    }

    default:
      console.log('Unknown document type:', documentType);
      return false;
  }
}

// ======================================================
// OCR IMAGE
// ======================================================

async function runOCR(imageBuffer: Buffer): Promise<string> {
  console.log('Starting Tesseract OCR...');

  const worker = await createWorker(
    'eng',
    1,
    {
      workerPath: TESSERACT_WORKER_PATH,
    }
  );

  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
    });

    const normalResult = await worker.recognize(imageBuffer);
    const normalText = normalResult.data.text || '';

    console.log(
      'Normal OCR confidence:',
      normalResult.data.confidence
    );

    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
    });

    const sparseResult = await worker.recognize(imageBuffer);
    const sparseText = sparseResult.data.text || '';

    console.log(
      'Sparse OCR confidence:',
      sparseResult.data.confidence
    );

    return [normalText, sparseText]
      .filter(Boolean)
      .join('\n');
  } catch (error) {
    console.error('OCR failed:', error);
    return '';
  } finally {
    await worker.terminate();
  }
}

// ======================================================
// EXTRACT PDF TEXT
// ======================================================

async function extractTextFromPDF(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({
    data: buffer,
  });

  try {
    const textResult = await parser.getText();

    const extractedText = (textResult.text || '')
      .replace(/--\s*\d+\s+of\s+\d+\s*--/gi, '')
      .trim();

    const meaningfulText = extractedText.replace(
      /[^A-Za-z0-9]/g,
      ''
    );

    console.log(
      'Meaningful PDF text length:',
      meaningfulText.length
    );

    if (meaningfulText.length > 10) {
      return extractedText;
    }

    console.log('PDF contains no real text. Starting OCR...');

    let ocrText = '';

    try {
      const imageResult = await parser.getImage({
        imageThreshold: 0,
        imageBuffer: true,
        imageDataUrl: false,
      });

      console.log(
        'PDF image pages:',
        imageResult.pages?.length || 0
      );

      for (const page of imageResult.pages || []) {
        console.log(
          `Page ${page.pageNumber}: images =`,
          page.images?.length || 0
        );

        for (const image of page.images || []) {
          if (!image.data) {
            continue;
          }

          console.log(
            `Running OCR on embedded image from page ${page.pageNumber}`
          );

          const pageText = await runOCR(
            Buffer.from(image.data)
          );

          if (pageText.trim()) {
            ocrText += `\n${pageText}`;
          }
        }
      }
    } catch (imageError) {
      console.error(
        'Embedded image extraction failed:',
        imageError
      );
    }

    if (!ocrText.trim()) {
      console.log('Embedded image OCR returned no text.');
      console.log('Rendering PDF pages for OCR...');

      try {
        const screenshotResult = await parser.getScreenshot({
          first: 3,
          desiredWidth: 3000,
          imageBuffer: true,
          imageDataUrl: false,
        });

        console.log(
          'Screenshot pages:',
          screenshotResult.pages?.length || 0
        );

        for (const page of screenshotResult.pages || []) {
          if (!page.data) {
            continue;
          }

          console.log(
            `Running OCR on rendered page ${page.pageNumber}`
          );

          const pageText = await runOCR(
            Buffer.from(page.data)
          );

          if (pageText.trim()) {
            ocrText += `\n${pageText}`;
          }
        }
      } catch (screenshotError) {
        console.error(
          'PDF screenshot OCR failed:',
          screenshotError
        );
      }
    }

    return ocrText.trim();
  } finally {
    await parser.destroy();
  }
}

// ======================================================
// POST
// ======================================================

type S3UploadResult = {
  key: string;
};


export async function POST(request: NextRequest) {
  let uploadResult: S3UploadResult | null = null;

  try {
    // ==================================================
    // FORM DATA
    // ==================================================

    const formData = await request.formData();

    const file = formData.get('file') as File;

    const employee_id = formData.get('employee_id') as string;

    const rawDocumentType = formData.get('document_type') as string;

    const document_type =
      rawDocumentType?.trim() === 'Aadhaar Card'
        ? 'Aadhar Card'
        : rawDocumentType?.trim();

    const document_name = formData.get('document_name') as string;

    // ==================================================
    // REQUIRED FIELDS
    // ==================================================

    if (
      !file ||
      !employee_id ||
      !document_type ||
      !document_name?.trim()
    ) {
      return NextResponse.json(
        {
          error:
            'File, employee, document type, and document name are required',
        },
        { status: 400 }
      );
    }

    // ==================================================
    // FILE SIZE
    // ==================================================

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        {
          error: 'File size exceeds 5MB limit',
        },
        { status: 400 }
      );
    }

    // ==================================================
    // FILE TYPE
    // ==================================================

    if (!ALLOWED_FILE_TYPES.includes(file.type)) {
      return NextResponse.json(
        {
          error:
            'Unsupported file type. Please upload a PDF, JPG, JPEG, or PNG file.',
        },
        { status: 400 }
      );
    }

    // ==================================================
    // DOCUMENT TYPE FLAGS
    // ==================================================

    const isProfessionalCertification =
      document_type.trim().toLowerCase() ===
      'professional certification';

    const isBankPassbook =
      document_type.trim().toLowerCase() === 'bank passbook';

    // ==================================================
    // EXTRACT TEXT + OCR
    // ==================================================

    let extractedText = '';

    let identityNumber: string | null = null;
    let bankIFSC: string | null = null;
    let bankAccountNumber: string | null = null;
    let bankName: string | null = null;

    let fileBuffer: Buffer;

    try {
      fileBuffer = Buffer.from(
        await file.arrayBuffer()
      );

      // Professional Certification does not require OCR.
      if (!isProfessionalCertification) {
        const isPDF =
          file.type === 'application/pdf' ||
          file.name.toLowerCase().endsWith('.pdf');

        if (isPDF) {
          extractedText = await extractTextFromPDF(fileBuffer);
        } else {
          extractedText = await runOCR(fileBuffer);
        }
      }
    } catch (extractionError) {
      console.error(
        'Document text extraction error:',
        extractionError
      );

      return NextResponse.json(
        {
          error:
            `Could not read the uploaded ${document_type}. Please upload a clear PDF or image.`,
        },
        { status: 422 }
      );
    }

    // ==================================================
    // DOCUMENT TYPE VALIDATION
    // ==================================================

    const isDocumentMatching =
      isProfessionalCertification ||
      validateDocumentType(document_type, extractedText);

    if (!isDocumentMatching) {
      return NextResponse.json(
        {
          error:
            `Invalid document. The uploaded file does not appear to be a ${document_type}. Please upload the correct document.`,
        },
        { status: 422 }
      );
    }

    // ==================================================
    // ID DOCUMENT NUMBER
    // ==================================================

    if (ID_DOCUMENT_TYPES.includes(document_type)) {
      identityNumber = extractDocumentNumber(
        document_type,
        extractedText
      );

      if (!identityNumber) {
        return NextResponse.json(
          {
            error:
              `Could not find a valid ${document_type} number in the uploaded document.`,
          },
          { status: 422 }
        );
      }

      console.log(
        `${document_type} number extracted successfully.`
      );
    }

    // ==================================================
    // EXTRACT BANK DETAILS FROM A VALIDATED PASSBOOK
    // ==================================================

    if (isBankPassbook) {
      bankIFSC = extractIFSC(extractedText);
      bankAccountNumber = extractBankAccountNumber(extractedText);
      bankName = extractBankName(extractedText);

      if (!bankIFSC || !bankAccountNumber || !bankName) {
        console.error('Bank details extraction incomplete:', {
          bankNameFound: !!bankName,
          accountNumberFound: !!bankAccountNumber,
          ifscFound: !!bankIFSC,
        });

        return NextResponse.json(
          {
            error:
              'Passbook uploaded, but the bank name, account number, or IFSC code could not be reliably extracted. Please upload a clearer document.',
          },
          { status: 422 }
        );
      }
    }

    // ==================================================
    // COGNITO AUTHENTICATION + RDS EMPLOYEE AUTHORIZATION
    // ==================================================

    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in again." },
        { status: 401 }
      );
    }

    const authorization = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const result = await client.query(
          `SELECT lower(p.role) AS role,
                  e.id AS employee_id,
                  e.user_id
             FROM public.profiles p
             LEFT JOIN public.employees e ON e.id = $2::uuid
            WHERE p.id = $1::uuid`,
          [actorId, employee_id]
        );

        if (!result.rows.length) {
          return { status: 403, error: "Unable to verify your account permissions." };
        }

        const row = result.rows[0];

        if (!row.employee_id) {
          return { status: 404, error: "Employee not found." };
        }

        if (row.role === "employee" && row.user_id !== actorId) {
          return {
            status: 403,
            error: "You can only upload documents for your own profile.",
          };
        }

        if (!["employee", "hr", "ceo"].includes(row.role)) {
          return {
            status: 403,
            error: "You do not have permission to upload documents.",
          };
        }

        return { status: 200 };
      }
    );

    if (authorization.status !== 200) {
      return NextResponse.json(
        { error: authorization.error },
        { status: authorization.status }
      );
    }

    // ==================================================
    // RDS DOCUMENT LOOKUP
    // ==================================================

    const allowsMultiple = MULTIPLE_DOCUMENT_TYPES.includes(document_type);
    const verificationRequired =
      HR_VERIFICATION_DOCUMENT_TYPES.includes(document_type);
    const requiresApproval = verificationRequired;

    let existingDocument: Record<string, any> | null = null;

    if (!allowsMultiple) {
      const lookup = await withCognitoTransaction(
        accessToken,
        async (client) => {
          if (requiresApproval) {
            const approved = await client.query(
              `SELECT *
                 FROM public.employee_documents
                WHERE employee_id = $1::uuid
                  AND document_type = $2
                  AND verification_status = 'approved'
                ORDER BY uploaded_at DESC
                LIMIT 1`,
              [employee_id, document_type]
            );

            const pending = await client.query(
              `SELECT id
                 FROM public.employee_documents
                WHERE employee_id = $1::uuid
                  AND document_type = $2
                  AND verification_status = 'pending'
                LIMIT 1`,
              [employee_id, document_type]
            );

            return {
              existing: approved.rows[0] ?? null,
              pending: pending.rows.length > 0,
            };
          }

          const result = await client.query(
            `SELECT *
               FROM public.employee_documents
              WHERE employee_id = $1::uuid
                AND document_type = $2
              ORDER BY uploaded_at DESC
              LIMIT 1`,
            [employee_id, document_type]
          );

          return { existing: result.rows[0] ?? null, pending: false };
        }
      );

      if (lookup.pending) {
        return NextResponse.json(
          { message: "A document of this type is already awaiting HR approval." },
          { status: 409 }
        );
      }

      existingDocument = lookup.existing;
    }

    const normalizedDocumentType = document_type.trim().toLowerCase();
    const isSensitiveUpload = [
      "aadhar card",
      "aadhaar card",
      "pan card",
      "passport",
      "bank passbook",
    ].includes(normalizedDocumentType);

    // ==================================================
    // UPLOAD TO PRIVATE S3
    // ==================================================

    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const s3Key = `employee-documents/${employee_id}/${randomUUID()}-${safeFileName}`;

    uploadResult = await uploadToS3({
      key: s3Key,
      body: fileBuffer,
      contentType: file.type,
      contentLength: fileBuffer.length,
    });

    // ==================================================
    // SAVE THROUGH THE RDS SECURITY-DEFINER FUNCTION
    // ==================================================

    const documentId = existingDocument?.id
      ? String(existingDocument.id)
      : randomUUID();

    const documentPayload: Record<string, unknown> = {
      id: documentId,
      employee_id,
      document_type,
      document_name: document_name.trim(),
      document_url: `/api/documents/${documentId}/view`,
      s3_key: uploadResult.key,
      verification_required: verificationRequired,
      professional_certification: isProfessionalCertification,
      verification_status: isProfessionalCertification ? "approved" : undefined,
      ...(document_type === "Aadhar Card" || document_type === "Aadhaar Card"
        ? identityNumber ? { aadhaar_number: identityNumber } : {}
        : {}),
      ...(document_type === "PAN Card"
        ? identityNumber ? { pan_number: identityNumber } : {}
        : {}),
      ...(document_type === "Passport"
        ? identityNumber ? { passport_number: identityNumber } : {}
        : {}),
      ...(isBankPassbook
        ? {
            bank_name: bankName,
            bank_account_number: bankAccountNumber,
            ifsc_code: bankIFSC,
          }
        : {}),
    };

    const saveResult = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const result = await client.query(
          `SELECT public.save_employee_document_upload(
             $1::uuid,
             $2::jsonb,
             $3::boolean,
             $4::boolean,
             $5::uuid
           ) AS result`,
          [
            employee_id,
            JSON.stringify(documentPayload),
            requiresApproval,
            isSensitiveUpload,
            existingDocument?.id ?? null,
          ]
        );

        return result.rows[0]?.result;
      }
    );

    if (!saveResult?.ok) {
      const status =
        Number.isInteger(saveResult?.status) &&
        saveResult.status >= 400 &&
        saveResult.status <= 599
          ? saveResult.status
          : 500;

      throw new Error(
        `${status}:${saveResult?.error ?? "Document could not be saved."}`
      );
    }

    const savedDocument = saveResult.document;
    const oldS3Key = saveResult.old_s3_key;

    // The old object is removed only after the RDS transaction commits.
    if (oldS3Key && oldS3Key !== uploadResult.key) {
      try {
        await deleteS3Object(oldS3Key);
      } catch (cleanupError) {
        console.error("Old S3 document cleanup failed:", cleanupError);
      }
    }

    revalidatePath(`/dashboard/employees/${employee_id}`);

    const extractedDetails = {
      ...(identityNumber
        ? {
            ...(document_type === "Aadhar Card" || document_type === "Aadhaar Card"
              ? { aadhar_number: identityNumber }
              : {}),
            ...(document_type === "PAN Card"
              ? { pan_number: identityNumber }
              : {}),
            ...(document_type === "Passport"
              ? { passport_number: identityNumber }
              : {}),
          }
        : {}),
      ...(isBankPassbook
        ? {
            bank_name: bankName,
            bank_account_number: bankAccountNumber,
            ifsc_code: bankIFSC,
          }
        : {}),
    };

    return NextResponse.json(
      requiresApproval
        ? {
            message: `${document_type} uploaded and submitted for HR approval.`,
            document: savedDocument,
            profileChangeRequest: saveResult.profile_change_request ?? null,
            verificationStatus: "pending",
            replaced: Boolean(existingDocument),
          }
        : {
            message: existingDocument
              ? `${document_type} replaced successfully.`
              : `${document_type} uploaded successfully.`,
            url: `/api/documents/${savedDocument.id}/view`,
            s3_key: uploadResult.key,
            document: savedDocument,
            replaced: Boolean(existingDocument),
            verificationStatus: savedDocument.verification_status ?? null,
            extractedDetails,
          },
      { status: requiresApproval || !existingDocument ? 201 : 200 }
    );

  } catch (error: unknown) {
    console.error('Upload error:', error);

    // ==================================================
    // FINAL S3 CLEANUP
    // ==================================================

    if (uploadResult?.key) {
      try {
        await deleteS3Object(uploadResult.key);
      } catch (cleanupError) {
        console.error(
          'Final S3 cleanup error:',
          cleanupError
        );
      }
    }

    const message =
      error instanceof Error
        ? error.message
        : 'An error occurred during file upload';

    if (message.includes('HRMS_DUPLICATE_PROFILE_CHANGE_REQUEST')) {
      return NextResponse.json(
        {
          error:
            'Multiple pending requests match this document. Ask HR to resolve them before uploading a replacement.',
        },
        { status: 409 }
      );
    }

    const statusMatch = message.match(/^(4\d\d|5\d\d):/);
    if (statusMatch) {
      return NextResponse.json(
        { error: message.replace(/^\d{3}:/, '') },
        { status: Number(statusMatch[1]) }
      );
    }

    return NextResponse.json(
      {
        error: message,
      },
      { status: 500 }
    );
  }
}