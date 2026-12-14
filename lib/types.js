function propsOf(Type) {
    return Type.prototype.props || {};
}

function isClass(Type) {
    return ![Object, Boolean, String, Number, Date].includes(Type) && !!Type.prototype && !!Type.prototype.constructor.name;
}

module.exports = {propsOf, isClass};
