import { createFileRoute, redirect } from "@tanstack/react-router";

// Memories was replaced by Friendship goals. Old links land there.
export const Route = createFileRoute("/_authenticated/memories")({
  beforeLoad: () => {
    throw redirect({ to: "/goals" });
  },
});
