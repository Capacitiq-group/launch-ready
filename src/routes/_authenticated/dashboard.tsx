import { createFileRoute, Link } from "@tanstack/react-router";
import { HomePage } from "@/legacy/pages/home";
import { appPageMeta } from "@/legacy/route-meta";
import { useCountdowns, when } from "@/legacy/lib/countdown";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
  head: () => ({ meta: appPageMeta("Home", "A quiet overview of recent conversations, photos, and shared memories.") }),
});

function Dashboard() {
  const cls = "rounded-2xl bg-pink px-2 py-3 text-center text-sm font-semibold text-ink";
  const next = useCountdowns("home-countdown").list.find((c) => c.days >= 0);
  return (
    <>
      {next && (
        <Link to="/countdowns" className="mb-3 block rounded-3xl bg-[#6b1233] px-5 py-4 text-center text-[#fbeef0]">
          <span className="block text-sm">{next.title}</span>
          <span className="font-display text-2xl font-semibold">{when(next.days)}</span>
        </Link>
      )}
      <div className="mb-5 grid grid-cols-3 gap-2">
        <Link to="/countdowns" className={cls}>Countdowns</Link>
        <Link to="/prayers" className={cls}>Prayers</Link>
        <Link to="/polls" className={cls}>Polls</Link>
        <Link to="/outings" className={cls}>Outings</Link>
        <Link to="/wishlists" className={cls}>Wishlists</Link>
      </div>
      <HomePage />
    </>
  );
}
