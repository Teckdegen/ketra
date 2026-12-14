/**
 * A realistic phone, tipped back in 3D with its side and buttons showing, close up and cropped by its card, showing a
 * Drade screen. `image` is a real capture of the app at 390 × 844; `children` draws a screen in the app's dark style.
 * `lift` slides the phone up along its length, in percent of its height, to show the lower part of its screen.
 * The phone is laid out at 290px wide and scaled per breakpoint in CSS, so the screen never reflows.
 */
export function PhoneCard({
  image,
  alt,
  lift = 0,
  children,
}: {
  image?: string;
  alt?: string;
  lift?: number;
  children?: React.ReactNode;
}) {
  return (
    <div className="phone-stage relative h-full overflow-hidden rounded-[20px] sm:rounded-[32px]">
      <div className="phone-tilt absolute w-[290px]">
        <div
          className="relative"
          style={
            lift
              ? {
                  transform: `translateY(-${lift}%)`,
                  transformStyle: "preserve-3d",
                }
              : { transformStyle: "preserve-3d" }
          }
        >
          <div className="phone-side" aria-hidden="true">
            <span style={{ top: "15%", height: "4%" }} />
            <span style={{ top: "22%", height: "8%" }} />
            <span style={{ top: "32%", height: "8%" }} />
          </div>
          <div className="phone-frame rounded-[48px] p-[10px]">
            <div className="relative overflow-hidden rounded-[38px] bg-[#0a0a0a]">
              <div className="relative z-10 flex h-[38px] items-center justify-between px-6 text-[11px] font-semibold text-white">
                <span>9:41</span>
                <span className="absolute top-[8px] left-1/2 h-[22px] w-[76px] -translate-x-1/2 rounded-full bg-black" />
                <span className="flex items-center gap-1.5">
                  <svg
                    viewBox="0 0 18 12"
                    className="h-2.5 w-4"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <rect x="0" y="8" width="3" height="4" rx="1" />
                    <rect x="5" y="5" width="3" height="7" rx="1" />
                    <rect x="10" y="2.5" width="3" height="9.5" rx="1" />
                    <rect x="15" y="0" width="3" height="12" rx="1" />
                  </svg>
                  <span className="relative h-[11px] w-[22px] rounded-[3px] border border-white/60 p-[1.5px]">
                    <span className="block h-full w-[75%] rounded-[1.5px] bg-white" />
                  </span>
                </span>
              </div>
              {image ? (
                <img src={image} alt={alt ?? ""} className="block w-full" />
              ) : (
                <div className="relative aspect-[390/800] overflow-hidden">
                  {children}
                </div>
              )}
            </div>
            <div className="phone-glare" aria-hidden="true" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Shared pieces for the hand-drawn screens, in the app's colors. */
export const screen = {
  page: "#0a0a0a",
  panel: "#141414",
  raised: "#1d1d1d",
  line: "rgba(255,255,255,0.08)",
  muted: "rgba(255,255,255,0.5)",
  up: "#5cc28a",
  down: "#e5484d",
};

export function AppBar({ right }: { right: React.ReactNode }) {
  return (
    <div
      className="flex items-center justify-between border-b px-4 py-3"
      style={{ borderColor: screen.line }}
    >
      <img src="/ketra-light.svg" alt="" className="h-6 w-6" />
      {right}
    </div>
  );
}
