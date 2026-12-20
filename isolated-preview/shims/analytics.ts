// Fixture only. No analytics request, identity, cookie, or persistent log.
export const trackEvent = (..._args: unknown[]) => {};
export const trackEventOnce = (..._args: unknown[]) => {};
export const trackFp = (..._args: unknown[]) => {};
export const trackImpressionOnce = (..._args: unknown[]) => {};
export const getSessionId = () => null;
export const getVisitorId = () => null;
export const captureSignupAttribution = () => null;