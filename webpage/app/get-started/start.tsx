export function GetStarted() {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[#f4f4f4] text-[#111]">
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[160px] w-full"
        viewBox="0 0 1440 220"
        preserveAspectRatio="xMidYMin meet"
        fill="none"
      >
        <path d="M-160 8C180 150 620 176 900 92C1180 8 1360 70 1620 -20" stroke="#c6c6c6" strokeWidth="2.3" />
        <path d="M-180 36C160 178 600 204 900 118C1200 32 1380 98 1640 6" stroke="#c6c6c6" strokeWidth="2.3" />
        <path className="hero-line-a" pathLength="1000" d="M-160 8C180 150 620 176 900 92C1180 8 1360 70 1620 -20" stroke="#8a8a8a" strokeWidth="2.7" />
        <path className="hero-line-b" pathLength="1000" d="M-180 36C160 178 600 204 900 118C1200 32 1380 98 1640 6" stroke="#8a8a8a" strokeWidth="2.7" />
      </svg>

      <header className="relative z-20 flex justify-center px-4 pt-4 sm:pt-5">
        <nav className="flex max-w-full items-center gap-1 rounded-full bg-[#ececec] py-1.5 pr-1.5 pl-4 sm:gap-2 sm:pl-5">
          <a href="/" className="mr-2 text-[13px] font-bold tracking-[-0.04em] italic sm:mr-3">
            KETRA
          </a>
        </nav>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[960px] flex-1 flex-col justify-center px-4 pb-4 pt-4 sm:px-6 sm:pt-5">
        <div className="text-center">
          <h1 className="text-[1.85rem] leading-none font-medium tracking-[-0.04em] text-black sm:text-[2.35rem]">Get started</h1>
          <p className="mx-auto mt-2 max-w-[48ch] text-[13px] leading-5 text-[#8a8a8a] sm:text-[14px]">
            Drade runs in your browser. Open the web wallet to create an account or restore one from your seed.
          </p>
        </div>

      </main>
    </div>
  );
}
