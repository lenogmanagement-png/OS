/**
 * Client Presentation Mode — a switch in the header that hides every cost,
 * profit and margin figure in Contract Management.
 *
 * What it is for: putting this app on a projector in front of the client
 * whose contract is on screen. Quotation and PO values, invoices, SC and
 * payment progress are all things the client already knows. What it costs
 * Lenog to do the work, and what is made on it, is not — and closing a laptop
 * lid mid-meeting is not a control.
 *
 * Two deliberate limits:
 *
 *  - It is a per-browser display setting, not a permission. It hides what is
 *    on screen; it does not stop the API returning cost, and anyone who can
 *    read the data can still read it with the switch off. Access to money is
 *    `moduleAccess` and the auth middleware's job, not this.
 *  - It is remembered per browser (localStorage), so a session that ends
 *    mid-presentation comes back still hidden, and it never follows the user
 *    to another machine where it might hide figures they need.
 */
import * as React from "react";
import { Presentation } from "lucide-react";
import { Switch } from "@/components/ui/switch";

const STORAGE_KEY = "client-presentation-mode";

type PresentationContext = {
  /** True while cost, profit and margin should stay off screen. */
  presenting: boolean;
  setPresenting: (on: boolean) => void;
};

const Context = React.createContext<PresentationContext>({
  presenting: false,
  setPresenting: () => {},
});

export function PresentationModeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [presenting, setPresentingState] = React.useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === "on";
    } catch {
      // Private mode, or storage blocked — the switch still works for this
      // session, it just will not be remembered.
      return false;
    }
  });

  const setPresenting = React.useCallback((on: boolean) => {
    setPresentingState(on);
    try {
      localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
    } catch {
      /* not remembered; see above */
    }
  }, []);

  const value = React.useMemo(
    () => ({ presenting, setPresenting }),
    [presenting, setPresenting],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/**
 * Whether cost, profit and margin should be hidden right now.
 *
 * Read it and leave the figure out entirely rather than blurring or zeroing
 * it: a blurred number still invites "what's under there", and a zero is a
 * figure that is simply wrong.
 */
export function usePresentationMode(): PresentationContext {
  return React.useContext(Context);
}

/** The header switch. */
export function PresentationModeToggle() {
  const { presenting, setPresenting } = usePresentationMode();
  return (
    <label
      data-tour="header-present"
      className={`flex items-center gap-1.5 rounded-md px-2 py-1 cursor-pointer transition-colors ${
        presenting
          ? "bg-amber-100 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
      }`}
      title={
        presenting
          ? "Client presentation mode is ON — cost, profit and margin are hidden"
          : "Client presentation mode — hide cost, profit and margin while a client is watching"
      }
    >
      <Presentation className="h-3.5 w-3.5 shrink-0" />
      <span className="hidden text-[11px] font-medium lg:inline">
        {presenting ? "Presenting" : "Present"}
      </span>
      <Switch
        checked={presenting}
        onCheckedChange={setPresenting}
        aria-label="Client presentation mode"
        className="scale-75"
      />
    </label>
  );
}
