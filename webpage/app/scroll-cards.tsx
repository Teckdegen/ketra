"use client";

import { Children, useEffect, useRef, useState } from "react";

/**
 * A pinned row of full-width cards. While the section is on screen, scrolling down slides the cards sideways one at a
 * time; after the last card the page carries on scrolling as usual.
 */
export function ScrollCards({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  const cards = Children.toArray(children);
  const count = cards.length;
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

  // Hold briefly on each card: ease the position toward the nearest whole card.
  const raw = progress * (count - 1);
  const base = Math.floor(raw);
  const t = raw - base;
  const eased = base + (t < 0.2 ? 0 : t > 0.8 ? 1 : (t - 0.2) / 0.6);
  const position = Math.min(count - 1, eased);
  const active = Math.round(position);

  return (
    <div ref={outer} className="relative" style={{ height: `${count * 100}svh` }}>
      <div className="sticky top-0 flex h-[100svh] flex-col justify-center overflow-hidden pt-16">
        {title}
        <div className="mt-8 sm:mt-10">
          <div className="flex will-change-transform" style={{ transform: `translateX(calc(${-position} * (100% + 20px)))`, gap: 20 }}>
            {cards.map((card, index) => (
              <div key={index} className="h-[58svh] w-full flex-none sm:h-[64svh]" aria-hidden={index !== active}>
                {card}
              </div>
            ))}
          </div>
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
