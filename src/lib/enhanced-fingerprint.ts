// Enhanced device fingerprinting is retired. This compatibility function
// deliberately performs no storage, device inspection, or network requests.
export type ConsentMode = "not_required" | "consented";

export async function captureAndSendFingerprint(_consentMode: ConsentMode): Promise<void> {
  // No operation. Do not reactivate fingerprinting as an analytics fallback.
}
