import type {Mapper} from './Mapper';
import type {Masker} from './Masker';

export type Constructor<C = unknown> = new (...args: any[]) => C;
export type AbstractConstructor<C = unknown> = abstract new (...args: any[]) => C;
export type Clazz<C> = Constructor<C> & {prototype: C};

/** Keys of a domain object that are not data. */
export type RequiredProps = '_id' | 'props' | 'rules';
export type RequiredRule = {required: boolean};

export type Primitive = StringConstructor | NumberConstructor | BooleanConstructor | DateConstructor | ObjectConstructor;
/** A prop type: `String`, `Number`, `Boolean`, `Date`, `Object`, a class, `[Type]` or a literal of prop types. */
export type PropType = Primitive | AbstractConstructor | readonly PropType[] | {readonly [key: string]: PropType};
export type Props = {readonly [key: string]: PropType};

/** The value of a prop type: `String` → `string`, `[Line]` → `Line[]`, `{city: String}` → `{city?: string}`. */
export type Infer<P> =
    P extends StringConstructor ? string :
    P extends NumberConstructor ? number :
    P extends BooleanConstructor ? boolean :
    P extends DateConstructor ? Date :
    P extends ObjectConstructor ? any :
    P extends readonly (infer I)[] ? Infer<I>[] :
    P extends AbstractConstructor<infer I> ? I :
    P extends object ? Fields<P> :
    never;

/** The fields that props describe; any of them may be missing. */
export type Fields<P> = {-readonly [K in keyof P]?: Infer<P[K]>};

/** The props of a class instance, as its `props` getter returns them (index signatures left out). */
export type PropsOf<T> = T extends {readonly props: infer P} ? KnownKeys<P> : never;
type KnownKeys<P> = {[K in keyof P as string extends K ? never : number extends K ? never : K]: P[K]};

/** What a constructor accepts: literals or instances, at any depth. */
export type Input<P> = {[K in keyof P]?: InputOf<P[K]> | null};
type InputOf<P> =
    P extends Primitive ? Infer<P> :
    P extends readonly (infer I)[] ? InputOf<I>[] :
    P extends AbstractConstructor<infer I> ? I | Input<PropsOf<I>> :
    P extends object ? Input<P> :
    never;

export type Permissions = 'rw' | 'r-' | '-w' | '--';

/**
 * Transform of a prop: renaming, visibility (`false` hides it) and custom decoding (`set`) and encoding (`get`),
 * both synchronous.
 */
export type Transform<V = any, H = any> = {
    alias?: string;
    set?: boolean | ((value: any, original: any, providers: H) => V | null | undefined);
    get?: boolean | ((value: V | undefined, original: any, providers: H) => unknown);
};

/** Schema of a mapping: a transform, a nested schema or a nested mapping per prop; `[...]` targets the items of an array. */
export type Schema<P, H = any> = {[K in keyof P]?: FieldSchema<P[K], H>};
type FieldSchema<P, H> = P extends readonly (infer I)[]
    ? Transform<Infer<P>, H> | readonly FieldSchema<I, H>[]
    : Transform<Infer<P>, H> | Mapper<any, any, any> | (NestedSchema<P, H> & {alias?: string});
type NestedSchema<P, H> =
    P extends Primitive ? never :
    P extends AbstractConstructor<infer I> ? Schema<PropsOf<I>, H> :
    P extends object ? Schema<P, H> :
    never;

/**
 * A middleware gets the value, the original json / object and the providers.
 * It may return a new value (or its Promise), or nothing to keep the value.
 */
export type Middleware<V, O, H> = (value: V, original: O, providers: H) => unknown;

/** Schema of a mask: `true` takes the source value, `false` keeps the destination value (with `except`). */
export type MaskSchema<P> = {[K in keyof P]?: MaskField<P[K]>};
type MaskField<P> =
    P extends readonly (infer I)[] ? MaskField<I> | readonly MaskField<I>[] :
    P extends Primitive ? boolean :
    boolean | Masker<any> | (P extends AbstractConstructor<infer I> ? MaskSchema<PropsOf<I>> : P extends object ? MaskSchema<P> : never);

/** What `settle` reports as changed: `true`, a nested report, or one entry per array item (`false` when unchanged). */
export type Touched = true | {[key: string]: Touched} | (Touched | false)[];
/** The report of `settle` for props `P`: it follows their shape. */
export type TouchedOf<P> = {[K in keyof P]?: TouchedField<P[K]>};
type TouchedField<P> =
    P extends ObjectConstructor ? Touched :
    P extends Primitive ? true :
    P extends readonly (infer I)[] ? (TouchedField<I> | false)[] :
    P extends AbstractConstructor<infer I> ? TouchedOf<PropsOf<I>> :
    P extends object ? TouchedOf<P> :
    Touched;
