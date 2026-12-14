const {PRIMITIVES, propsOf, isClass, isNil} = require('./types');

const plans = new WeakMap();

class Domain {
    constructor(data) {
        Domain.assign(this, data);
    }

    static assign(target, data = {}) {
        const fields = Domain._fields(target);
        for (let i = 0; i < fields.length; i++) {
            const field = fields[i];
            target[field.prop] = field.assign(data[field.prop]);
        }
    }

    static override(target, data = {}) {
        const props = target.props;
        Object.keys(props).forEach(prop => {
            if (!data.hasOwnProperty(prop)) {
                data[prop] = this._assignValue(target[prop], props[prop]);
            }
        });
        return Object.assign(target, data);
    }

    static _assignValue(value, Type) {
        return Domain._assigner(Type)(value);
    }
    // how a value of Type is copied, compiled into a function: the props of a class are compiled once (see _fields)
    static _assigner(Type) {
        if (Array.isArray(Type)) {
            return Domain._arrayAssigner(Type);
        }

        if (PRIMITIVES.has(Type)) {
            return identity;
        }

        if (isClass(Type)) {
            let object = null;
            return value => {
                if (isNil(value)) {
                    return value;
                }
                object = object || Domain._objectAssigner(propsOf(Type));
                return new Type(object(value));
            };
        }
        const object = Domain._objectAssigner(Type);
        return value => isNil(value) ? value : object(value);
    }
    static _arrayAssigner(Type) {
        const assign = Domain._assigner(Type[0]);
        return value => {
            if (!Array.isArray(value)) {
                return;
            }
            return value.map(assign);
        };
    }
    // copies a literal holding exactly the keys of props; compiled on first use, since classes may reference themselves
    static _objectAssigner(props) {
        let fields = null;
        return value => {
            fields = fields || Domain._compile(props);
            const object = {};
            for (let i = 0; i < fields.length; i++) {
                const field = fields[i];
                object[field.prop] = field.assign(value[field.prop]);
            }
            return object;
        };
    }
    // the props of the target's prototype (its class), compiled once; props set on the target itself are compiled each time
    static _fields(target) {
        const prototype = Object.getPrototypeOf(target);
        if (prototype === null || Object.prototype.hasOwnProperty.call(target, 'props')) {
            return Domain._compile(target.props || {});
        }
        let fields = plans.get(prototype);
        if (fields === undefined) {
            fields = Domain._compile(prototype.props || {});
            plans.set(prototype, fields);
        }
        return fields;
    }
    static _compile(props) {
        return Object.keys(props).map(prop => ({prop, assign: Domain._assigner(props[prop])}));
    }
    static match(Clazz) {
        return (Clazz && Clazz.prototype instanceof Domain) || Clazz === Domain;
    }
}

function identity(value) {
    return value;
}

module.exports = Domain;
