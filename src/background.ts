import { refreshCard } from "./widget";

// The host waits for the returned promise even when it started us for just one tap.
if (nt.cards) {
  let queue = Promise.resolve();
  function run(event?: { card: string; action: string }) {
    const result = queue.then(() => refreshCard(event));
    queue = result.catch(() => {});
    return result;
  }
  nt.on("card.action", run);
  nt.on("card.refresh", () => run());
  const refresh = () => void run().catch(() => {});
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  refresh();
  setInterval(refresh, 60000);
}
