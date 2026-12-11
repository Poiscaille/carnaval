import {propsOf, isPrimitive, isClass, isNil, identity} from './reflect';
import type {AbstractConstructor, Fields, Input, Props, PropsOf} from './types';

type Assign = (value: any) => any;
type Field = {prop: string; Type: any; assign: Assign};
type PropSet = {has(prop: string): boolean};

/** A class made by `Domain.of`: its instances hold the fields its props describe. */
export type DomainClass<P, I = Domain> = {
    new (data?: Input<P>): I & Fields<P> & {readonly props: P};
    prototype: I & Fields<P>;
} & Pick<typeof Domain, 'assign' | 'override' | 'match' | 'of'>;

const EMPTY = Object.freeze({});
const ALL_FRESH: PropSet = Object.freeze({has: () => true});
const plans = new WeakMap<object, Field[]>();
// by prototype of the Type being built, then by prototype of another class given its data: the fields that class adopts
const adoptedByOtherClass = new WeakMap<object, WeakMap<object, boolean[] | null>>();

// Adoption frame. Set only while `Domain._construct` runs `new Type(data)` on a literal whose values were just copied:
// the Domain.assign of that instance takes those values as they are, instead of copying them a second time (see _adopted).
let frameType: any = null;
let frameData: object | null = null;
let frameFresh: PropSet = ALL_FRESH;
let frameTarget: object | null = null;

export class Domain {
    constructor(data?: Record<string, any>) {
        Domain.assign(this, data);
    }

    /** The prop types of the class; a subclass declares its own with `get props()`. */
    get props(): {} {
        return EMPTY;
    }

    /** Copies the props of `data` into `target`, deeply: nested literals, instances and arrays are rebuilt. */
    static assign(target: Record<string, any>, data: Record<string, any> = {}): void {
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

    /** Copies into `data` the props it lacks from `target`, then assigns `data` onto `target`. */
    static override<T extends Record<string, any>, D extends Record<string, any>>(target: T, data: D = {} as D): T & D {
        const props = target.props;
        Object.keys(props).forEach(prop => {
            if (!data.hasOwnProperty(prop)) {
                (data as Record<string, any>)[prop] = this._assignValue(target[prop], props[prop]);
            }
        });
        return Object.assign(target, data);
    }

    /** @internal */
    static _assignValue(value: any, Type: any): any {
        return Domain._assigner(Type)(value);
    }
    // how a value of Type is copied, compiled into a function: the props of a class are compiled once (see _fields)
    private static _assigner(Type: any): Assign {
        if (Array.isArray(Type)) {
            return Domain._arrayAssigner(Type);
        }

        if (isPrimitive(Type)) {
            return identity;
        }

        if (isClass(Type)) {
            // The constructor still receives a literal of its props filled with fresh copies, as it always did;
            // the frame spares its Domain.assign a second copy (each level used to copy its subtree twice: 2^depth).
            let object: Assign | null = null;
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
    private static _arrayAssigner(Type: any[]): Assign {
        const assign = Domain._assigner(Type[0]);
        return value => {
            if (!Array.isArray(value)) {
                return;
            }
            return value.map(assign);
        };
    }
    // copies a literal holding exactly the keys of props; compiled on first use, since classes may reference themselves
    private static _objectAssigner(props: Record<string, any>): Assign {
        let fields: Field[] | null = null;
        return value => {
            fields = fields || Domain._compile(props);
            const object: Record<string, any> = {};
            for (let i = 0; i < fields.length; i++) {
                const field = fields[i];
                object[field.prop] = field.assign(value[field.prop]);
            }
            return object;
        };
    }
    // the props of the target's prototype (its class), compiled once; props set on the target itself are compiled each time
    private static _fields(target: Record<string, any>): Field[] {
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
    private static _compile(props: Record<string, any>): Field[] {
        return Object.keys(props).map(prop => ({prop, Type: props[prop], assign: Domain._assigner(props[prop])}));
    }
    /** @internal `fresh` lists the keys of `data` holding values nobody else references (all keys when omitted) */
    static _construct(Type: any, data: object, fresh?: PropSet | null): any {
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
    private static _adopted(target: object, data: object, fields: Field[]): true | boolean[] | null {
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
    private static _adoptedByOtherClass(prototype: object | null, fields: Field[]): boolean[] | null {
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
            const byField = fields.map(field => declared.has(field.prop) && isSameType(declared.get(field.prop), field.Type));
            adopted = byField.includes(true) ? byField : null;
            byPrototype.set(prototype, adopted);
        }
        return adopted;
    }
    static match(Clazz: any): boolean {
        return (Clazz && Clazz.prototype instanceof Domain) || Clazz === Domain;
    }

    /**
     * A base class whose fields are typed from its props, declared once:
     * `class Line extends Domain.of({quantity: Number, product: Product}) {}`.
     * With `Base`, the class extends it and adds these props to its own.
     * The props are frozen: a subclass extends them with `{...super.props, more: String}`.
     */
    static of<const P extends Props, B extends AbstractConstructor<Domain> = typeof Domain>(props: P, Base?: B): DomainClass<PropsOf<InstanceType<B>> & P, InstanceType<B>> {
        const Parent: any = Base || Domain;
        const merged = freeze(Parent === Domain ? props : Object.assign({}, propsOf(Parent), props));
        const Defined = class extends Parent {};
        Object.defineProperty(Defined.prototype, 'props', {get: () => merged, configurable: true});
        return Defined as any;
    }
}

// the same class, or arrays and literals of the same shape holding the same classes
function isSameType(a: any, b: any): boolean {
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

// a frozen copy of the props tree: literals and arrays are copied, types are kept
function freeze<P>(props: P): P {
    if (Array.isArray(props)) {
        return Object.freeze(props.map(freeze)) as unknown as P;
    }
    if (props && typeof props === 'object') {
        const copy: Record<string, unknown> = {};
        Object.keys(props).forEach(key => {
            copy[key] = freeze((props as Record<string, unknown>)[key]);
        });
        return Object.freeze(copy) as P;
    }
    return props;
}
