import { createFileRoute } from "@tanstack/react-router";
import { useData } from "@/legacy/lib/data";
import { PageTitle } from "@/legacy/components/ui";
import { PollCard, PollForm, usePolls } from "@/legacy/components/polls";

export const Route = createFileRoute("/_authenticated/polls")({ component: PollsPage });

function PollsPage() {
  const { me, members } = useData();
  const { polls, load } = usePolls("polls-page");
  const nameOf = (id: string) => members.find((m) => m.user_id === id)?.display_name ?? "Someone";

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageTitle title="Polls" subtitle="Ask the group, then tap to vote." />
      <PollForm onCreated={load} />
      {[...polls].reverse().map((p) => (
        <PollCard key={p.id} poll={p} meId={me?.user_id ?? null} nameOf={nameOf} load={load} />
      ))}
    </div>
  );
}
