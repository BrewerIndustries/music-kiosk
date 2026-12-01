// Over-the-top Christmas dressing: a string of lights along the top, falling snow,
// and glinting gold sparkles. Built to be cheap for TV browsers: the snow is two
// tiled sheets (far + near) that each slide down as ONE layer, and the lights and
// sparkles are two groups each that swap back and forth, so the whole thing is six
// GPU layers animating transform/opacity only. pointer-events off so it never
// blocks a tap; stills itself for prefers-reduced-motion.

// Deterministic "random" so server and client render the same scene.
function rand(i: number, salt: number) {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

const BULBS = ["#e23a4b", "#f6d27a", "#3fbf6f", "#4aa8ff", "#f6d27a"];
const BULB_COUNT = 28;

// One six-armed snowflake (arms with V branches, dot centre), 24×24.
const ARM = "M12 12V2.6M12 6.4 9.4 3.9M12 6.4l2.6-2.5M12 9.4l-1.7-1.6M12 9.4l1.7-1.6";
const FLAKE =
  `<symbol id='f' viewBox='0 0 24 24'><g fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'>` +
  [0, 60, 120, 180, 240, 300].map((a) => `<path transform='rotate(${a} 12 12)' d='${ARM}'/>`).join("") +
  `</g><circle cx='12' cy='12' r='1.5' fill='white'/></symbol>`;

// A square tile of scattered flakes; repeated, it fills the screen seamlessly.
function snowTile(tile: number, count: number, minSize: number, maxSize: number, salt: number) {
  const uses = Array.from({ length: count }, (_, i) => {
    const size = minSize + rand(i, salt + 1) * (maxSize - minSize);
    // keep each flake inside the tile so none is cut at a seam
    const x = rand(i, salt + 2) * (tile - size);
    const y = ((i + rand(i, salt + 3) * 0.8) / count) * (tile - size); // spread top to bottom
    const op = (0.35 + rand(i, salt + 4) * 0.5).toFixed(2);
    const rot = Math.round(rand(i, salt + 5) * 60);
    return `<use href='#f' x='${x.toFixed(1)}' y='${y.toFixed(1)}' width='${size.toFixed(1)}' height='${size.toFixed(1)}' opacity='${op}' transform='rotate(${rot} ${(x + size / 2).toFixed(1)} ${(y + size / 2).toFixed(1)})'/>`;
  }).join("");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${tile}' height='${tile}'>${FLAKE}${uses}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// far: small, faint, slow; near: bigger, faster.
const SHEETS = [
  { tile: 300, count: 7, min: 7, max: 11, secs: 16, salt: 10 },
  { tile: 480, count: 6, min: 13, max: 20, secs: 11, salt: 20 },
].map((s) => ({ ...s, image: snowTile(s.tile, s.count, s.min, s.max, s.salt) }));

export function Christmas() {
  const sparkles = Array.from({ length: 18 }, (_, i) => ({
    left: rand(i, 7) * 100,
    top: rand(i, 8) * 100,
    size: 8 + rand(i, 9) * 10,
  }));
  return (
    <>
      {/* Behind the page: snow and sparkles fall behind text and cards (front on the
          TV and other full-screen pages — see .xmas-front). */}
      <div aria-hidden className="xmas-layer xmas-back">
        {SHEETS.map((s, i) => (
          <div
            key={i}
            className="xmas-snow"
            style={{
              top: -s.tile,
              backgroundImage: s.image,
              backgroundSize: `${s.tile}px ${s.tile}px`,
              animationDuration: `${s.secs}s`,
              ["--tile" as string]: `${s.tile}px`,
            }}
          />
        ))}
        {["a", "b"].map((row, r) => (
          <div key={row} className={`xmas-sparkles xmas-swap-${row}`}>
            {sparkles
              .filter((_, i) => i % 2 === r)
              .map((s, i) => (
                <span
                  key={i}
                  className="xmas-sparkle"
                  style={{ left: `${s.left}%`, top: `${s.top}%`, width: s.size, height: s.size }}
                />
              ))}
          </div>
        ))}
      </div>
      {/* In front: the string of lights along the top. */}
      <div aria-hidden className="xmas-layer">
        <div className="xmas-lights">
          {/* two rows of the same 28 slots: row A lights the even bulbs, row B the odd ones */}
          {["a", "b"].map((row, r) => (
            <div key={row} className={`xmas-lights-row xmas-swap-${row}`}>
              {Array.from({ length: BULB_COUNT }, (_, i) => (
                <span
                  key={i}
                  className="xmas-bulb"
                  style={{ ["--bulb" as string]: BULBS[i % BULBS.length], visibility: i % 2 === r ? "visible" : "hidden" }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
