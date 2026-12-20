import { announcement, progress, week, getReader } from "../fixtures";
export const getParshaOverride = async () => ({ override: null, isActive: false });
export const getActiveSubscriberCount = async () => ({ count: 0 });
export const getAnnouncementBanner = async () => announcement;
export const getThursdayProgress = async () => progress;
export const listHomepageWeek = async () => week;
export const getPdfById = async ({ data }: any) => ({ pdf: getReader(data.id)?.pdf ?? null });
export const subscribeEmail = async () => ({ ok: false, error: "Test environment only — no email sent and no subscription recorded." });