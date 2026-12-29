import { createFileRoute, Link } from "@tanstack/react-router";
import { HomePage } from "@/legacy/pages/home";
import { appPageMeta } from "@/legacy/route-meta";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
  head: () => ({ meta: appPageMeta("Home", "A quiet overview of recent conversations, photos, and shared memories.") }),
});

function Dashboard() {
  const cls = "flex-1 rounded-2xl bg-pink px-4 py-3 text-center font-semibold text-ink";
  return (
    <>
      <div className="mb-5 flex gap-3">
        <Link to="/outings" className={cls}>Outings</Link>
        <Link to="/wishlists" className={cls}>Wishlists</Link>
      </div>
      <HomePage />
    </>
  );
}
