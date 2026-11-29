import type { CSSProperties } from "react";
import { Icon } from "./icons";

const labels = {
  idle: "",
  preparing: "Preparing question",
  reading: "Reading document",
  waiting: "Thinking…",
  writing: "Writing response",
  done: "Response ready",
} as const;

export type AiThinkingPhase = keyof typeof labels;
export const AI_THINKING_DONE_MS = 930;

const dots = Array.from({ length: 25 }, (_, index) => ({ x: index % 5, y: Math.floor(index / 5) }));

function dotOffset(phase: AiThinkingPhase, x: number, y: number) {
  if (phase === "reading") return y * 4 + x;
  if (phase === "waiting") return Math.round((Math.atan2(y - 2, x - 2) + Math.PI) * 3);
  if (phase === "writing") return (x + y) * 2 + x;
  return (x * 7 + y * 11) % 23;
}

export function AiThinking({ phase }: { phase: AiThinkingPhase }) {
  const label = labels[phase];

  return (
    <div className="ai-thinking" data-phase={phase} role="status">
      <span className="ai-thinking-announcement">{label}</span>
      {phase !== "idle" && (
        <div className="ai-thinking-visual" key={phase} aria-hidden="true">
          <span className="ai-thinking-glyph">
            {phase === "done" ? <Icon name="check" size={17} /> : dots.map(({ x, y }) => (
              <span key={y * 5 + x} style={{ "--ai-dot-offset": dotOffset(phase, x, y) } as CSSProperties} />
            ))}
          </span>
          <span>{label}</span>
        </div>
      )}
    </div>
  );
}
