/**
 * What the public signup form is told. An address that previously
 * unsubscribed gets exactly the same answer as one that is already on the
 * list, so the form cannot be used to look up someone's mailing-list choice.
 * The address is still never re-subscribed by a public request.
 */
export type PublicSubscribeSuccess = {
  ok: true;
  error: null;
  welcomeEmailSent: false;
  alreadySubscribed: boolean;
};

export function publicSubscribeSuccess(
  state: "new" | "already_subscribed" | "previously_unsubscribed",
): PublicSubscribeSuccess {
  return { ok: true, error: null, welcomeEmailSent: false, alreadySubscribed: state !== "new" };
}
