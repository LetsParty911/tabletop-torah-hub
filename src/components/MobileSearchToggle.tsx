import { forwardRef } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * P40: phone header search trigger. Shown below lg so search is one tap from
 * any page instead of Menu -> scroll -> search field. Same accessible names as
 * the desktop HeaderSearchToggle.
 */
export const MobileSearchToggle = forwardRef<
  HTMLButtonElement,
  { open: boolean; onToggle: () => void }
>(function MobileSearchToggle({ open, onToggle }, ref) {
  return (
    <Button
      ref={ref}
      variant="ghost"
      type="button"
      aria-label={open ? "Close site search" : "Search Torah For The Table"}
      aria-expanded={open}
      aria-controls="site-search-panel"
      onClick={onToggle}
      className="inline-flex h-11 w-10 shrink-0 items-center justify-center px-0 text-primary hover:bg-transparent hover:text-primary lg:hidden"
    >
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-accent/35 bg-background transition-colors hover:bg-accent/10">
        {open ? (
          <X className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Search className="h-4 w-4" aria-hidden="true" />
        )}
      </span>
    </Button>
  );
});
