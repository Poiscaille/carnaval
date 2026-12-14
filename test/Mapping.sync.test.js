const {expect} = require('chai');

const Mapping = require('../lib/Mapping');
const Domain = require('../lib/Domain');

class Owner extends Domain {
    get props() {
        return {name: String, since: Date};
    }
}
class Box extends Domain {
    get props() {
        return {label: String, size: Number, owner: Owner, tags: [String], owners: [Owner], dimensions: {width: Number}};
    }
}

const json = () => ({
    label: 'box', size: '40', owner: {name: 'Joe', since: new Date(0)}, tags: ['a'], owners: [{name: 'Jack'}], dimensions: {width: 2}
});

const expectRejection = (promise, pattern) => promise.then(() => {
    throw new Error('expected a rejection');
}, error => {
    expect(error).to.be.instanceOf(TypeError);
    expect(error.message).to.match(pattern);
});

describe('Mapping (synchronous)', () => {
    it('encodeSync returns what encode resolves', () => {
        const mapping = Mapping.map(Box);
        const box = new Box(json());

        return mapping.encode(box).then(expected => {
            expect(mapping.encodeSync(box)).to.deep.equal(expected);
        });
    });

    it('encodes keys in the order of props', () => {
        const encoded = Mapping.map(Box).encodeSync(new Box(json()));

        expect(Object.keys(encoded)).to.deep.equal(['label', 'size', 'owner', 'tags', 'owners', 'dimensions']);
    });

    it('rejects an async get', () => {
        const mapping = Mapping.map(Box).with({owners: [{name: {get: async value => value}}]});

        return expectRejection(mapping.encode(new Box(json())), /the get of Box\.owners\[\]\.name returned a Promise/);
    });

    it('stops encodeSync at the middleware that returns a Promise', () => {
        let next = false;
        const mapping = Mapping.map(Box).afterEncode(json => Promise.resolve(json), () => {
            next = true;
        });

        expect(() => mapping.encodeSync(new Box(json()))).to.throw(TypeError, /a middleware returned a Promise in encodeSync/);
        return new Promise(resolve => setTimeout(resolve)).then(() => {
            expect(next).to.equal(false);
        });
    });

    it('names a nested mapper whose middleware returns a Promise', () => {
        const mapping = Mapping.map(Box).with({owner: Mapping.map(Owner).beforeEncode(owner => Promise.resolve(owner))});

        return expectRejection(mapping.encode(new Box(json())), /a middleware returned a Promise in a mapper nested in a schema/);
    });

    it('takes a schema entry that is not an object as no transform, as it always did', () => {
        const box = new Box(json());

        expect(Mapping.map(Box).with({owner: true, label: 'rw'}).encodeSync(box)).to.deep.equal(Mapping.map(Box).encodeSync(box));
    });

    it('fails on a prop without type only when it holds a value, as it always did', () => {
        class Odd extends Domain {
            get props() {
                return {name: String, extra: undefined};
            }
        }

        expect(Mapping.map(Odd).encodeSync({name: 'a'})).to.deep.equal({name: 'a', extra: undefined});
        expect(() => Mapping.map(Odd).encodeSync({name: 'a', extra: 1})).to.throw(TypeError, /Odd\.extra has no type/);
    });

    it('compiles again after a failed compilation', () => {
        let ready = false;
        class Late extends Domain {
            get props() {
                if (!ready) {
                    throw new Error('not ready');
                }
                return {name: String};
            }
        }
        class Early extends Domain {
            get props() {
                return {late: Late};
            }
        }

        expect(() => Mapping.map(Early).encodeSync({late: {name: 'a'}})).to.throw('not ready');
        ready = true;
        expect(Mapping.map(Early).encodeSync({late: {name: 'a'}})).to.deep.equal({late: {name: 'a'}});
    });

    it('still accepts asynchronous middlewares in decode and encode', () => {
        const mapping = Mapping.map(Box)
        .beforeDecode(json => Promise.resolve(Object.assign({}, json, {label: 'before'})))
        .afterDecode(box => Promise.resolve().then(() => {
            box.checked = true;
        }), box => {
            box.label = `${box.label} after`;
        });

        return mapping.decode([json()]).then(boxes => {
            expect(boxes[0]).to.be.instanceOf(Box);
            expect(boxes[0].label).to.equal('before after');
            expect(boxes[0].checked).to.equal(true);
        });
    });

    it('ends the middlewares at a missing one, as it always did', () => {
        const validate = undefined;
        const mapping = Mapping.map(Box).afterDecode(box => {
            box.label = 'first';
        }, validate, box => {
            box.label = 'never';
        });

        return mapping.decode(json()).then(box => {
            expect(box.label).to.equal('first');
        });
    });

    it('rejects instead of throwing when a middleware throws', () => {
        const mapping = Mapping.map(Box).beforeDecode(() => {
            throw new Error('invalid');
        });
        const promise = mapping.decode(json());

        return promise.then(() => {
            throw new Error('expected a rejection');
        }, error => {
            expect(error.message).to.equal('invalid');
        });
    });
});
