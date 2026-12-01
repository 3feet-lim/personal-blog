import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { Config } from "./config.ts";

export interface Storage {
  ensureBucket(): Promise<void>;
  upload(objectKey: string, content: Uint8Array, contentType: string): Promise<void>;
  download(objectKey: string): Promise<Uint8Array>;
}

export function createStorage(config: Config): Storage {
  const local = Boolean(config.s3EndpointUrl);
  const client = new S3Client({
    region: config.s3Region,
    ...(local && {
      endpoint: config.s3EndpointUrl,
      forcePathStyle: true,
      ...(config.awsAccessKeyId &&
        config.awsSecretAccessKey && {
          credentials: { accessKeyId: config.awsAccessKeyId, secretAccessKey: config.awsSecretAccessKey },
        }),
    }),
  });
  const Bucket = config.s3Bucket;

  return {
    async ensureBucket() {
      if (!local) return;
      try {
        await client.send(new HeadBucketCommand({ Bucket }));
      } catch (error) {
        if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) {
          await client.send(new CreateBucketCommand({ Bucket }));
        } else {
          throw error;
        }
      }
    },
    async upload(objectKey, content, contentType) {
      await client.send(new PutObjectCommand({ Bucket, Key: objectKey, Body: content, ContentType: contentType }));
    },
    async download(objectKey) {
      const response = await client.send(new GetObjectCommand({ Bucket, Key: objectKey }));
      return response.Body!.transformToByteArray();
    },
  };
}
