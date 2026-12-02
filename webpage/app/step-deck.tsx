"use client";

import { Children, useEffect, useRef, useState } from "react";

/**
 * A pinned stack of steps. While the section is on screen, scrolling down swipes the next step in from the right
 * while the current one shrinks and fades into the background; after the last step the page scrolls on as usual.
 */
export function StepDeck({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  const steps = Children.toArray(children);
  const count = steps.length;
  const outer = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const update = () => {
      const box = outer.current?.getBoundingClientRect();
      if (!box) return;
      const travel = box.height - window.innerHeight;
      setProgress(travel > 0 ? Math.min(1, Math.max(0, -box.top / travel)) : 0);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  // Rest on each step for a moment, then move to the next with an ease-in-out.
  const raw = progress * (count - 1);
  const base = Math.floor(raw);
  const t = Math.min(1, Math.max(0, (raw - base - 0.2) / 0.6));
  const position = Math.min(count - 1, base + t * t * (3 - 2 * t));
  const active = Math.round(position);

  return (
    <div ref={outer} className="relative" style={{ height: `${count * 100}svh` }}>
      <div className="sticky top-0 flex h-[100svh] flex-col justify-center overflow-hidden pt-16">
        {title}
        <div className="relative mt-8 h-[62svh] sm:mt-10 sm:h-[66svh]">
          {steps.map((step, index) => {
            const offset = index - position;
            // Coming in: slides from the right. Going out: sinks back, dims and softens.
            const style: React.CSSProperties =
              offset >= 0
                ? { transform: `translateX(calc(${Math.min(offset, 1.2)} * (100% + 24px)))`, opacity: offset > 1.1 ? 0 : 1 }
                : {
                    transform: `scale(${1 + Math.max(offset, -1) * 0.1})`,
                    opacity: Math.max(0, 1 + offset * 1.1),
                    filter: `blur(${Math.min(-offset, 1) * 6}px)`,
                  };
            return (
              <div key={index} className="absolute inset-0 will-change-transform" style={{ ...style, zIndex: index }} aria-hidden={index !== active}>
                {step}
              </div>
            );
          })}
        </div>
        <div className="mt-6 flex items-center justify-between text-[13px] text-black/50">
          <span className="tabular-nums">
            {String(active + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}
          </span>
          <span className="relative h-[3px] w-28 overflow-hidden rounded-full bg-black/10 sm:w-40">
            <span className="absolute inset-y-0 left-0 rounded-full bg-black" style={{ width: `${((position + 1) / count) * 100}%` }} />
          </span>
        </div>
      </div>
    </div>
  );
}
