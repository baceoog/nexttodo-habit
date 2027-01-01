import { addHabit } from "./agent";
import { refreshCard } from "./widget";
import { canRemind, syncReminders } from "./reminders";
import { read } from "./store";

// The host waits for the returned promise even when it started us for just one tap.
let queue = Promise.resolve();
function enqueue<T>(work: () => Promise<T>) {
  const result = queue.then(work);
  queue = result.then(() => {}, () => {});
  return result;
}

// Card refreshes load a subset of the same store used for duplicate checks.
nt.actions?.handle("add_habit", args => enqueue(() => addHabit(args)));

if (nt.cards) {
  // A cold-start tap already refreshes the card. Don't put a second read ahead of it.
  const startup = setTimeout(() => refresh(), 500);
  let lastSync = 0;
  let pending: { card: string; action: string; count: number; result: Promise<void> } | undefined;
  function run(event?: { card: string; action: string }, force = false) {
    clearTimeout(startup);
    if (event?.action.startsWith("add:") && pending?.card === event.card && pending.action === event.action) {
      pending.count++;
      return pending.result;
    }
    const batch = event ? { ...event, count: 1, result: Promise.resolve() } : undefined;
    pending = batch;
    const result = enqueue(async () => {
      if (pending === batch) pending = undefined;
      await refreshCard(event, batch?.count);
      if (!event && canRemind() && (force || Math.abs(Date.now() - lastSync) >= 900000)) {
        if (await read(undefined, undefined, true)) {
          await syncReminders();
          lastSync = Date.now();
        }
      }
    });
    if (batch) batch.result = result;
    return result;
  }
  nt.on("card.action", run);
  nt.on("card.refresh", () => run(undefined, true));
  const refresh = () => void run().catch(() => {});
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  setInterval(refresh, 60000);
}
