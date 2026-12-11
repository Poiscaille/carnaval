import {TransformCodec} from './codecs/TransformCodec';

import {isThenable} from './reflect';
import type {AbstractConstructor, Middleware, Permissions, PropsOf, Schema} from './types';

type Hook = 'before:encode' | 'before:decode' | 'after:encode' | 'after:decode';
type AnyMiddleware = (value: any, original: any, providers: any) => any;

/**
 * Maps a class to json (`encode`) and back (`decode`).
 * `T` is the class instance, `TOutput` the json (`any` unless given), `H` the providers given to transforms and middlewares.
 */
export class Mapper<T, TOutput = any, H = any> {
    hooks: Partial<Record<Hook, AnyMiddleware[]>>;
    helpers: any;
    transformCodec: TransformCodec;

    constructor(Clazz: AbstractConstructor<T>) {
        this.hooks = {};
        this.helpers = {};

        this.transformCodec = new TransformCodec(Clazz, Mapper);
    }
    with(schema: Schema<PropsOf<T>, H>): this {
        this.transformCodec.setSchema(schema);
        return this;
    }
    defaults(options: {permissions: Permissions}): this {
        this.transformCodec.setPermissions(options.permissions);
        return this;
    }
    normalize(normalize: boolean): this {
        this.transformCodec.setNormalize(normalize);
        return this;
    }
    providers<P extends object>(helpers: P): Mapper<T, TOutput, P> {
        this.helpers = helpers;
        this.transformCodec.setHelpers(helpers);
        return this as unknown as Mapper<T, TOutput, P>;
    }
    beforeEncode(...fn: Middleware<T, T, H>[]): this {
        this.hooks['before:encode'] = fn;
        return this;
    }
    beforeDecode(...fn: Middleware<any, any, H>[]): this {
        this.hooks['before:decode'] = fn;
        return this;
    }
    afterEncode(...fn: Middleware<TOutput, T, H>[]): this {
        this.hooks['after:encode'] = fn;
        return this;
    }
    afterDecode(...fn: Middleware<T, any, H>[]): this {
        this.hooks['after:decode'] = fn;
        return this;
    }
    // Middlewares run in order. Each gets the value, the original and the providers; a falsy result keeps the value.
    // On a list, each middleware runs on every item with original[index]. Runs synchronously until a middleware returns a Promise.
    private _hook(event: Hook, value: any, original: any): any {
        if (!this.hooks[event]) {
            return value;
        }
        return this._hookFrom(this.hooks[event], 0, value, original);
    }
    private _hookFrom(middlewares: AnyMiddleware[], start: number, value: any, original: any): any {
        let memo = value;
        for (let index = start; index < middlewares.length; index++) {
            const middleware = middlewares[index];
            if (Array.isArray(memo)) {
                const items = memo;
                const results = items.map((item, i) => middleware(item, original[i], this.helpers));
                const merge = (resolved: any[]) => resolved.map((result, i) => result ? result : items[i]);
                if (results.some(isThenable)) {
                    return Promise.all(results).then(resolved => this._hookFrom(middlewares, index + 1, merge(resolved), original));
                }
                memo = merge(results);
            } else {
                const previous = memo;
                const result = middleware(memo, original, this.helpers);
                if (isThenable(result)) {
                    return Promise.resolve(result).then(resolved => this._hookFrom(middlewares, index + 1, resolved ? resolved : previous, original));
                }
                memo = result ? result : memo;
            }
        }
        return memo;
    }
    encode(object: readonly T[]): Promise<TOutput[]>;
    encode(object: T | null | undefined): Promise<TOutput>;
    encode(object: any): Promise<any> {
        return this._async(() => this._encode(object));
    }
    decode(json: readonly unknown[]): Promise<T[]>;
    decode(json: unknown): Promise<T>;
    decode(json: unknown): Promise<any> {
        return this._async(() => this._decode(json));
    }
    /** Same as encode, without a Promise: throws if a middleware returns one. */
    encodeSync(object: readonly T[]): TOutput[];
    encodeSync(object: T | null | undefined): TOutput;
    encodeSync(object: any): any {
        return this._sync(this._encode(object, true), 'encodeSync');
    }
    /** Same as decode, without a Promise: throws if a middleware returns one. */
    decodeSync(json: readonly unknown[]): T[];
    decodeSync(json: unknown): T;
    decodeSync(json: unknown): any {
        return this._sync(this._decode(json, true), 'decodeSync');
    }
    private _encode(object: any, sync = false): any {
        return this._then(this._hook('before:encode', object, object), prepared => {
            const json = this.transformCodec.encode(prepared);
            return this._hook('after:encode', json, object);
        }, sync, 'encodeSync');
    }
    private _decode(json: any, sync = false): any {
        return this._then(this._hook('before:decode', json, json), prepared => {
            const object = this.transformCodec.decode(prepared);
            return this._hook('after:decode', object, json);
        }, sync, 'decodeSync');
    }
    /** @internal a mapper used in another mapper's schema runs within that synchronous pass */
    _encodeNested(object: unknown): unknown {
        return this._sync(this._encode(object, true), 'a mapper nested in a schema');
    }
    /** @internal */
    _decodeNested(json: unknown): unknown {
        return this._sync(this._decode(json, true), 'a mapper nested in a schema');
    }
    private _then(value: any, next: (value: any) => any, sync: boolean, caller: string): any {
        if (isThenable(value)) {
            return sync ? this._sync(value, caller) : value.then(next);
        }
        return next(value);
    }
    private _sync(value: any, caller: string): any {
        if (isThenable(value)) {
            value.then(undefined, () => undefined); // its rejection must not end the process: the error below reports it
            throw new TypeError(`carnaval: a middleware returned a Promise in ${caller}, where middlewares must be synchronous`);
        }
        return value;
    }
    private _async(run: () => any): Promise<any> {
        try {
            return Promise.resolve(run());
        } catch (error) {
            return Promise.reject(error);
        }
    }
}
