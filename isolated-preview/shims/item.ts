import { getReader } from "../fixtures";
export const getItemPublicationContext = async ({ data }: any) => getReader(data.id)?.publicationContext ?? { publication: null, related: [] };
export const getOriginalHtmlContent = async () => null;
export const getRelatedParshaItems = async () => [];