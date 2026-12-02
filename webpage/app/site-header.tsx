"use client";

import { useEffect, useState } from "react";

/** Transparent over the dark hero; a frosted white bar with dark text once the page scrolls past it. */
export function SiteHeader({ app }: { app: string }) {
  const [solid, setSolid] = useState(false);

  useEffect(() => {
    const update = () => setSolid(window.scrollY > window.innerHeight * 0.6);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-30 transition-colors duration-300 ${solid ? "border-b border-black/[0.06] bg-white/80 text-black backdrop-blur-xl" : "text-white"}`}
    >
      <nav className="mx-auto flex max-w-[1280px] items-center justify-between px-5 py-4 sm:px-6">
        <a href="#top" className="flex items-center gap-2 text-[26px] font-medium tracking-[-0.04em]">
          <img src={solid ? "/ketra.svg" : "/ketra-light.svg"} alt="" className="h-7 w-7" />
          drade
        </a>
        <div className="flex items-center gap-2">
          <a href={app} className="flex items-center gap-3 rounded-full bg-black px-5 py-3 text-[14px] font-medium text-white ring-1 ring-white/15 hover:bg-[#1a1a1a]">
            Launch app
            <svg viewBox="0 0 14 14" fill="none" className="h-3.5 w-3.5" aria-hidden="true">
              <path d="M4 10 10 4M5 4h5v5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </a>
        </div>
      </nav>
    </header>
  );
}
