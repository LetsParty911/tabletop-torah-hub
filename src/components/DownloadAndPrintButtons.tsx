import type { ComponentProps } from "react";
import { DownloadToPrintButton } from "@/components/DownloadToPrintButton";

type Props = ComponentProps<typeof DownloadToPrintButton>;

/** Primary Open PDF and separate Open to print intent on public collection cards. */
export function DownloadAndPrintButtons(props: Props) {
  return <DownloadToPrintButton {...props} />;
}
