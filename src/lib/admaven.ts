/**
 * AdMaven ads for videocut.codelove.in (account 907803): a Popunder zone and a Floater zone.
 * These zone ids belong to this site only; every other CodeLove site has its own pair.
 *
 * `enabled` switches both on or off. `pop.on` / `floater.on` switch just one of them.
 * The script goes in <head> (app/layout) and loads the ads once the page has finished loading:
 * - not inside another site's frame, and not with ?ads=off
 * - the Floater sits at the bottom of the screen on phones and computers (AdMaven's default is the top right)
 */
export const ADMAVEN: { enabled: boolean; pop: { on: boolean; zone: string }; floater: { on: boolean; zone: string } } = {
  enabled: true,
  pop: { on: false, zone: "1740423" },
  floater: { on: true, zone: "1740424" },
};

const zones = ADMAVEN.enabled ? [ADMAVEN.pop, ADMAVEN.floater].filter((z) => z.on).map((z) => z.zone) : [];

/** Moves the Floater from the top to the bottom of the screen. */
const FLOATER_BOTTOM = 'html>iframe[style*="position: fixed"][style*="Top;"]{translate:0 calc(100vh - 100% - 30px);translate:0 calc(100dvh - 100% - 30px)}';

/** Inline script for <head>; empty while ads are off. */
export const ADMAVEN_SCRIPT = zones.length
  ? `(function(){function go(){if(window.top!==window.self||/[?&]ads=off/.test(location.search))return;var c=document.createElement("style");c.textContent=${JSON.stringify(FLOATER_BOTTOM)};document.head.appendChild(c);${JSON.stringify(zones)}.forEach(function(z){var s=document.createElement("script");s.async=true;s.setAttribute("data-cfasync","false");s.src="https://d7oc8z3lu6svo.cloudfront.net/?lzcod="+z;document.head.appendChild(s);});}if(document.readyState==="complete")go();else window.addEventListener("load",go,{once:true});})();`
  : "";
