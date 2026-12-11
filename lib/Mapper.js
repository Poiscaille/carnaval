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
    // On a list, each middleware runs on every item with original[index]. Runs synchronously until a middleware returns a Promise.
    _hook(event, value, original) {
        if (!this.hooks[event]) {
            return value;
        }
        return this._hookFrom(this.hooks[event], 0, value, original);
    }
    _hookFrom(middlewares, start, value, original) {
        let memo = value;
        for (let index = start; index < middlewares.length; index++) {
            const middleware = middlewares[index];
            if (Array.isArray(memo)) {
                const items = memo;
                const results = items.map((item, i) => middleware(item, original[i], this.helpers));
                const merge = resolved => resolved.map((result, i) => result ? result : items[i]);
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
    encode(object) {
        return this._async(() => this._encode(object));
    }
    decode(json) {
        return this._async(() => this._decode(json));
    }
    // same as encode / decode, without a Promise: throws if a middleware returns one
    encodeSync(object) {
        return this._sync(this._encode(object, true), 'encodeSync');
    }
    decodeSync(json) {
        return this._sync(this._decode(json, true), 'decodeSync');
    }
    _encode(object, sync) {
        return this._then(this._hook('before:encode', object, object), prepared => {
            const json = this.transformCodec.encode(prepared);
            return this._hook('after:encode', json, object);
        }, sync, 'encodeSync');
    }
    _decode(json, sync) {
        return this._then(this._hook('before:decode', json, json), prepared => {
            const object = this.transformCodec.decode(prepared);
            return this._hook('after:decode', object, json);
        }, sync, 'decodeSync');
    }
    // a mapper used in another mapper's schema runs within that synchronous pass
    _encodeNested(object) {
        return this._sync(this._encode(object, true), 'a mapper nested in a schema');
    }
    _decodeNested(json) {
        return this._sync(this._decode(json, true), 'a mapper nested in a schema');
    }
    _then(value, next, sync, caller) {
        if (isThenable(value)) {
            return sync ? this._sync(value, caller) : value.then(next);
        }
        return next(value);
    }
    _sync(value, caller) {
        if (isThenable(value)) {
            value.then(undefined, () => undefined); // its rejection must not end the process: the error below reports it
            throw new TypeError(`carnaval: a middleware returned a Promise in ${caller}, where middlewares must be synchronous`);
        }
        return value;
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
