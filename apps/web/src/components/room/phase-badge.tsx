import { Badge } from "@/components/ui/badge";
import type { GamePhase } from "@/lib/api/types";

const phases: Record<GamePhase, { label: string; variant: "success" | "warning" | "muted" | "default" }> = {
  waiting: { label: "等待开始", variant: "muted" },
  answering: { label: "答题中", variant: "success" },
  result: { label: "本题结果", variant: "warning" },
  finished: { label: "已结束", variant: "muted" },
};

export function PhaseBadge({ phase }: { phase: GamePhase }) {
  const item = phases[phase];
  return <Badge variant={item.variant}>{item.label}</Badge>;
}

export function PhaseLabel({ phase }: { phase: GamePhase }) {
  return <>{phases[phase].label}</>;
}
