import { useRef, useState, type CSSProperties } from "react";
import { readSetting, writeSetting } from "./preferences";

const KEY = "folio:ai-width";
const MIN_WIDTH = 290;
const MAX_WIDTH = 620;
const DEFAULT_WIDTH = 390;

export function useAiWidth() {
  const [width, setWidth] = useState(() => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Number(readSetting(KEY)) || DEFAULT_WIDTH)));
  const drag = useRef<{ x: number; width: number; latest: number } | null>(null);
  const limit = () => window.innerWidth > 900 ? Math.min(MAX_WIDTH, window.innerWidth - 320) : Math.min(MAX_WIDTH, window.innerWidth);
  const clamp = (value: number) => Math.max(MIN_WIDTH, Math.min(limit(), value));
  const save = (value: number) => {
    setWidth(value);
    writeSetting(KEY, String(value));
  };
  return {
    style: { "--ai-width": width + "px" } as CSSProperties,
    handle: {
      role: "separator",
      "aria-label": "Ask AI width",
      "aria-orientation": "vertical" as const,
      "aria-valuemin": MIN_WIDTH,
      "aria-valuemax": limit(),
      "aria-valuenow": clamp(width),
      tabIndex: 0,
      onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
        if (event.button !== 0) return;
        const rendered = event.currentTarget.parentElement!.getBoundingClientRect().width;
        drag.current = { x: event.clientX, width: rendered, latest: rendered };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
        if (!drag.current) return;
        drag.current.latest = clamp(drag.current.width + drag.current.x - event.clientX);
        setWidth(drag.current.latest);
      },
      onLostPointerCapture() {
        if (!drag.current) return;
        const latest = drag.current.latest;
        drag.current = null;
        save(latest);
      },
      onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
        const key = event.key;
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
        event.preventDefault();
        save(clamp(key === "Home" ? MIN_WIDTH : key === "End" ? limit() : clamp(width) + (key === "ArrowLeft" ? 20 : -20)));
      },
    },
  };
}
