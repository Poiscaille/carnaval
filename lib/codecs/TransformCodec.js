const Codec = require('./Codec');
const Domain = require('../Domain');
const {propsOf, isDate, isClass, isNil, isThenable} = require('../types');

const NONE = Object.freeze({});
const EMPTY_ARRAY = Object.freeze([]);

// Parts of a schema without any transform depend only on (Type, permissions, normalize): every mapper shares them.
const sharedPlans = new Map();

function sharedPlansFor(key) {
    let plans = sharedPlans.get(key);
    if (!plans) {
        plans = new WeakMap();
        sharedPlans.set(key, plans);
    }
    return plans;
}

function identity(value) {
    return value;
}

function nilOr(run) {
    return (value, context) => isNil(value) ? value : run(value, context);
}

function mapArray(value, should, item, context) {
    if (!Array.isArray(value)) {
        if (value) {
            return value.map(() => undefined); // throws on a value without map, as it always did
        }
        value = EMPTY_ARRAY;
    }
    const result = new Array(value.length);
    for (let i = 0; i < value.length; i++) {
        result[i] = should ? item(value[i], context) : undefined;
    }
    return result;
}

// The schema is compiled once into one function per prop, chosen up front (identity, cast, class, array, set / get):
// decoding and encoding then run synchronously, without a Promise per prop.
class TransformCodec extends Codec {
    _reset() {
        this._decoder = null;
        this._encoder = null;
        this._decodePlans = new WeakMap();
        this._encodePlans = new WeakMap();
    }
    _prepare() {
        if (this._decoder === null) {
            this._decoder = this._decodeObjectPlan(propsOf(this.Clazz), this.schema || NONE, this.Clazz.name);
        }
        if (this._encoder === null) {
            this._encoder = this._encodeObjectPlan(propsOf(this.Clazz), this.schema || NONE, this.Clazz.name);
        }
    }

    decode(json, original) {
        this._prepare();
        const context = {original: original === undefined ? json : original};
        if (Array.isArray(json)) {
            const result = new Array(json.length);
            for (let i = 0; i < json.length; i++) {
                result[i] = this._decodeRoot(json[i], context);
            }
            return result;
        }
        return this._decodeRoot(json, context);
    }
    _decodeRoot(json, context) {
        const plan = this._decoder;
        return Domain._construct(this.Clazz, plan.run(json, context), plan.fresh);
    }
    _decodeObjectPlan(props, transform, path) {
        const fields = [];
        // keys whose decoded value is new and referenced nowhere else: the constructor's Domain.assign keeps it as is
        const fresh = new Set();
        Object.keys(props).forEach(key => {
            const fieldTransform = transform[key];
            if (!this._shouldDecode(fieldTransform)) {
                return;
            }
            const decoder = this._decodeValue(props[key], fieldTransform, `${path}.${key}`);
            fields.push({key, alias: this._alias(fieldTransform, key), run: decoder.run});
            if (decoder.fresh) {
                fresh.add(key);
            }
        });
        const run = (json, context) => {
            const result = {};
            for (let i = 0; i < fields.length; i++) {
                const field = fields[i];
                result[field.key] = field.run(json ? json[field.alias] : undefined, context);
            }
            return result;
        };
        return {run, fresh, allFresh: fresh.size === fields.length};
    }
    _decodeValue(Type, transform, path) {
        transform = transform || NONE;
        if (transform.set && !Array.isArray(transform)) {
            return {run: this._custom(transform.set, 'set', path), fresh: false};
        }
        if (Array.isArray(Type)) {
            const should = this._shouldDecode(transform);
            const item = this._decodeValue(Type[0], transform[0], `${path}[]`);
            return {run: (value, context) => mapArray(value, should, item.run, context), fresh: item.fresh};
        }
        if (transform instanceof this.MapperClazz) {
            return {run: value => transform._decodeNested(value), fresh: false};
        } else if (transform.set) {
            return {run: this._custom(transform.set, 'set', path), fresh: false};
        }
        const normalize = this.normalize;
        if (isDate(Type)) {
            return {run: normalize ? nilOr(value => value && new Date(value.getTime())) : identity, fresh: true};
        }
        switch (Type) {
            case Object:
                return {run: identity, fresh: true};
            case Boolean:
                return {run: normalize ? nilOr(Boolean) : identity, fresh: true};
            case String:
                return {run: normalize ? nilOr(String) : identity, fresh: true};
            case Number:
                return {run: normalize ? nilOr(value => {
                    const number = Number(value);
                    return Number.isNaN(number) ? value : number;
                }) : identity, fresh: true};
            default:
                if (isClass(Type)) {
                    const plan = this._classPlan(Type, transform, path);
                    return {run: nilOr((value, context) => Domain._construct(Type, plan.run(value, context), plan.fresh)), fresh: true};
                }
                const literal = this._decodeObjectPlan(Type, transform, path);
                return {run: nilOr(literal.run), fresh: literal.allFresh};
        }
    }
    _classPlan(Type, transform, path) {
        const plans = transform === NONE ? sharedPlansFor(`decode:${this.permissions}:${this.normalize}`) : this._decodePlans;
        return this._memo(plans, Type, transform, plan => {
            const compiled = this._decodeObjectPlan(propsOf(Type), transform, path);
            plan.run = compiled.run;
            plan.fresh = compiled.fresh;
        });
    }

    encode(object, original) {
        this._prepare();
        const context = {original: original === undefined ? object : original};
        if (Array.isArray(object)) {
            const result = new Array(object.length);
            for (let i = 0; i < object.length; i++) {
                result[i] = this._encoder(object[i], context);
            }
            return result;
        }
        return this._encoder(object, context);
    }
    _encodeObjectPlan(props, transform, path) {
        const fields = [];
        Object.keys(props).forEach(key => {
            const fieldTransform = transform[key];
            if (!this._shouldEncode(fieldTransform)) {
                return;
            }
            fields.push({key, alias: this._alias(fieldTransform, key), run: this._encodeValue(props[key], fieldTransform, `${path}.${key}`)});
        });
        return (object, context) => {
            const result = {};
            for (let i = 0; i < fields.length; i++) {
                const field = fields[i];
                result[field.alias] = field.run(object ? object[field.key] : undefined, context);
            }
            return result;
        };
    }
    _encodeValue(Type, transform, path) {
        transform = transform || NONE;
        if (transform.get && !Array.isArray(transform)) {
            return this._custom(transform.get, 'get', path);
        }
        if (Array.isArray(Type)) {
            const should = this._shouldEncode(transform);
            const item = this._encodeValue(Type[0], transform[0], `${path}[]`);
            return (value, context) => mapArray(value, should, item, context);
        }
        if (transform instanceof this.MapperClazz) {
            return value => transform._encodeNested(value);
        } else if (transform.get) {
            return this._custom(transform.get, 'get', path);
        }
        if (isDate(Type)) {
            return nilOr(value => value && new Date(value.getTime()));
        }
        switch (Type) {
            case Object:
            case Boolean:
            case String:
            case Number:
                return identity;
            default:
                if (isClass(Type)) {
                    const plans = transform === NONE ? sharedPlansFor(`encode:${this.permissions}`) : this._encodePlans;
                    const plan = this._memo(plans, Type, transform, plan => {
                        plan.run = this._encodeObjectPlan(propsOf(Type), transform, path);
                    });
                    return nilOr((value, context) => plan.run(value, context));
                }
                return nilOr(this._encodeObjectPlan(Type, transform, path));
        }
    }

    // compiled once per (Type, transform); the placeholder is stored first so that recursive types compile once
    _memo(plans, Type, transform, compile) {
        let byTransform = plans.get(Type);
        if (!byTransform) {
            byTransform = new WeakMap();
            plans.set(Type, byTransform);
        }
        let plan = byTransform.get(transform);
        if (!plan) {
            plan = {run: null, fresh: null};
            byTransform.set(transform, plan);
            compile(plan);
        }
        return plan;
    }
    _custom(fn, kind, path) {
        return (value, context) => {
            const result = fn(value, context.original, this.helpers);
            if (isThenable(result)) {
                result.then(undefined, () => undefined); // its rejection must not end the process: the error below reports it
                throw new TypeError(`carnaval: the ${kind} of ${path} returned a Promise; set and get must be synchronous, ` +
                    `asynchronous work belongs in a middleware (afterDecode, afterEncode...)`);
            }
            return result;
        };
    }
}

module.exports = TransformCodec;
