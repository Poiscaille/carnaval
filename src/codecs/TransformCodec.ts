import {Codec} from './Codec';
import {Domain} from '../Domain';
import {propsOf, isDate, isClass, isNil, isThenable, identity} from '../reflect';

type Context = {original: any};
type Run = (value: any, context: Context) => any;
type Decoder = {run: Run; fresh: boolean};
type ObjectDecoder = {run: Run; fresh: Set<string>; allFresh: boolean};
type Plan = {run: Run; fresh: Set<string> | null};
type Plans = WeakMap<object, WeakMap<object, Plan>>;

const NONE: Record<string, any> = Object.freeze({});
// Parts of a schema without any transform depend only on (Type, permissions, normalize): every mapper shares them.
const sharedPlans = new Map<string, Plans>();

// The schema is compiled once into one function per prop, chosen up front (identity, cast, class, array, set / get):
// decoding and encoding then run synchronously, without a Promise per prop.
export class TransformCodec extends Codec {
    declare private _decoder: ObjectDecoder | null;
    declare private _encoder: Run | null;
    declare private _decodePlans: Plans;
    declare private _encodePlans: Plans;

    encode(object: any, original?: any): any {
        original = original || object;

        if (Array.isArray(object)) {
            return object.map(item => this.encode(item, original));
        }

        if (!this._encoder) {
            this._encoder = this.encodeObject(propsOf(this.Clazz), this.schema, this.Clazz.name);
        }
        return this._encoder(object, {original});
    }
    private encodeObject(props: Record<string, any>, transform: Record<string, any>, path: string): Run {
        const fields: {prop: string; alias: string; run: Run}[] = [];
        Object.keys(props).forEach(prop => {
            if (!this._shouldEncode(transform[prop])) {
                return;
            }

            const alias = this._alias(transform[prop], prop);
            fields.push({prop, alias, run: this.encodeValue(props[prop], transform[prop], `${path}.${prop}`)});
        });
        return (object, context) => {
            const result: Record<string, any> = {};
            for (let i = 0; i < fields.length; i++) {
                const field = fields[i];
                result[field.alias] = field.run(object && object[field.prop], context);
            }
            return result;
        };
    }
    private encodeValue(Type: any, transform: any, path: string): Run {
        transform = transformOf(transform);
        if (typeof transform.get === 'function' && !Array.isArray(transform)) {
            return this._custom(transform.get, 'get', path);
        }

        if (Array.isArray(Type)) {
            return this.encodeArrayValue(Type, transform, path);
        }

        if (transform instanceof this.MapperClazz) {
            return value => transform._encodeNested(value);
        } else if (typeof transform.get === 'function') {
            return this._custom(transform.get, 'get', path);
        }

        // a Date replaced by a mock is a Date too (see isDate)
        switch (isDate(Type) ? Date : Type) {
            case Object:
            case Boolean:
            case String:
            case Number:
                return identity;
            case Date:
                return nilOr(value => value && new Date(value.getTime()));
            default:
                if (isClass(Type)) {
                    const plans = transform === NONE ? sharedPlansFor(`encode:${this.permissions}`) : this._encodePlans;
                    const plan = memo(plans, Type, transform, plan => {
                        plan.run = this.encodeObject(propsOf(Type), transform, path);
                    });
                    return nilOr((value, context) => plan.run(value, context));
                }
                if (isNil(Type)) {
                    return missingType(path);
                }
                return nilOr(this.encodeObject(Type, transform, path));
        }
    }
    private encodeArrayValue(Type: any[], transform: any, path: string): Run {
        const should = this._shouldEncode(transform);
        const encode = this.encodeValue(Type[0], transform[0], `${path}[]`);
        return (value, context) => mapArray(value, should, encode, context);
    }
    decode(json: any, original?: any): any {
        original = original || json;

        if (Array.isArray(json)) {
            return json.map(item => this.decode(item, original));
        }

        if (!this._decoder) {
            this._decoder = this.decodeObject(propsOf(this.Clazz), this.schema, this.Clazz.name);
        }
        return Domain._construct(this.Clazz, this._decoder.run(json, {original}), this._decoder.fresh);
    }
    private decodeObject(props: Record<string, any>, transform: Record<string, any>, path: string): ObjectDecoder {
        const fields: {prop: string; alias: string; run: Run}[] = [];
        // props whose decoded value is new and referenced nowhere else: the constructor's Domain.assign keeps it as is
        const fresh = new Set<string>();
        Object.keys(props).forEach(prop => {
            if (!this._shouldDecode(transform[prop])) {
                return;
            }

            const alias = this._alias(transform[prop], prop);

            const decoder = this.decodeValue(props[prop], transform[prop], `${path}.${prop}`);
            fields.push({prop, alias, run: decoder.run});
            if (decoder.fresh) {
                fresh.add(prop);
            }
        });
        const run: Run = (json, context) => {
            const result: Record<string, any> = {};
            for (let i = 0; i < fields.length; i++) {
                const field = fields[i];
                result[field.prop] = field.run(json && json[field.alias], context);
            }
            return result;
        };
        // a literal is kept as it is only if all its props were decoded fresh: copying it writes every prop, as it always did
        return {run, fresh, allFresh: fresh.size === Object.keys(props).length};
    }
    private decodeValue(Type: any, transform: any, path: string): Decoder {
        transform = transformOf(transform);
        if (typeof transform.set === 'function' && !Array.isArray(transform)) {
            return {run: this._custom(transform.set, 'set', path), fresh: false};
        }

        if (Array.isArray(Type)) {
            return this.decodeArrayValue(Type, transform, path);
        }

        if (transform instanceof this.MapperClazz) {
            return {run: value => transform._decodeNested(value), fresh: false};
        } else if (typeof transform.set === 'function') {
            return {run: this._custom(transform.set, 'set', path), fresh: false};
        }

        const normalize = this.normalize;
        // a Date replaced by a mock is a Date too (see isDate)
        switch (isDate(Type) ? Date : Type) {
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
            case Date:
                return {run: normalize ? nilOr(value => value && new Date(value.getTime())) : identity, fresh: true};
            default:
                if (isClass(Type)) {
                    const plan = this._classPlan(Type, transform, path);
                    return {run: nilOr((value, context) => Domain._construct(Type, plan.run(value, context), plan.fresh)), fresh: true};
                }
                if (isNil(Type)) {
                    return {run: missingType(path), fresh: true};
                }
                const object = this.decodeObject(Type, transform, path);
                return {run: nilOr(object.run), fresh: object.allFresh};
        }
    }
    private decodeArrayValue(Type: any[], transform: any, path: string): Decoder {
        const should = this._shouldDecode(transform);
        const decoder = this.decodeValue(Type[0], transform[0], `${path}[]`);
        return {run: (value, context) => mapArray(value, should, decoder.run, context), fresh: decoder.fresh};
    }
    // what is compiled from the schema, the permissions and normalize
    protected _reset(): void {
        this._decoder = null;
        this._encoder = null;
        this._decodePlans = new WeakMap();
        this._encodePlans = new WeakMap();
    }
    private _classPlan(Type: any, transform: any, path: string): Plan {
        const plans = transform === NONE ? sharedPlansFor(`decode:${this.permissions}:${Boolean(this.normalize)}`) : this._decodePlans;
        return memo(plans, Type, transform, plan => {
            const compiled = this.decodeObject(propsOf(Type), transform, path);
            plan.run = compiled.run;
            plan.fresh = compiled.fresh;
        });
    }
    private _custom(fn: (value: any, original: any, helpers: any) => any, kind: 'set' | 'get', path: string): Run {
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

function sharedPlansFor(key: string): Plans {
    let plans = sharedPlans.get(key);
    if (!plans) {
        plans = new WeakMap();
        sharedPlans.set(key, plans);
    }
    return plans;
}

// a schema entry that is not an object (true, 'rw'...) transforms nothing, as it always did
function transformOf(transform: any): any {
    return transform && (typeof transform === 'object' || typeof transform === 'function') ? transform : NONE;
}

// plans stored by the compilation under way: if it fails, they are dropped and the next call compiles them again
let compiling: {byTransform: WeakMap<object, Plan>; transform: object}[] | null = null;

// compiled once per (Type, transform); the placeholder is stored first so that recursive types compile once
function memo(plans: Plans, Type: object, transform: object, compile: (plan: Plan) => void): Plan {
    let byTransform = plans.get(Type);
    if (!byTransform) {
        byTransform = new WeakMap();
        plans.set(Type, byTransform);
    }
    let plan = byTransform.get(transform);
    if (!plan) {
        plan = {run: null as any, fresh: null};
        byTransform.set(transform, plan);
        const outermost = compiling === null;
        compiling = compiling || [];
        compiling.push({byTransform, transform});
        try {
            compile(plan);
        } catch (error) {
            // plans compiled meanwhile may hold this placeholder: all of them go
            if (outermost) {
                compiling.forEach(entry => entry.byTransform.delete(entry.transform));
            }
            throw error;
        } finally {
            if (outermost) {
                compiling = null;
            }
        }
    }
    return plan;
}

// as `(value || []).map(...)` did, without a function per call: a value without map throws
function mapArray(value: any, should: boolean, item: Run, context: Context): any[] {
    if (!Array.isArray(value)) {
        if (value) {
            return value.map(() => undefined);
        }
        value = [];
    }
    const result = new Array(value.length);
    for (let i = 0; i < value.length; i++) {
        result[i] = should ? item(value[i], context) : undefined;
    }
    return result;
}

function nilOr(run: Run): Run {
    return (value, context) => isNil(value) ? value : run(value, context);
}

// a prop whose type is missing (a circular require...) fails only when it holds a value, as it always did
function missingType(path: string): Run {
    return nilOr(() => {
        throw new TypeError(`carnaval: ${path} has no type`);
    });
}
