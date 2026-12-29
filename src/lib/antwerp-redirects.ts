/**
 * Short links for the Antwerp Bulletin ads: /aw (WhatsApp ad), /ae (email ad).
 *
 * Each has one fixed tagged target, identical to the long link already
 * verified from a phone in Belgium, so visits keep the same attribution.
 * Inbound query strings on the short links are ignored.
 */
const ANTWERP = "https://torahforthetable.com/?utm_source=antwerp_bulletin&utm_medium=";

export const AW_REDIRECT_TARGET = ANTWERP + "whatsapp&utm_campaign=antwerp_launch_5787";
export const AE_REDIRECT_TARGET = ANTWERP + "email&utm_campaign=antwerp_launch_5787";
