import { createFileRoute, redirect } from "@tanstack/react-router";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/auth" });
  },
  head: () => ({
    meta: [
      { title: "Our Little Space ♡" },
      { name: "description", content: "A private little space for three people to chat and keep shared memories." },
      { property: "og:title", content: "Our Little Space ♡" },
      { property: "og:description", content: "A private little space for three people to chat and keep shared memories." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});
