// ⌘ ⇄ Ctrl mapping (FR-7). On a Windows host emulating a Mac, the physical Ctrl key reports as ⌘
// (metaKey, key "Meta", code "MetaLeft"), and the other way round on a Mac host emulating Windows.
// Only trusted (real) input is mapped; events a page creates itself keep their values. Getters are
// patched instead of re-dispatching, so isTrusted stays true. Browser-native shortcuts are unchanged
// (Ctrl+C still copies on Windows).
//
// installModifierSwap is serialised and injected, so it must stay self-contained.

export function installModifierSwap(): void {
  const G = globalThis as Record<string, any>;
  if (G.__crossosModifiers || typeof KeyboardEvent === 'undefined') return;
  Object.defineProperty(G, '__crossosModifiers', { value: true });

  const SWAP_KEY: Record<string, string> = { Control: 'Meta', Meta: 'Control' };
  const SWAP_CODE: Record<string, string> = {
    ControlLeft: 'MetaLeft', ControlRight: 'MetaRight', MetaLeft: 'ControlLeft', MetaRight: 'ControlRight', OSLeft: 'ControlLeft', OSRight: 'ControlRight',
  };
  const trusted = (e: Event) => e.isTrusted;

  const swapGetter = (proto: object, name: string, map: (value: any, self: any, original: () => any) => any) => {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    if (!d?.get) return;
    const get = d.get;
    Object.defineProperty(proto, name, { ...d, get(this: Event) { return trusted(this) ? map(get.call(this), this, () => get.call(this)) : get.call(this); } });
  };

  const swapModifiers = (proto: Record<string, any>) => {
    const ctrl = Object.getOwnPropertyDescriptor(proto, 'ctrlKey')?.get;
    const meta = Object.getOwnPropertyDescriptor(proto, 'metaKey')?.get;
    if (!ctrl || !meta) return;
    swapGetter(proto, 'ctrlKey', (_v, self) => meta.call(self));
    swapGetter(proto, 'metaKey', (_v, self) => ctrl.call(self));
    const gms = proto.getModifierState;
    if (typeof gms === 'function') {
      proto.getModifierState = new Proxy(gms, {
        apply: (t, self, args) => Reflect.apply(t, self, self && trusted(self) && SWAP_KEY[args[0]] ? [SWAP_KEY[args[0]]] : args),
      });
    }
  };

  swapModifiers(KeyboardEvent.prototype as never);
  swapModifiers(MouseEvent.prototype as never); // also covers PointerEvent, WheelEvent, DragEvent
  if (typeof TouchEvent !== 'undefined') swapModifiers(TouchEvent.prototype as never);
  swapGetter(KeyboardEvent.prototype, 'key', (v) => SWAP_KEY[v] ?? v);
  swapGetter(KeyboardEvent.prototype, 'code', (v) => SWAP_CODE[v] ?? v);
}

export function modifierSwapScript(): string {
  return `(${installModifierSwap.toString()})();`;
}
