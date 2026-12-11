const {PRIMITIVES, propsOf, isClass, isNil} = require('./types');

const EMPTY = Object.freeze({});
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

    static assign(target, data) {
        if (isNil(data)) {
            data = EMPTY;
        }
        const fields = planOf(target);
        if (frameData !== null && frameData === data && (frameTarget === null || frameTarget === target)) {
            // a constructor may assign twice (super(data) then Domain.assign): only this instance adopts, any other copies
            frameTarget = target;
            for (let i = 0; i < fields.length; i++) {
                const field = fields[i];
                const value = data[field.key];
                target[field.key] = frameFresh.has(field.key) ? value : field.assign(value);
            }
            return;
        }
        for (let i = 0; i < fields.length; i++) {
            const field = fields[i];
            target[field.key] = field.assign(data[field.key]);
        }
    }

    static override(target, data = {}) {
        const fields = planOf(target);
        for (let i = 0; i < fields.length; i++) {
            const field = fields[i];
            if (!Object.prototype.hasOwnProperty.call(data, field.key)) {
                data[field.key] = field.assign(target[field.key]);
            }
        }
        return Object.assign(target, data);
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

    static _assignValue(value, Type) {
        return assignerOf(Type)(value);
    }

    static match(Clazz) {
        return (Clazz && Clazz.prototype instanceof Domain) || Clazz === Domain;
    }
}

function planOf(target) {
    if (Object.prototype.hasOwnProperty.call(target, 'props')) {
        return compileFields(target.props || {});
    }
    const Type = target.constructor;
    let fields = plans.get(Type);
    if (fields === undefined) {
        fields = compileFields(propsOf(Type));
        plans.set(Type, fields);
    }
    return fields;
}

function compileFields(props) {
    return Object.keys(props).map(key => ({key, assign: assignerOf(props[key])}));
}

function identity(value) {
    return value;
}

// copies a literal holding exactly `props` keys; compiled on first use, since classes may reference themselves
function literalAssigner(props) {
    let fields = null;
    return value => {
        if (fields === null) {
            fields = compileFields(props);
        }
        const object = {};
        for (let i = 0; i < fields.length; i++) {
            object[fields[i].key] = fields[i].assign(value[fields[i].key]);
        }
        return object;
    };
}

function assignerOf(Type) {
    if (Array.isArray(Type)) {
        const item = assignerOf(Type[0]);
        return value => {
            if (!Array.isArray(value)) {
                return undefined;
            }
            const result = new Array(value.length);
            for (let i = 0; i < value.length; i++) {
                result[i] = item(value[i]);
            }
            return result;
        };
    }
    if (PRIMITIVES.has(Type)) {
        return identity;
    }
    if (isClass(Type)) {
        // The constructor still receives a literal of its props filled with fresh copies, as it always did;
        // the frame spares its Domain.assign a second copy (each level used to copy its subtree twice: 2^depth).
        let literal = null;
        return value => {
            if (isNil(value)) {
                return value;
            }
            literal = literal || literalAssigner(propsOf(Type));
            return Domain._construct(Type, literal(value));
        };
    }
    const literal = literalAssigner(Type);
    return value => isNil(value) ? value : literal(value);
}

module.exports = Domain;
