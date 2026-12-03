// JavaScript fallback for the regional layer. Chrome 158+ rejects Emulation.setTimezoneOverride and
// setLocaleOverride from extensions (SPIKES finding 8), so the timezone, default locale and clock are
// emulated by patching Date and Intl before any page script runs (pages, iframes and workers).
//
// installRegionalPatch is serialised with Function.prototype.toString and injected, so it must stay
// self-contained: no imports, no references to anything outside its own body.

export interface RegionalPatchConfig {
  timezone: string | null;
  locale: string | null;
  hourCycle: 'h12' | 'h23' | null;
}

export function installRegionalPatch(cfg: RegionalPatchConfig): void {
  const G = globalThis as Record<string, any>;
  if (G.__crossosRegional) return; // already patched in this realm (runImmediately + new document)
  Object.defineProperty(G, '__crossosRegional', { value: true });

  const TZ = cfg.timezone;
  const LOC = cfg.locale;
  const HC = cfg.hourCycle;
  const OrigDate: DateConstructor = G.Date;
  const OrigDTF = Intl.DateTimeFormat;
  const getTime = OrigDate.prototype.getTime;
  const setTime = OrigDate.prototype.setTime;
  const hostOffset = OrigDate.prototype.getTimezoneOffset;
  const origParse = OrigDate.parse;
  const proto = OrigDate.prototype as unknown as Record<string, any>;

  /** Locale/timezone/clock defaults for an (locales, options) pair, as the OS would supply them. */
  const defaults = (args: unknown[], withDateDefaults: boolean): unknown[] => {
    const [locales, options, ...rest] = args;
    const useDefaultLocale = locales === undefined;
    const o: Record<string, unknown> = options === undefined || options === null ? {} : { ...(options as object) };
    if (withDateDefaults) {
      if (TZ && o.timeZone === undefined) o.timeZone = TZ;
      if (HC && useDefaultLocale && o.hour12 === undefined && o.hourCycle === undefined) o.hourCycle = HC;
    }
    return [useDefaultLocale && LOC ? LOC : locales, o, ...rest];
  };

  const wrapCtor = (owner: Record<string, any>, name: string, withDateDefaults: boolean) => {
    const C = owner[name];
    if (typeof C !== 'function') return;
    const P: object = new Proxy(C, {
      construct: (t, args, nt): object => Reflect.construct(t, defaults(args, withDateDefaults), nt === P ? t : nt),
      apply: (t, self, args) => Reflect.apply(t, self, defaults(args, withDateDefaults)),
    });
    owner[name] = P;
    try { Object.defineProperty(C.prototype, 'constructor', { value: P, writable: true, configurable: true }); } catch { /* frozen */ }
  };

  /** Wraps a prototype method whose arguments start at `index` with (locales, options). */
  const wrapMethod = (target: Record<string, any>, name: string, index: number, withDateDefaults: boolean) => {
    const f = target[name];
    if (typeof f !== 'function') return;
    target[name] = new Proxy(f, {
      apply: (t, self, args) => Reflect.apply(t, self, [...args.slice(0, index), ...defaults(args.slice(index), withDateDefaults)]),
    });
  };

  // ---------------------------------------------------------------- default locale + clock (+ Intl timezone)
  wrapCtor(Intl as never, 'DateTimeFormat', true);
  wrapMethod(proto, 'toLocaleString', 0, true);
  wrapMethod(proto, 'toLocaleDateString', 0, true);
  wrapMethod(proto, 'toLocaleTimeString', 0, true);
  if (LOC) {
    for (const name of ['NumberFormat', 'Collator', 'PluralRules', 'RelativeTimeFormat', 'ListFormat', 'DisplayNames', 'Segmenter', 'DurationFormat']) {
      wrapCtor(Intl as never, name, false);
    }
    wrapMethod(Number.prototype as never, 'toLocaleString', 0, false);
    wrapMethod(BigInt.prototype as never, 'toLocaleString', 0, false);
    wrapMethod(String.prototype as never, 'localeCompare', 1, false);
  }
  if (!TZ) return;

  // ---------------------------------------------------------------- timezone: Date local-time behaviour
  const parts = new OrigDTF('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const cache = new Map<number, number>();
  /** Offset of TZ at a UTC instant, in ms east of UTC. */
  const offsetAt = (t: number): number => {
    const key = Math.floor(t / 900000); // offsets only change on 15-minute boundaries
    let off = cache.get(key);
    if (off === undefined) {
      const p: Record<string, number> = {};
      for (const x of parts.formatToParts(new OrigDate(key * 900000))) p[x.type] = Number(x.value);
      off = OrigDate.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - key * 900000;
      if (cache.size > 2000) cache.clear();
      cache.set(key, off);
    }
    return off;
  };
  /** Wall-clock time in TZ (as a UTC timestamp of the wall fields) → real UTC instant. DST-safe. */
  const wallToUtc = (wall: number): number => {
    if (Number.isNaN(wall)) return NaN;
    let utc = wall - offsetAt(wall);
    utc = wall - offsetAt(utc);
    return utc;
  };
  const local = (d: Date): Date => {
    const t = getTime.call(d);
    return new OrigDate(Number.isNaN(t) ? NaN : t + offsetAt(t));
  };

  for (const f of ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds', 'Milliseconds']) {
    const utcGetter = proto[`getUTC${f}`];
    proto[`get${f}`] = function (this: Date) { return utcGetter.call(local(this)); };
    if (f === 'Day') continue;
    const utcSetter = proto[`setUTC${f}`];
    proto[`set${f}`] = function (this: Date, ...args: number[]) {
      const t = getTime.call(this);
      // setFullYear on an invalid date starts from +0 (spec); every other setter keeps NaN.
      const l = new OrigDate(Number.isNaN(t) ? (f === 'FullYear' ? 0 : NaN) : t + offsetAt(t));
      utcSetter.apply(l, args);
      return setTime.call(this, wallToUtc(getTime.call(l)));
    };
  }
  proto.getYear = function (this: Date) { return this.getFullYear() - 1900; };
  proto.getTimezoneOffset = function (this: Date) {
    const t = getTime.call(this);
    return Number.isNaN(t) ? NaN : -offsetAt(t) / 60000;
  };

  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  const zoneName = new OrigDTF('en-US', { timeZone: TZ, timeZoneName: 'long' });
  const dateStr = (l: Date) => {
    const y = l.getUTCFullYear();
    return `${DAYS[l.getUTCDay()]} ${MONTHS[l.getUTCMonth()]} ${pad(l.getUTCDate())} ${y < 0 ? `-${pad(-y, 6)}` : pad(y, 4)}`;
  };
  const timeStr = (d: Date, l: Date) => {
    const off = Math.round(offsetAt(getTime.call(d)) / 60000);
    const name = zoneName.formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? TZ;
    return `${pad(l.getUTCHours())}:${pad(l.getUTCMinutes())}:${pad(l.getUTCSeconds())} GMT${off < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(off) / 60))}${pad(Math.abs(off) % 60)} (${name})`;
  };
  const invalid = (d: Date) => Number.isNaN(getTime.call(d));
  proto.toDateString = function (this: Date) { return invalid(this) ? 'Invalid Date' : dateStr(local(this)); };
  proto.toTimeString = function (this: Date) { return invalid(this) ? 'Invalid Date' : timeStr(this, local(this)); };
  proto.toString = function (this: Date) { return invalid(this) ? 'Invalid Date' : `${dateStr(local(this))} ${timeStr(this, local(this))}`; };

  /** Strings with an explicit offset/zone, and date-only ISO strings, are absolute; anything else is local time. */
  const isAbsolute = (s: string) =>
    /(?:Z|[+-]\d{2}(?::?\d{2})?)\s*(?:\([^)]*\))?$/i.test(s) || /\b(?:GMT|UTC|UT)\b/i.test(s) || /^[+-]?\d{4,6}(?:-\d{2}(?:-\d{2})?)?$/.test(s);
  const parse = (value: unknown): number => {
    const s = String(value).trim();
    const t = origParse(s);
    if (Number.isNaN(t) || isAbsolute(s)) return t;
    // The engine read it as host local time; recover the wall-clock fields and re-read them in TZ.
    return wallToUtc(t - hostOffset.call(new OrigDate(t)) * 60000);
  };
  OrigDate.parse = function parse_(s: string) { return parse(s); };
  Object.defineProperty(OrigDate.parse, 'name', { value: 'parse' });

  const PatchedDate: DateConstructor = new Proxy(OrigDate, {
    apply: (): string => new OrigDate().toString(),
    construct: (t, args, nt): object => {
      const target: Function = nt === PatchedDate ? t : nt;
      if (args.length >= 2) return Reflect.construct(t, [wallToUtc((OrigDate.UTC as (...a: unknown[]) => number)(...args))], target);
      if (args.length === 1 && typeof args[0] === 'string') return Reflect.construct(t, [parse(args[0])], target);
      return Reflect.construct(t, args, target);
    },
  });
  proto.constructor = PatchedDate;
  G.Date = PatchedDate;
}

/** Script that installs the patch in the current realm (page, iframe or worker). */
export function regionalPatchScript(cfg: RegionalPatchConfig): string {
  return `(${installRegionalPatch.toString()})(${JSON.stringify(cfg)});`;
}
