const TransformCodec = require('./codecs/TransformCodec');

const {isThenable} = require('./types');

class Mapper {
    constructor(Clazz) {
        this.hooks = {};
        this.helpers = {};

        this.transformCodec = new TransformCodec(Clazz, Mapper);
    }
    with(schema) {
        this.transformCodec.setSchema(schema);
        return this;
    }
    defaults(options) {
        this.transformCodec.setPermissions(options.permissions);
        return this;
    }
    normalize(normalize) {
        this.transformCodec.setNormalize(normalize);
        return this;
    }
    providers(helpers) {
        this.helpers = helpers;
        this.transformCodec.setHelpers(helpers);
        return this;
    }
    beforeEncode(...fn) {
        this.hooks['before:encode'] = fn;
        return this;
    }
    beforeDecode(...fn) {
        this.hooks['before:decode'] = fn;
        return this;
    }
    afterEncode(...fn) {
        this.hooks['after:encode'] = fn;
        return this;
    }
    afterDecode(...fn) {
        this.hooks['after:decode'] = fn;
        return this;
    }
    // Middlewares run in order. Each gets the value, the original and the providers; a falsy result keeps the value.
    // On a list, each middleware runs on every item with original[index]. Runs synchronously until a middleware returns a Promise;
    // the next ones then wait for it, unless a caller requires synchronous middlewares (see _wait).
    _hook(event, value, original, caller) {
        if (!this.hooks[event]) {
            return value;
        }
        return this._hookFrom(this.hooks[event], 0, value, original, caller);
    }
    _hookFrom(middlewares, start, value, original, caller) {
        let memo = value;
        for (let index = start; index < middlewares.length; index++) {
            const middleware = middlewares[index];
            if (!middleware) {
                break; // a missing middleware ends the list, as it always did
            }
            if (Array.isArray(memo)) {
                const items = memo;
                const results = items.map((item, i) => middleware(item, original[i], this.helpers));
                const merge = resolved => resolved.map((result, i) => result ? result : items[i]);
                if (results.some(isThenable)) {
                    return this._wait(Promise.all(results), caller).then(resolved => this._hookFrom(middlewares, index + 1, merge(resolved), original));
                }
                memo = merge(results);
            } else {
                const previous = memo;
                const result = middleware(memo, original, this.helpers);
                if (isThenable(result)) {
                    return this._wait(Promise.resolve(result), caller).then(resolved => this._hookFrom(middlewares, index + 1, resolved ? resolved : previous, original));
                }
                memo = result ? result : memo;
            }
        }
        return memo;
    }
    encode(object) {
        return this._async(() => this._encode(object));
    }
    decode(json) {
        return this._async(() => this._decode(json));
    }
    // same as encode / decode, without a Promise: throws if a middleware returns one
    encodeSync(object) {
        return this._encode(object, 'encodeSync');
    }
    decodeSync(json) {
        return this._decode(json, 'decodeSync');
    }
    _encode(object, caller) {
        return this._then(this._hook('before:encode', object, object, caller), prepared => {
            const json = this.transformCodec.encode(prepared);
            return this._hook('after:encode', json, object, caller);
        });
    }
    _decode(json, caller) {
        return this._then(this._hook('before:decode', json, json, caller), prepared => {
            const object = this.transformCodec.decode(prepared);
            return this._hook('after:decode', object, json, caller);
        });
    }
    // a mapper used in another mapper's schema runs within that synchronous pass
    _encodeNested(object) {
        return this._encode(object, 'a mapper nested in a schema');
    }
    _decodeNested(json) {
        return this._decode(json, 'a mapper nested in a schema');
    }
    _then(value, next) {
        if (isThenable(value)) {
            return value.then(next);
        }
        return next(value);
    }
    // a middleware returned a Promise: the next ones wait for it, unless the caller requires synchronous middlewares
    _wait(promise, caller) {
        if (caller) {
            promise.then(undefined, () => undefined); // its rejection must not end the process: the error below reports it
            throw new TypeError(`carnaval: a middleware returned a Promise in ${caller}, where middlewares must be synchronous`);
        }
        return promise;
    }
    _async(run) {
        try {
            return Promise.resolve(run());
        } catch (error) {
            return Promise.reject(error);
        }
    }
}

module.exports = Mapper;
