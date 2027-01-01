import { DEVICE_BUCKETS, LIFECYCLE_LABELS, LIFECYCLE_STAGES, type LifecycleReport } from "@/lib/pdf-lifecycle";

const DEVICE_LABELS: Record<(typeof DEVICE_BUCKETS)[number], string> = {
  android: "Android",
  iphone: "iPhone",
  desktop: "Desktop",
  whatsapp_in_app: "WhatsApp in-app",
  other_in_app: "Other in-app",
  email_arrival: "From email",
  other: "Other",
};

const pct = (v: number | null) => (v === null ? "n/a" : `${Math.round(v * 1000) / 10}%`);

/** P42: every PDF stage kept apart, counted once per action ID, with retries collapsed. */
export default function PdfLifecycle({ lifecycle }: { lifecycle: LifecycleReport }) {
  const devices = DEVICE_BUCKETS.filter((d) => LIFECYCLE_STAGES.some((s) => lifecycle.byDevice[d][s] > 0));
  return (
    <div className="space-y-2" data-testid="pdf-lifecycle">
      <h4 className="text-sm font-semibold">PDF lifecycle (each action counted once)</h4>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-xs">
          <thead className="text-muted-foreground"><tr><th className="py-1 pr-2">Stage</th><th className="pr-2">Actions</th><th>Unique (retries collapsed)</th></tr></thead>
          <tbody className="divide-y divide-border">
            {LIFECYCLE_STAGES.map((s) => (
              <tr key={s}><td className="py-1 pr-2">{LIFECYCLE_LABELS[s]}</td><td className="pr-2">{lifecycle.raw[s]}</td><td>{lifecycle.unique[s]}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {devices.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-xs">
            <thead className="text-muted-foreground"><tr><th className="py-1 pr-2">Device</th><th className="pr-2">Open pressed</th><th className="pr-2">Sent to the file</th><th className="pr-2">Viewer loaded</th><th className="pr-2">Download pressed</th><th>Download delivered</th></tr></thead>
            <tbody className="divide-y divide-border">
              {devices.map((d) => {
                const t = lifecycle.byDevice[d];
                return <tr key={d}><td className="py-1 pr-2">{DEVICE_LABELS[d]}</td><td className="pr-2">{t.open_attempt}</td><td className="pr-2">{t.routing_success}</td><td className="pr-2">{t.verified_embedded_load}</td><td className="pr-2">{t.download_request}</td><td>{t.download_delivered}</td></tr>;
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Open presses sent to the file: {pct(lifecycle.openRoutingRate)} · Downloads delivered: {pct(lifecycle.downloadDeliveryRate)}. Being sent to the file is a redirect; it does not prove the PDF was read.</p>
    </div>
  );
}
