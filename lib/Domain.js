const {propsOf, isPrimitive, isClass, isNil} = require('./types');

const ALL_FRESH = Object.freeze({has: () => true});
const plans = new WeakMap();
// by prototype of the Type being built, then by prototype of another class given its data: the fields that class adopts
const adoptedByOtherClass = new WeakMap();

// Adoption frame. Set only while `Domain._construct` runs `new Type(data)` on a literal whose values were just copied:
// the Domain.assign of that instance takes those values as they are, instead of copying them a second time (see _adopted).
let frameType = null;
let frameData = null;
let frameFresh = null;
let frameTarget = null;

class Domain {
    constructor(data) {
        Domain.assign(this, data);
    }

    static assign(target, data = {}) {
        const fields = Domain._fields(target);
        const adopted = Domain._adopted(target, data, fields);
        if (adopted === true) {
            for (let i = 0; i < fields.length; i++) {
                const field = fields[i];
                target[field.prop] = frameFresh.has(field.prop) ? data[field.prop] : field.assign(data[field.prop]);
            }
            return;
        }
        for (let i = 0; i < fields.length; i++) {
            const field = fields[i];
            target[field.prop] = adopted !== null && adopted[i] && frameFresh.has(field.prop) ? data[field.prop] : field.assign(data[field.prop]);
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

        if (isPrimitive(Type)) {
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
        return Object.keys(props).map(prop => ({prop, Type: props[prop], assign: Domain._assigner(props[prop])}));
    }
    // `fresh` lists the keys of `data` holding values nobody else references (all keys when omitted)
    static _construct(Type, data, fresh) {
        const previousType = frameType;
        const previousData = frameData;
        const previousFresh = frameFresh;
        const previousTarget = frameTarget;
        frameType = Type;
        frameData = data;
        frameFresh = fresh || ALL_FRESH;
        frameTarget = null;
        try {
            return new Type(data);
        } finally {
            frameType = previousType;
            frameData = previousData;
            frameFresh = previousFresh;
            frameTarget = previousTarget;
        }
    }
    // the fields of target that take the frame's values as they are: true for all of them, an array of booleans by
    // field, or null for none. The instance of Type being built adopts every field; an instance of another class built
    // from the same data (a parent class, often) adopts the fields it declares with the type Type declares, and copies
    // the others into its own types
    static _adopted(target, data, fields) {
        if (frameData === null || frameData !== data || (frameTarget !== null && frameTarget !== target) ||
            Object.prototype.hasOwnProperty.call(target, 'props')) {
            return null;
        }
        const prototype = Object.getPrototypeOf(target);
        const adopted = prototype === frameType.prototype ? true : Domain._adoptedByOtherClass(prototype, fields);
        if (adopted !== null) {
            // a constructor may assign twice (super(data) then Domain.assign): only the first instance assigned adopts
            frameTarget = target;
        }
        return adopted;
    }
    // compared once per pair of classes
    static _adoptedByOtherClass(prototype, fields) {
        if (prototype === null) {
            return null;
        }
        let byPrototype = adoptedByOtherClass.get(frameType.prototype);
        if (byPrototype === undefined) {
            byPrototype = new WeakMap();
            adoptedByOtherClass.set(frameType.prototype, byPrototype);
        }
        let adopted = byPrototype.get(prototype);
        if (adopted === undefined) {
            const declared = new Map(Domain._fields(Object.create(frameType.prototype)).map(field => [field.prop, field.Type]));
            adopted = fields.map(field => declared.has(field.prop) && isSameType(declared.get(field.prop), field.Type));
            adopted = adopted.includes(true) ? adopted : null;
            byPrototype.set(prototype, adopted);
        }
        return adopted;
    }
    static match(Clazz) {
        return (Clazz && Clazz.prototype instanceof Domain) || Clazz === Domain;
    }
}

function identity(value) {
    return value;
}

// the same class, or arrays and literals of the same shape holding the same classes
function isSameType(a, b) {
    if (a === b) {
        return true;
    }
    if (Array.isArray(a) || Array.isArray(b)) {
        return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((type, i) => isSameType(type, b[i]));
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length &&
            keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && isSameType(a[key], b[key]));
    }
    return false;
}

module.exports = Domain;
