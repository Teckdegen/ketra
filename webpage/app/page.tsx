import { AppBar, PhoneCard, screen } from "./phone";
import { ScrollCards } from "./scroll-cards";
import { SiteHeader } from "./site-header";
import { StepDeck } from "./step-deck";

const APP = "https://app.drade.xyz";
const X_URL = "https://x.com/dradeperps";

const FAQ = [
  ["What is Drade?", "A wallet app for trading Hyperliquid perps from your own wallet. Your Drade identity is a post-quantum ML-DSA-44 key, and your money stays in your own Hyperliquid account."],
  [
    "What does \u201cquantum key\u201d mean?",
    "When you connect, your wallet signs one message and Drade derives an ML-DSA-44 key from it, right on your device. ML-DSA-44 is NIST's FIPS 204 post-quantum signature, and that key is your Drade identity: it registers and proves your account. Your orders on Hyperliquid are still signed with a standard Ethereum key, because that is the only kind Hyperliquid accepts today.",
  ],
  ["Who holds my funds?", "You do, and only you. Your money never goes to Drade: it sits in your own Hyperliquid account, under your own wallet address. The trading key on your device can only place and cancel orders, and Hyperliquid itself blocks it from withdrawing or sending funds. Only your wallet can move your money, and Drade's servers hold no keys at all."],
  ["How do I fund my account?", "Send USDC on HyperEVM from your own wallet and it lands as margin in your Hyperliquid account, usually in seconds. There is no bridge and no swap. Your wallet pays a tiny amount of HYPE for gas."],
  ["What can I trade?", "The perp markets listed on Hyperliquid, within Hyperliquid's own leverage limits and minimum order sizes."],
];

/** A stand-in ML-DSA-44 public key for the background of the long-run card. */
const KEY_HEX = Array.from({ length: 1312 }, (_, i) => ((i * 2654435761) >>> 0).toString(16).slice(-2).padStart(2, "0")).join("");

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
        <h1 className="font-display relative mx-auto text-[8.4vw] leading-[0.98] font-semibold tracking-[-0.055em] whitespace-nowrap text-white lg:text-[112px]">
          Trade perps with a
          <br />
          <span className="text-[#d4d4d4]">quantum identity.</span>
        </h1>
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
          <Step n="01" title="Every Hyperliquid market." body="Live prices, order books and charts for every perp Hyperliquid lists, straight from Hyperliquid itself.">
            <PhoneCard image="/screens/trade.jpg" alt="The Drade trade screen on a phone, showing the BTC/USD chart and order book" />
          </Step>

          <Step n="02" title="Size it before you sign it." body="Pick your leverage and amount, see the liquidation price, then place it. Hyperliquid's limits are checked first.">
            <PhoneCard lift={26} image="/screens/order.jpg" alt="The Drade order sheet on a phone: a 10x BTC long for $1,000" />
          </Step>

          <Step n="03" title="One signature, one quantum key." body="Your wallet signs once and an ML-DSA-44 key is derived from it. No password, no backup phrase.">
            <PhoneCard>
              <AppBar right={<span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-black">0x7c92…0714</span>} />
              <div className="px-3.5 pt-5 text-white">
                <div className="flex items-center gap-3">
                  <span className="relative flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-[#3a3a3a] to-[#111] text-[14px] font-semibold">
                    7c
                    <span className="absolute -right-1 -bottom-1 rounded-full bg-white px-1.5 py-0.5 text-[9px] font-bold text-black">PQ</span>
                  </span>
                  <div>
                    <p className="text-[15px] font-semibold">Quantum key</p>
                    <p className="text-[11px]" style={{ color: screen.muted }}>Created from your wallet</p>
                  </div>
                </div>
                <div className="mt-5 space-y-2">
                  {[
                    ["Connect wallet", "0x7c92…0714"],
                    ["Derive quantum key", "ML-DSA-44"],
                    ["Link wallet", "Signed"],
                    ["Register", "Done"],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between rounded-xl px-3 py-2.5 text-[11px]" style={{ background: screen.panel }}>
                      <span className="flex items-center gap-2.5">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-black" style={{ background: screen.up }}>✓</span>
                        {label}
                      </span>
                      <span className="font-mono text-[9px]" style={{ color: screen.muted }}>{value}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 rounded-xl p-3 text-[11px] leading-5" style={{ background: screen.panel, color: screen.muted }}>
                  <p className="font-mono text-[10px] tracking-[0.12em] text-white/70">PUBLIC KEY · 1,312 BYTES</p>
                  <p className="mt-2 font-mono text-[9px] leading-[14px] break-all">
                    9f3c1a7be04d52c8a61e93f07bd24a6c15e8f93d70a2b4c6e1f08d5a3c79b2e4d6f1a08c3e5b7d92f4a6c81e0b3d5f7a9c2e4b6d8f0a1c3e5b7d9f2a4c6e8b0d…
                  </p>
                </div>
                <div className="mt-4 flex h-10 items-center justify-center rounded-xl bg-white text-[13px] font-semibold text-black">Start trading</div>
              </div>
            </PhoneCard>
          </Step>

          <Step n="04" title="Fund with USDC in seconds." body="Send USDC on HyperEVM from your own wallet. It lands as margin on Hyperliquid, with no bridge and no swap.">
            <PhoneCard lift={42}>
              <img src="/screens/trade.jpg" alt="" className="absolute inset-0 h-full w-full object-cover object-top" />
              <div className="absolute inset-0 bg-black/65" />
              <div className="absolute inset-x-0 bottom-0 rounded-t-[22px] border-t px-4 pt-4 pb-5 text-white" style={{ background: screen.panel, borderColor: screen.line }}>
                <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-white/20" />
                <div className="flex items-center justify-between">
                  <p className="text-[15px] font-semibold">Fund with USDC</p>
                  <span className="flex h-6 w-6 items-center justify-center rounded-md text-[11px]" style={{ background: screen.raised, color: screen.muted }}>✕</span>
                </div>
                <div className="mt-3 rounded-xl px-3 py-2.5" style={{ background: screen.raised }}>
                  <p className="text-[10px]" style={{ color: screen.muted }}>USDC to land on Hyperliquid</p>
                  <div className="mt-0.5 flex items-center justify-between">
                    <span className="text-[22px] font-semibold tabular-nums">50.00</span>
                    <span className="flex items-center gap-1.5 text-[11px] font-medium">
                      <img src="/logos/usdc.svg" alt="" className="h-4 w-4 invert" />
                      USDC
                    </span>
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between rounded-xl px-3 py-2.5 text-[11px]" style={{ background: screen.raised }}>
                  <span style={{ color: screen.muted }}>You pay</span>
                  <span className="flex items-center gap-1.5 font-medium">
                    <img src="/logos/usdc.svg" alt="" className="h-4 w-4 invert" />
                    USDC on HyperEVM
                  </span>
                </div>
                <div className="mt-3 space-y-2.5 text-[11px]">
                  {["Approve USDC", "Deposit to Hyperliquid", "USDC lands as margin"].map((step, index) => (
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
                <div className="mt-4 flex h-10 items-center justify-center rounded-xl bg-white text-[13px] font-semibold text-black">Waiting for Hyperliquid</div>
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
                <span className="font-medium text-white">For traders.</span> Long or short every Hyperliquid perp from your own wallet, in seconds.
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
                  <span className="ml-2 font-mono text-[7px] text-white/40 sm:ml-3 sm:text-[12px]">trade.ts</span>
                </div>
                <pre className="px-2.5 py-2.5 font-mono text-[6.5px] leading-[1.7] text-white/45 sm:px-5 sm:py-4 sm:text-[12px] lg:text-[13.5px]">
                  <span className="text-white/25">{"// one seed, two keys"}</span>
                  {"\n"}
                  <span className="text-white">const</span> agent = <span className="text-white">agentFromSeed</span>(seed);
                  {"\n"}
                  <span className="text-white">const</span> id = <span className="text-white">mlDsa44</span>(seed);
                  {"\n\n"}
                  <span className="text-white">await</span> <span className="text-white">placeOrder</span>({"{"}
                  {"\n"}
                  {"  "}market: <span className="text-white/80">&quot;BTC&quot;</span>,
                  {"\n"}
                  {"  "}side: <span className="text-white/80">&quot;buy&quot;</span>,
                  {"\n"}
                  {"  "}size: <span className="text-white/80">0.01</span>,
                  {"\n"}
                  {"}"});
                </pre>
              </div>
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black/30" />
              <p className="relative max-w-[20ch] p-6 text-[24px] leading-[1.12] tracking-[-0.03em] text-white/60 sm:p-10 sm:text-[36px] lg:text-[44px]">
                <span className="font-medium text-white">For builders.</span> Open-source key derivation and Hyperliquid signing you can read and reuse.
              </p>
            </div>
            <div className="audience group relative block h-full overflow-hidden rounded-[24px] bg-black sm:rounded-[32px]">
              {/* A quantum public key, too long to read, fading into the dark. */}
              <div className="key-wall absolute inset-0 font-mono text-[11px] leading-[1.9] tracking-[0.18em] break-all text-white/25 sm:text-[14px]" aria-hidden="true">
                {KEY_HEX}
              </div>
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black via-black/40 to-black/80" />
              <span className="absolute right-6 bottom-6 rounded-full border border-white/15 bg-white/5 px-4 py-2 font-mono text-[11px] text-white/70 backdrop-blur sm:right-10 sm:bottom-10 sm:text-[13px]">
                ML-DSA-44 · 1,312 bytes
              </span>
              <p className="relative max-w-[20ch] p-6 text-[24px] leading-[1.12] tracking-[-0.03em] text-white/60 sm:p-10 sm:text-[36px] lg:text-[44px]">
                <span className="font-medium text-white">For the long run.</span> Your Drade identity is a post-quantum key, built to outlast the computers that break today&apos;s.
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
