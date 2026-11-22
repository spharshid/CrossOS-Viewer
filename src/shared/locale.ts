// Locale / timezone helpers for the regional layer of a profile. Pure functions (unit-tested).

/**
 * BCP-47 ("en-GB", "zh-Hant-TW") → ICU style expected by Emulation.setLocaleOverride ("en_GB", "zh_Hant_TW").
 * An optional hour cycle becomes an ICU keyword ("en_GB@hours=h12"), verified to work in Chrome 153.
 * Unicode extensions in the input ("-u-…") are dropped.
 */
export function toIcuLocale(bcp47: string, hourCycle?: string | null): string {
  const base = bcp47.trim().split(/-u-/i)[0]!.replace(/-/g, '_');
  return hourCycle ? `${base}@hours=${hourCycle}` : base;
}

/** Canonicalises a BCP-47 tag (e.g. "en-gb" → "en-GB"). Throws RangeError if invalid. */
export function canonicalLocale(tag: string): string {
  const [canonical] = Intl.getCanonicalLocales(tag.trim());
  if (!canonical) throw new RangeError(`Invalid locale: ${tag}`);
  return canonical;
}

/** Validates an IANA timezone ID. */
export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

/**
 * Language list for the CDP `acceptLanguage` field: "en-GB" → "en-GB,en".
 * Chrome adds the q-values itself (sends "en-GB,en;q=0.9"), so none are included here.
 */
export function acceptLanguageFor(locale: string): string {
  const lang = locale.split('-')[0] ?? locale;
  return lang && lang !== locale ? `${locale},${lang}` : locale;
}
