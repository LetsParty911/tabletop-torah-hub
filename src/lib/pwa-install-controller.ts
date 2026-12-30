// Pure, per-document controller: one deferred prompt, one lifecycle listener owner.
export type InstallPlacement = "header" | "signup";
export type InstallAction = "button_click" | "instructions_shown" | "prompt_shown" |
  "prompt_accepted" | "prompt_dismissed" | "prompt_error" | "installed" | "opened_from_app";
export type InstallMetadata = {
  action: InstallAction; placement?: InstallPlacement; variant: "white_navy_a";
};
export type InstallPrompt = {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
type State = { ready: boolean; hidden: boolean; busy: boolean; hasPrompt: boolean; help: InstallPlacement | null };
const initial: State = { ready: false, hidden: true, busy: false, hasPrompt: false, help: null };
const actions = new Set<InstallAction>(["button_click", "instructions_shown", "prompt_shown",
  "prompt_accepted", "prompt_dismissed", "prompt_error", "installed", "opened_from_app"]);
export function sanitizeInstallMetadata(value: Record<string, unknown>): Record<string, unknown> | null {
  if (typeof value.action !== "string" || !actions.has(value.action as InstallAction)) return null;
  const clean: Record<string, unknown> = { action: value.action };
  if (value.placement === "header" || value.placement === "signup") clean.placement = value.placement;
  if (value.variant === "navy_a" || value.variant === "white_navy_a") clean.variant = value.variant;
  return clean;
}

export function createInstallController(send: (event: InstallMetadata) => void) {
  let state: State = initial;
  let pending: InstallPrompt | null = null;
  let generation = 0;
  let confirmed = false, accepted = false, standaloneLogged = false;
  const subscribers = new Set<() => void>();
  const update = (next: Partial<State>) => {
    state = { ...state, ...next };
    for (const subscriber of subscribers) subscriber();
  };
  const record = (action: InstallAction, placement?: InstallPlacement) => {
    try { send({ action, ...(placement ? { placement } : {}), variant: "white_navy_a" }); }
    catch { /* Never make installation depend on analytics. */ }
  };
  const close = () => update({ help: null });
  const show = (placement: InstallPlacement) => {
    update({ help: placement });
    record("instructions_shown", placement);
  };
  return {
    subscribe(fn: () => void) { subscribers.add(fn); return () => { subscribers.delete(fn); }; },
    snapshot: () => state,
    serverSnapshot: () => initial,
    activate(standalone: boolean) {
      update({ ready: true, hidden: standalone || confirmed || accepted, busy: false, help: null });
      if (standalone && !standaloneLogged) { standaloneLogged = true; record("opened_from_app"); }
    },
    deactivate() {
      generation++; pending = null;
      update(initial);
    },
    displayMode(standalone: boolean) {
      if (!state.ready) return;
      if (standalone) { pending = null; update({ hidden: true, help: null, hasPrompt: false }); }
      else if (!confirmed && !accepted) update({ hidden: false });
      // Display-mode changes are not proof of installation or a new app launch.
    },
    receivePrompt(event: InstallPrompt) {
      if (!state.ready || state.hidden || state.busy) return;
      pending = event;
      update({ hasPrompt: true, help: null });
    },
    installed() {
      if (!state.ready) return;
      if (!confirmed) { confirmed = true; record("installed"); }
      pending = null;
      update({ hidden: true, help: null, hasPrompt: false });
    },
    close,
    async click(placement: InstallPlacement) {
      if (!state.ready || state.hidden || state.busy) return;
      if (state.help === placement && !pending) { close(); return; }
      record("button_click", placement);
      if (!pending) { show(placement); return; }
      const event = pending, epoch = generation;
      pending = null;
      update({ busy: true, hasPrompt: false, help: null });
      try {
        // Called directly from the user's click, with no awaited operation before prompt().
        await event.prompt();
        if (epoch !== generation) return;
        record("prompt_shown", placement);
        const choice = await event.userChoice;
        if (epoch !== generation) return;
        if (choice.outcome === "accepted") {
          accepted = true;
          record("prompt_accepted", placement);
          update({ hidden: true, help: null });
        } else {
          record("prompt_dismissed", placement);
          if (!state.hidden) show(placement);
        }
      } catch {
        if (epoch !== generation) return;
        record("prompt_error", placement);
        if (!state.hidden) show(placement);
      } finally {
        if (epoch === generation) update({ busy: false });
      }
    },
  };
}
export function installSteps(userAgent: string, touchPoints: number) {
  const isApple = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);
  if (isApple) return 'Open this site in Safari. Tap Share, then “Add to Home Screen”.';
  if (/Android/.test(userAgent)) return 'Open this site in Chrome. Open the browser menu, then tap “Install app” or “Add to Home screen”.';
  return 'Open your browser menu and look for “Install” or “Add to Dock”. If installation is unavailable, bookmark this page.';
}
/** Ingest adapter: preserve R4 report vocabulary while retaining Option A controller events. */
export function canonicalInstallMetadata(value: Record<string, unknown>): Record<string, unknown> | null {
  const aliases: Record<string, string> = {
    cta_click: "click", button_click: "click", instructions_shown: "instructions_open", installed: "browser_installed",
    click: "click", instructions_open: "instructions_open", browser_installed: "browser_installed",
    prompt_shown: "prompt_shown", prompt_accepted: "prompt_accepted", prompt_dismissed: "prompt_dismissed",
    prompt_error: "prompt_error", opened_from_app: "opened_from_app",
  };
  if (typeof value.action !== "string" || !Object.hasOwn(aliases, value.action)) return null;
  const out: Record<string, unknown> = { action: aliases[value.action] };
  if (value.placement === "header") out.placement = "header";
  else if (value.placement === "signup" || value.placement === "homepage") out.placement = "homepage";
  if (value.mode === "native_prompt" || value.mode === "instructions") out.mode = value.mode;
  if (value.variant === "navy_a" || value.variant === "white_navy_a") out.variant = value.variant;
  return out;
}
