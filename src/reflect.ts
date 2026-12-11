const PRIMITIVES: ReadonlySet<unknown> = new Set<unknown>([Object, Boolean, String, Number]);
// the native prototype, even when this module is loaded while Date is replaced by a subclass
const DATE_PROTOTYPE: object = rootPrototype(Date.prototype);
const propsCache = new WeakMap<object, any>();

// props is read once per class: a `get props()` returns a new literal on each call
export function propsOf(Type: any): any {
    let props = propsCache.get(Type);
    if (props === undefined) {
        props = (Type.prototype && Type.prototype.props) || {};
        propsCache.set(Type, props);
    }
    return props;
}

// a date by its prototype, not its identity: a mocked Date (mockdate shares the prototype, fake timers extend it)
// is not the Date held by props read and plans compiled before, which stay cached
export function isDate(Type: any): boolean {
    return typeof Type === 'function' && !!Type.prototype && (Type.prototype === DATE_PROTOTYPE || DATE_PROTOTYPE.isPrototypeOf(Type.prototype));
}

function rootPrototype(prototype: object): object {
    let root = prototype;
    while (Object.getPrototypeOf(root) && Object.getPrototypeOf(root) !== Object.prototype) {
        root = Object.getPrototypeOf(root);
    }
    return root;
}

export function isPrimitive(Type: unknown): boolean {
    return PRIMITIVES.has(Type) || isDate(Type);
}

export function isClass(Type: any): boolean {
    return !isPrimitive(Type) && typeof Type === 'function' && !!Type.prototype && !!Type.prototype.constructor.name;
}

export function isNil(value: unknown): value is undefined | null {
    return value === undefined || value === null;
}

export function isThenable(value: any): value is PromiseLike<unknown> {
    return value !== null && (typeof value === 'object' || typeof value === 'function') && typeof value.then === 'function';
}

export function identity<V>(value: V): V {
    return value;
}
