const {PRIMITIVES, propsOf, isClass, isNil} = require('./types');

const ALL_FRESH = Object.freeze({has: () => true});
const plans = new WeakMap();

// Adoption frame. Set only while `Domain._construct` runs `new Type(data)` on a literal whose values were just copied:
// the Domain.assign of that very instance takes those values as they are, instead of copying them a second time.
let frameData = null;
let frameFresh = null;
let frameTarget = null;

class Domain {
    constructor(data) {
        Domain.assign(this, data);
    }

    static assign(target, data = {}) {
        const fields = Domain._fields(target);
        if (frameData !== null && frameData === data && (frameTarget === null || frameTarget === target)) {
            // a constructor may assign twice (super(data) then Domain.assign): only this instance adopts, any other copies
            frameTarget = target;
            for (let i = 0; i < fields.length; i++) {
                const field = fields[i];
                target[field.prop] = frameFresh.has(field.prop) ? data[field.prop] : field.assign(data[field.prop]);
            }
            return;
        }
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
            // The constructor still receives a literal of its props filled with fresh copies, as it always did;
            // the frame spares its Domain.assign a second copy (each level used to copy its subtree twice: 2^depth).
            let object = null;
            return value => {
                if (isNil(value)) {
                    return value;
                }
                object = object || Domain._objectAssigner(propsOf(Type));
                return Domain._construct(Type, object(value));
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
    // the props of the target's class, compiled once; props set on the target itself are compiled each time
    static _fields(target) {
        if (Object.prototype.hasOwnProperty.call(target, 'props')) {
            return Domain._compile(target.props || {});
        }
        const Type = target.constructor;
        let fields = plans.get(Type);
        if (fields === undefined) {
            fields = Domain._compile(propsOf(Type));
            plans.set(Type, fields);
        }
        return fields;
    }
    static _compile(props) {
        return Object.keys(props).map(prop => ({prop, assign: Domain._assigner(props[prop])}));
    }
    // `fresh` lists the keys of `data` holding values nobody else references (all keys when omitted)
    static _construct(Type, data, fresh) {
        const previousData = frameData;
        const previousFresh = frameFresh;
        const previousTarget = frameTarget;
        frameData = data;
        frameFresh = fresh || ALL_FRESH;
        frameTarget = null;
        try {
            return new Type(data);
        } finally {
            frameData = previousData;
            frameFresh = previousFresh;
            frameTarget = previousTarget;
        }
    }
    static match(Clazz) {
        return (Clazz && Clazz.prototype instanceof Domain) || Clazz === Domain;
    }
}

function identity(value) {
    return value;
}

module.exports = Domain;
