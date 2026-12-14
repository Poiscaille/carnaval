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
    return ![Object, Boolean, String, Number, Date].includes(Type) && !!Type.prototype && !!Type.prototype.constructor.name;
}

module.exports = {propsOf, isClass};
