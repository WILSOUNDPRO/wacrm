// The locale numbers and money are written in. The app language is fixed at
// build time (NEXT_PUBLIC_APP_LOCALE); formatting with the runtime default
// instead showed "R$2,500" in a Portuguese build and could differ between
// server and browser (hydration mismatch). Unset keeps the runtime default.
const BY_APP_LOCALE: Record<string, string> = {
  pt: "pt-BR",
  en: "en-US",
  es: "es",
  ko: "ko-KR",
  fr: "fr-FR",
  // Haitian Creole has no number/currency data in the ICU builds Node and
  // browsers ship, so it would fall back to English ("$2,500.00"). French
  // (Haiti) is the formatting used locally.
  ht: "fr-HT",
};

export const APP_FORMAT_LOCALE: string | undefined =
  BY_APP_LOCALE[process.env.NEXT_PUBLIC_APP_LOCALE ?? ""];
