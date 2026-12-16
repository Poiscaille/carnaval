const PRIMITIVES = new Set([Object, Boolean, String, Number]);
// the native prototype, even when this module is loaded while Date is replaced by a subclass
const DATE_PROTOTYPE = rootPrototype(Date.prototype);
const propsCache = new WeakMap();

// props is read once per class: a `get props()` returns a new literal on each call
function propsOf(Type) {
    let props = propsCache.get(Type);
    if (props === undefined) {
        props = (Type.prototype && Type.prototype.props) || {};
        propsCache.set(Type, props);
    }
    return props;
}

// a date by its prototype, not its identity: a mocked Date (mockdate shares the prototype, fake timers extend it)
// is not the Date held by props read and plans compiled before, which stay cached
function isDate(Type) {
    return typeof Type === 'function' && !!Type.prototype && (Type.prototype === DATE_PROTOTYPE || DATE_PROTOTYPE.isPrototypeOf(Type.prototype));
}

function rootPrototype(prototype) {
    let root = prototype;
    while (Object.getPrototypeOf(root) && Object.getPrototypeOf(root) !== Object.prototype) {
        root = Object.getPrototypeOf(root);
    }
    return root;
}

function isPrimitive(Type) {
    return PRIMITIVES.has(Type) || isDate(Type);
}

function isClass(Type) {
    return !isPrimitive(Type) && typeof Type === 'function' && !!Type.prototype && !!Type.prototype.constructor.name;
}

function isNil(value) {
    return value === undefined || value === null;
}

function isThenable(value) {
    return value !== null && (typeof value === 'object' || typeof value === 'function') && typeof value.then === 'function';
}

function identity(value) {
    return value;
}

module.exports = {propsOf, isDate, isPrimitive, isClass, isNil, isThenable, identity};
