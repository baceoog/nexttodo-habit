import { tr } from "./ui.ts";

// NextTodo consumes a layer before calling it. Re-arm it if a prompt cancels navigation.
export function backLayer(title: string, back: () => void) {
  let disposed = false;
  function register(): (() => void) | undefined {
    return nt.ui.onBack?.(
      () => {
        if (disposed) return;
        remove = undefined;
        back();
        if (!disposed) remove = register();
      },
      { title },
    );
  }
  let remove = register();
  return () => {
    disposed = true;
    remove?.();
    remove = undefined;
  };
}

export function guardChanges(close: () => void, dirty: () => boolean, busy: () => boolean) {
  let asking = false;
  return async () => {
    if (asking || busy()) return;
    if (!dirty()) return close();
    asking = true;
    try {
      if (await nt.ui.confirm(tr("放弃尚未保存的修改？", "Discard unsaved changes?"))) close();
    } finally {
      asking = false;
    }
  };
}
