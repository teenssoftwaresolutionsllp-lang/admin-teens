
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const s3 = new S3Client({
  region: process.env.AWS_REGION || "ap-south-2",
});

function getBucketName(): string {
  const bucket = process.env.AWS_S3_BUCKET;

  if (!bucket) {
    throw new Error("AWS_S3_BUCKET environment variable is missing.");
  }

  return bucket;
}

export async function uploadToS3(params: {
  key: string;
  body: Buffer | Uint8Array | string;
  contentType?: string;
  contentLength?: number;
}) {
  await s3.send(
    new PutObjectCommand({
      Bucket: getBucketName(),
      Key: params.key,
      Body: params.body,
      ContentType: params.contentType,
      ContentLength: params.contentLength,
    })
  );

  return { key: params.key };
}

export async function getS3Object(key: string) {
  return s3.send(
    new GetObjectCommand({
      Bucket: getBucketName(),
      Key: key,
    })
  );
}

export async function getS3SignedUrl(
  key: string,
  expiresIn = 3600
): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: getBucketName(),
    Key: key,
  });

  return getSignedUrl(s3, command, { expiresIn });
}

export async function deleteS3Object(key: string) {
  await s3.send(
    new DeleteObjectCommand({
      Bucket: getBucketName(),
      Key: key,
    })
  );
}
