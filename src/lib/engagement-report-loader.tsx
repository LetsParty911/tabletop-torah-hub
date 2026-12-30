import { createContext, useContext, useRef, type ReactNode } from "react";
import { adminEngagementReport } from "@/integrations/supabase/admin-analytics-canonical";

export type EngagementReportData = Awaited<ReturnType<typeof adminEngagementReport>>;
type Loader = (refresh?: boolean) => Promise<EngagementReportData>;

const LoaderContext = createContext<{ token: string; load: Loader } | null>(null);

/** One weekly-comparison request per open analytics page, shared by Overview and Weekly. */
export function EngagementReportProvider({
  accessToken,
  children,
}: {
  accessToken: string;
  children: ReactNode;
}) {
  const pending = useRef<{ token: string; request: Promise<EngagementReportData> } | null>(null);
  const load: Loader = (refresh = false) => {
    if (refresh || !pending.current || pending.current.token !== accessToken) {
      const request = adminEngagementReport({ data: { accessToken } });
      request.catch(() => {
        if (pending.current?.request === request) pending.current = null;
      });
      pending.current = { token: accessToken, request };
    }
    return pending.current.request;
  };
  return (
    <LoaderContext.Provider value={{ token: accessToken, load }}>{children}</LoaderContext.Provider>
  );
}

/** Shared loader inside the page; a direct request anywhere else. */
export function useEngagementReportLoader(accessToken: string): Loader {
  const shared = useContext(LoaderContext);
  if (shared && shared.token === accessToken) return shared.load;
  return () => adminEngagementReport({ data: { accessToken } });
}
