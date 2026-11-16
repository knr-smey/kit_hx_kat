import { loadFont } from "@remotion/fonts";
import { staticFile } from "remotion";

export const KANTUMRUY_PRO_FONT_FAMILY = "Kantumruy Pro Local";
export const MONTSERRAT_FONT_FAMILY = "Montserrat Local";

let fontsLoaded: Promise<void> | null = null;

/**
 * Loads Kantumruy Pro (Khmer) and Montserrat (Latin/numbers) from the local
 * files bundled in /public/fonts, via @remotion/fonts' staticFile() loader —
 * never Google Fonts' CDN at render time, per the brand rule.
 */
export function ensureScriptToVideoFontsLoaded(): Promise<void> {
  if (!fontsLoaded) {
    fontsLoaded = Promise.all([
      loadFont({
        family: KANTUMRUY_PRO_FONT_FAMILY,
        url: staticFile("fonts/KantumruyPro-Variable.ttf"),
        weight: "700",
      }),
      loadFont({
        family: MONTSERRAT_FONT_FAMILY,
        url: staticFile("fonts/Montserrat-Variable.ttf"),
        weight: "800",
      }),
    ]).then(() => undefined);
  }
  return fontsLoaded;
}
