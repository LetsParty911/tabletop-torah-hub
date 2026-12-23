/** Narrow declaration for the exact vendored aws4fetch upstream source. */
export class AwsV4Signer {
  constructor(options: {
    url: string;
    method: "GET";
    accessKeyId: string;
    secretAccessKey: string;
    service: "s3";
    region: "auto";
    signQuery: true;
  });
  sign(): Promise<{ method: string; url: URL; headers: Headers; body?: BodyInit | null }>;
}
