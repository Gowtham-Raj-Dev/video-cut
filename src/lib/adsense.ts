/**
 * Ads settings for videocut.codelove.in — change the ID here; leave it empty to turn AdSense off.
 * (Google Analytics is set in src/app/layout.tsx.)
 */

/** Google AdSense publisher ID, e.g. "ca-pub-1234567890123456". */
// Off while this site runs AdMaven (lib/admaven.ts): Google may refuse AdSense next to other ad networks, and a violation
// would count against codelove.in's account. To go back, switch AdMaven off first, then put "ca-pub-1282068947061740" here.
export const ADSENSE_CLIENT: string = "";
