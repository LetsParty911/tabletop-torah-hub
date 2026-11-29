import { Link } from "@tanstack/react-router";
import type { AnchorHTMLAttributes } from "react";
import { rememberReaderOrigin, type ReaderListState } from "@/lib/reader-origin";

/** Preserve canonical publication URLs; return context is private to this tab's history. */
export function ReaderOriginLink({ id, list, ...props }: {
  id: string;
  list: ReaderListState;
} & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "onClick" | "id">) {
  return <Link
    {...props}
    to="/view/$id"
    params={{ id }}
    state={{ tfttReaderOrigin: id } as never}
    onClick={(event) => rememberReaderOrigin(id, list, event)}
  />;
}
