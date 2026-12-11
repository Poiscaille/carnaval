const PRIMITIVES = new Set([Object, Boolean, String, Number, Date]);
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

function isClass(Type) {
    return !PRIMITIVES.has(Type) && typeof Type === 'function' && !!Type.prototype && !!Type.prototype.constructor.name;
}

function isNil(value) {
    return value === undefined || value === null;
}

function isThenable(value) {
    return value !== null && (typeof value === 'object' || typeof value === 'function') && typeof value.then === 'function';
}

module.exports = {PRIMITIVES, propsOf, isClass, isNil, isThenable};
