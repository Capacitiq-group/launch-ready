import type { ComponentProps } from "react";

export function appPageMeta(title: string, description: string): ComponentProps<"meta">[] {
  return [
    { name: "title", content: `${title} · Our Little Space` },
    { name: "description", content: description },
    { property: "og:title", content: `${title} · Our Little Space` },
    { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ];
}