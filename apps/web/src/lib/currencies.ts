const names = new Intl.DisplayNames(["en"], { type: "currency" });

/**
 * Every ISO 4217 code the runtime knows, as [code, name]. Build it on the
 * server and pass it down: browser and Node ICU differ, so computing it in a
 * client component would break hydration.
 */
export const CURRENCIES: [code: string, name: string][] = Intl.supportedValuesOf("currency").map((c) => [c, names.of(c) ?? c]);
