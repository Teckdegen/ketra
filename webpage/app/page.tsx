import { AppBar, PhoneCard, screen } from "./phone";
import { ScrollCards } from "./scroll-cards";
import { SiteHeader } from "./site-header";
import { StepDeck } from "./step-deck";

const APP = "https://app.drade.xyz";
const X_URL = "https://x.com/dradeperps";

const FAQ = [
  [
    "What is Drade?",
    "Perps for every Clanker v5 token on Base. Connect a wallet, get a play balance equal to its USDC on Base, and long or short any Clanker token worth $5k or more with up to 2x, at live prices.",
  ],
  [
    "Which tokens can I trade?",
    "Every Clanker v5 token on Base worth $5k or more, whatever it is paired with: ETH, USDC, CLANKER or anything else. New tokens show up on their own as soon as they cross $5k.",
  ],
  [
    "Where do prices come from?",
    "From each token's own Uniswap pool on Base, through Clanker. Charts, fills, profit and loss, take profit, stop loss and liquidation all run on the real market price.",
  ],
  [
    "What are the rules?",
    "Up to 2x leverage, a 0.1% fee to open and to close, and liquidation once a position has lost all but 5% of its value. Clearing your browser or tapping Reset starts you over at your wallet's current USDC on Base.",
  ],
];

/** Clanker v5 token addresses all end in "cccc": a wall of them for the launches card. */
const ADDRESS_WALL = Array.from({ length: 220 }, (_, i) => `0x${((i + 7) * 2654435761 >>> 0).toString(16).padStart(8, "0")}${((i + 3) * 40503 >>> 0).toString(16).slice(-4)}…cccc`).join("  ");

/** Made-up tickers for the screens. */
const MARKETS: [string, string, string, string, boolean][] = [
  ["NEWT", "12m", "$0.0000412", "+38.2%", true],
  ["BLOOP", "1h", "$0.000981", "+12.4%", true],
  ["MOTH", "3h", "$0.0000077", "-9.1%", false],
  ["ZAP", "5h", "$0.00213", "+4.7%", true],
  ["KIWI", "9h", "$0.000164", "-2.3%", false],
  ["ORBIT", "1d", "$0.0119", "+21.0%", true],
];

/** One step: a phone running Drade on a dark card, and the number and copy on a grey card beside it. */
function Step({ n, title, body, children }: { n: string; title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="grid h-full grid-cols-2 gap-2.5 sm:gap-5">
      {children}
      <article className="flex flex-col justify-between rounded-[20px] bg-[#f5f5f5] p-4 sm:rounded-[32px] sm:p-10 lg:p-14">
        <p className="text-[40px] leading-none font-medium tracking-[-0.06em] sm:text-[88px] lg:text-[128px]">{n}</p>
        <p className="max-w-[24ch] text-[13px] leading-[1.25] tracking-[-0.02em] text-black/45 sm:text-[22px] lg:text-[30px] lg:tracking-[-0.03em]">
          <span className="font-medium text-black">{title}</span> {body}
        </p>
      </article>
    </div>
  );
}

export default function Home() {
  return (
    <div className="min-h-screen bg-white text-[#0a0a0a]">
      <SiteHeader app={APP} />

      <section id="top" className="hero-night relative flex min-h-[100svh] items-center justify-center overflow-hidden px-5 pt-[10vh] text-center">
        <div className="relative">
          <h1 className="font-display mx-auto text-[8.4vw] leading-[0.98] font-semibold tracking-[-0.055em] whitespace-nowrap text-white lg:text-[112px]">
            Perps on every
            <br />
            <span className="text-[#d4d4d4]">Clanker token.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-[34ch] text-[15px] leading-[1.4] text-white/60 sm:mt-8 sm:text-[19px]">
            Trade with a play balance equal to your USDC on Base. Nothing is signed and nothing leaves your wallet.
          </p>
        </div>
      </section>


      <main className="mx-auto max-w-[1280px] px-5 pt-8 sm:px-6">
        <StepDeck
          title={
            <h2 className="text-[34px] leading-[1.02] tracking-[-0.04em] sm:text-[52px]">
              A little more
              <br />
              from every move.
            </h2>
          }
        >
          <Step n="01" title="Every token over $5k." body="Any Clanker v5 token that reaches a $5k market cap gets its own perp market, whatever it is paired with.">
            <PhoneCard>
              <AppBar right={<span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-black">0x7c92…0714</span>} />
              <div className="px-3.5 pt-4 text-white">
                <div className="flex items-center justify-between">
                  <p className="text-[15px] font-semibold">Over $5k</p>
                  <span className="flex items-center gap-1.5 text-[10px]" style={{ color: screen.muted }}>
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: screen.up }} />
                    Live from Clanker
                  </span>
                </div>
                <div className="mt-3 space-y-1.5">
                  {MARKETS.map(([ticker, age, price, change, up]) => (
                    <div key={ticker} className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[11px]" style={{ background: screen.panel }}>
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#4a4a4a] to-[#151515] text-[9px] font-bold">{ticker.slice(0, 2)}</span>
                      <span className="flex-1">
                        <span className="block font-semibold">${ticker}</span>
                        <span className="block text-[9px]" style={{ color: screen.muted }}>Listed {age} ago</span>
                      </span>
                      <span className="text-right tabular-nums">
                        <span className="block">{price}</span>
                        <span className="block text-[9px]" style={{ color: up ? screen.up : screen.down }}>{change}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </PhoneCard>
          </Step>

          <Step n="02" title="Long or short in seconds." body="Pick your margin and up to 2x leverage. See your liquidation price and max profit before you trade.">
            <PhoneCard lift={26}>
              <AppBar right={<span className="text-[11px] font-semibold">$BLOOP-PERP</span>} />
              <div className="px-3.5 pt-4 text-white">
                <div className="grid grid-cols-2 gap-1 rounded-xl p-1 text-center text-[12px] font-semibold" style={{ background: screen.panel }}>
                  <span className="rounded-lg py-2 text-black" style={{ background: screen.up }}>Long</span>
                  <span className="py-2" style={{ color: screen.muted }}>Short</span>
                </div>
                <div className="mt-3 rounded-xl px-3 py-2.5" style={{ background: screen.raised }}>
                  <p className="text-[10px]" style={{ color: screen.muted }}>Margin</p>
                  <div className="mt-0.5 flex items-center justify-between">
                    <span className="text-[22px] font-semibold tabular-nums">50.00</span>
                    <span className="flex items-center gap-1.5 text-[11px] font-medium">
                      USD
                    </span>
                  </div>
                </div>
                <div className="mt-3 flex justify-between text-[11px]">
                  {["1x", "1.25x", "1.5x", "1.75x", "2x"].map((x) => (
                    <span key={x} className="rounded-lg px-2.5 py-1.5 font-semibold" style={x === "2x" ? { background: "#fff", color: "#000" } : { background: screen.panel, color: screen.muted }}>
                      {x}
                    </span>
                  ))}
                </div>
                <div className="mt-3 space-y-1.5 rounded-xl p-3 text-[11px] tabular-nums" style={{ background: screen.panel }}>
                  {[
                    ["Size", "$99.80"],
                    ["Entry", "$0.000981"],
                    ["Liquidation", "$0.000541"],
                    ["Max profit", "$249.50"],
                  ].map(([label, value]) => (
                    <div key={label} className="flex justify-between">
                      <span style={{ color: screen.muted }}>{label}</span>
                      <span>{value}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex h-10 items-center justify-center rounded-xl text-[13px] font-semibold text-black" style={{ background: screen.up }}>Long $BLOOP</div>
              </div>
            </PhoneCard>
          </Step>

          <Step n="03" title="Real prices, fake money." body="Every chart and fill uses the token's live price from its own Uniswap pool. Only the money is pretend.">
            <PhoneCard>
              <AppBar right={<span className="text-[11px] font-semibold">$NEWT-PERP</span>} />
              <div className="px-3.5 pt-4 text-white">
                <p className="text-[15px] font-semibold">Price check</p>
                <p className="text-[11px]" style={{ color: screen.muted }}>Live from its Uniswap pool on Base</p>
                <div className="mt-4 space-y-2">
                  {[
                    ["Price now", "$0.0000412", false],
                    ["24h change", "+38.2%", false],
                    ["You fill a long at", "$0.0000412", true],
                  ].map(([label, value, strong]) => (
                    <div
                      key={String(label)}
                      className="flex items-center justify-between rounded-xl px-3 py-3 text-[11px] tabular-nums"
                      style={strong ? { background: "#fff", color: "#000" } : { background: screen.panel }}
                    >
                      <span style={strong ? undefined : { color: screen.muted }}>{label}</span>
                      <span className="font-semibold">{value}</span>
                    </div>
                  ))}
                </div>
                <svg viewBox="0 0 240 90" className="mt-4 w-full" aria-hidden="true">
                  <polyline points="0,70 20,66 40,68 60,58 80,60 100,50 120,52 140,40 160,44 180,30 200,34 220,22 240,6" fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth="2" />
                  <polyline points="0,72 40,69 80,64 120,56 160,48 200,40 240,32" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="2" strokeDasharray="4 4" />
                </svg>
                <div className="mt-1 flex justify-between text-[9px]" style={{ color: screen.muted }}>
                  <span>— Price</span>
                  <span>- - Your entry</span>
                </div>
              </div>
            </PhoneCard>
          </Step>

          <Step n="04" title="Your USDC, mirrored." body="Connect a wallet and your balance matches its USDC on Base. No deposit, no approval, no signature. It never leaves your wallet.">
            <PhoneCard lift={42}>
              <div className="absolute inset-0 bg-[#0a0a0a]" />
              <div className="absolute inset-x-0 bottom-0 rounded-t-[22px] border-t px-4 pt-4 pb-5 text-white" style={{ background: screen.panel, borderColor: screen.line }}>
                <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-white/20" />
                <div className="flex items-center justify-between">
                  <p className="text-[15px] font-semibold">Long $BLOOP · 2x</p>
                  <span className="flex h-6 w-6 items-center justify-center rounded-md text-[11px]" style={{ background: screen.raised, color: screen.muted }}>✕</span>
                </div>
                <div className="mt-2 flex items-center justify-between rounded-xl px-3 py-2.5 text-[11px]" style={{ background: screen.raised }}>
                  <span style={{ color: screen.muted }}>Margin</span>
                  <span className="font-medium">$50.00 of $1,240.00</span>
                </div>
                <div className="mt-3 space-y-2.5 text-[11px]">
                  {["Connect wallet", "Open position", "Live on $BLOOP-PERP"].map((step, index) => (
                    <div key={step} className="flex items-center gap-2.5" style={{ color: index < 2 ? "#fff" : screen.muted }}>
                      <span
                        className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full text-[9px] font-bold"
                        style={{ background: index < 2 ? screen.up : screen.raised, color: index < 2 ? "#000" : "#fff" }}
                      >
                        {index < 2 ? "✓" : index + 1}
                      </span>
                      <span className="flex-1">{step}</span>
                      <span style={{ color: screen.muted }}>{index < 2 ? "Done" : "…"}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex h-10 items-center justify-center rounded-xl bg-white text-[13px] font-semibold text-black">No signature needed</div>
              </div>
            </PhoneCard>
          </Step>
        </StepDeck>

        <section className="mt-16">
          <ScrollCards title={<h2 className="text-center text-[40px] leading-[1.02] tracking-[-0.045em] sm:text-[64px]">Built for everyone.</h2>}>
            <div className="audience group relative block h-full overflow-hidden rounded-[24px] bg-black sm:rounded-[32px]">
              {/* Out-of-focus candles floating in the dark. */}
              <div className="candles absolute inset-0" aria-hidden="true">
                {[
                  [18, 62, 18, 6, 1],
                  [27, 50, 24, 8, 0],
                  [36, 30, 14, 2, 0],
                  [47, 44, 22, 5, 0],
                  [58, 58, 30, 9, 1],
                  [70, 48, 20, 4, 0],
                  [80, 68, 16, 7, 1],
                  [10, 76, 22, 10, 1],
                ].map(([left, top, height, blur, bright]) => (
                  <span
                    key={`${left}-${top}`}
                    className="absolute w-[4.5%] rounded-[3px]"
                    style={{
                      left: `${left}%`,
                      top: `${top}%`,
                      height: `${height}%`,
                      filter: `blur(${blur}px)`,
                      background: bright ? "linear-gradient(180deg,#f2f2f2,#9a9a9a)" : "linear-gradient(180deg,#5c5c5c,#1c1c1c)",
                      boxShadow: bright ? "0 0 40px rgba(255,255,255,0.35)" : "none",
                    }}
                  >
                    <span className="absolute -top-[30%] left-1/2 h-[160%] w-px -translate-x-1/2 bg-current opacity-40" style={{ color: bright ? "#ddd" : "#666" }} />
                  </span>
                ))}
              </div>
              <div className="absolute inset-0 bg-gradient-to-b from-black via-black/30 to-black/70" />
              <p className="relative max-w-[20ch] p-6 text-[24px] leading-[1.12] tracking-[-0.03em] text-white/60 sm:p-10 sm:text-[36px] lg:text-[44px]">
                <span className="font-medium text-white">For traders.</span> Long or short any Clanker token worth $5k or more, with up to 2x, risk free.
              </p>
            </div>

            <div className="audience group relative block h-full overflow-hidden rounded-[24px] bg-[#1b1b1b] sm:rounded-[32px]">
              {/* Light falling through a steel frame, and Drade on a phone. */}
              <div className="girders absolute inset-0" aria-hidden="true" />
              <div
                className="absolute top-[46%] left-[8%] w-[110%] overflow-hidden sm:top-[18%] sm:right-[-4%] sm:left-auto sm:w-[56%] rounded-[10px] border border-white/10 bg-[#0c0c0c]/95 shadow-[0_30px_80px_rgba(0,0,0,0.7)] sm:rounded-[16px]"
                aria-hidden="true"
              >
                <div className="flex items-center gap-1 border-b border-white/[0.07] px-2.5 py-2 sm:gap-1.5 sm:px-4 sm:py-3">
                  <span className="h-1.5 w-1.5 rounded-full bg-white/20 sm:h-2.5 sm:w-2.5" />
                  <span className="h-1.5 w-1.5 rounded-full bg-white/20 sm:h-2.5 sm:w-2.5" />
                  <span className="h-1.5 w-1.5 rounded-full bg-white/20 sm:h-2.5 sm:w-2.5" />
                  <span className="ml-2 font-mono text-[7px] text-white/40 sm:ml-3 sm:text-[12px]">your account</span>
                </div>
                <pre className="px-2.5 py-2.5 font-mono text-[6.5px] leading-[1.7] text-white/45 sm:px-5 sm:py-4 sm:text-[12px] lg:text-[13.5px]">
                  <span className="text-white/25">{"// play money, real prices"}</span>
                  {"\n"}
                  balance{"  "}<span className="text-white">$1,240.00</span>
                  {"\n\n"}
                  <span className="text-white">long</span>{"   "}$BLOOP{"  "}2x{"  "}<span className="text-white/80">+$38.20</span>
                  {"\n"}
                  <span className="text-white">short</span>{"  "}$MOTH{"   "}1x{"  "}<span className="text-white/80">+$9.10</span>
                  {"\n"}
                  <span className="text-white">long</span>{"   "}$KIWI{"   "}2x{"  "}<span className="text-white/40">-$2.30</span>
                  {"\n\n"}
                  <span className="text-white/25">{"// nothing signed, nothing sent"}</span>
                </pre>
              </div>
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black/30" />
              <p className="relative max-w-[20ch] p-6 text-[24px] leading-[1.12] tracking-[-0.03em] text-white/60 sm:p-10 sm:text-[36px] lg:text-[44px]">
                <span className="font-medium text-white">For practice.</span> Learn how a fresh launch trades before you put real money on one.
              </p>
            </div>
            <div className="audience group relative block h-full overflow-hidden rounded-[24px] bg-black sm:rounded-[32px]">
              {/* Clanker token addresses, one per launch, fading into the dark. */}
              <div className="key-wall absolute inset-0 font-mono text-[11px] leading-[1.9] tracking-[0.18em] break-all text-white/25 sm:text-[14px]" aria-hidden="true">
                {ADDRESS_WALL}
              </div>
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black via-black/40 to-black/80" />
              <span className="absolute right-6 bottom-6 rounded-full border border-white/15 bg-white/5 px-4 py-2 font-mono text-[11px] text-white/70 backdrop-blur sm:right-10 sm:bottom-10 sm:text-[13px]">
                A new market every launch
              </span>
              <p className="relative max-w-[20ch] p-6 text-[24px] leading-[1.12] tracking-[-0.03em] text-white/60 sm:p-10 sm:text-[36px] lg:text-[44px]">
                <span className="font-medium text-white">Every launch.</span> A Clanker token crosses $5k and its perp market opens on its own.
              </p>
            </div>
          </ScrollCards>
        </section>

      </main>

      <section className="mx-auto max-w-[1280px] px-5 pt-20 pb-24 sm:px-8 sm:pt-28 sm:pb-32">
        <div>
          {FAQ.map(([question, answer], index) => (
            <details key={question} className="faq group border-t border-black/10 last:border-b">
              <summary className="flex cursor-pointer list-none items-center gap-4 py-5 sm:gap-7 sm:py-7">
                <span className="w-7 flex-none pt-0.5 text-[12px] text-black/35 tabular-nums sm:w-10 sm:text-[13px]">{String(index + 1).padStart(2, "0")}</span>
                <span className="font-display flex-1 text-[19px] leading-[1.12] font-light tracking-[-0.03em] sm:text-[31px] lg:text-[39px]">{question}</span>
                <span
                  className="relative flex h-8 w-8 flex-none items-center justify-center rounded-full border border-black/15 transition-colors duration-300 group-open:border-black group-open:bg-black group-open:text-white sm:h-10 sm:w-10"
                  aria-hidden="true"
                >
                  <span className="relative h-3 w-3 transition-transform duration-300 group-open:rotate-45 sm:h-3.5 sm:w-3.5">
                    <span className="absolute top-1/2 left-0 h-[1.5px] w-full -translate-y-1/2 bg-current" />
                    <span className="absolute top-0 left-1/2 h-full w-[1.5px] -translate-x-1/2 bg-current" />
                  </span>
                </span>
              </summary>
              <p className="max-w-[60ch] pb-7 pl-11 text-[15px] leading-[1.6] text-black/55 sm:pb-9 sm:pl-[68px] sm:text-[17px]">{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <footer className="border-t border-black/[0.08]">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between px-5 py-8 text-[14px] sm:px-8 sm:text-[15px]">
          <p className="text-black/55">© 2026 Drade.</p>
          <a href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="Drade on X" className="transition-opacity hover:opacity-60">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
              <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.45-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z" />
            </svg>
          </a>
        </div>
      </footer>
    </div>
  );
}
