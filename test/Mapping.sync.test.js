const {expect} = require('chai');

const {Mapping, Domain} = require('../');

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
    it('decodeSync returns what decode resolves', () => {
        const mapping = Mapping.map(Box);
        const box = mapping.decodeSync(json());

        return mapping.decode(json()).then(expected => {
            expect(box).to.be.instanceOf(Box);
            expect(box.owner).to.be.instanceOf(Owner);
            expect(box.size).to.equal(40);
            expect(box).to.deep.equal(expected);
        });
    });

    it('encodeSync returns what encode resolves', () => {
        const mapping = Mapping.map(Box);
        const box = new Box(json());

        return mapping.encode(box).then(expected => {
            expect(mapping.encodeSync(box)).to.deep.equal(expected);
        });
    });

    it('decodeSync and encodeSync handle lists and middlewares', () => {
        const mapping = Mapping.map(Box)
        .afterDecode((box, original) => {
            box.original = original.label;
        })
        .afterEncode(json => Object.assign(json, {encoded: true}));

        const boxes = mapping.decodeSync([json(), json()]);

        expect(boxes.length).to.equal(2);
        expect(boxes[1].original).to.equal('box');
        expect(mapping.encodeSync(boxes)[1].encoded).to.equal(true);
    });

    it('encodes keys in the order of props', () => {
        const encoded = Mapping.map(Box).encodeSync(new Box(json()));

        expect(Object.keys(encoded)).to.deep.equal(['label', 'size', 'owner', 'tags', 'owners', 'dimensions']);
    });

    it('rejects a set returning a Promise', () => {
        const mapping = Mapping.map(Box).with({owner: {name: {set: value => Promise.resolve(value)}}});

        return expectRejection(mapping.decode(json()), /the set of Box\.owner\.name returned a Promise/);
    });

    it('rejects an async get', () => {
        const mapping = Mapping.map(Box).with({owners: [{name: {get: async value => value}}]});

        return expectRejection(mapping.encode(new Box(json())), /the get of Box\.owners\[\]\.name returned a Promise/);
    });

    it('does not leave a rejected Promise unhandled', () => {
        const unhandled = [];
        const listener = reason => unhandled.push(reason);
        process.on('unhandledRejection', listener);

        const mapping = Mapping.map(Box).with({label: {set: () => Promise.reject(new Error('lookup failed'))}});

        return expectRejection(mapping.decode(json()), /returned a Promise/)
        .then(() => new Promise(resolve => setTimeout(resolve, 10)))
        .then(() => {
            process.removeListener('unhandledRejection', listener);
            expect(unhandled).to.deep.equal([]);
        });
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

    it('throws in decodeSync when a middleware returns a Promise', () => {
        const mapping = Mapping.map(Box).afterDecode(box => Promise.resolve(box));

        expect(() => mapping.decodeSync(json())).to.throw(TypeError, /middleware returned a Promise in decodeSync/);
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

    it('runs a nested mapper and its middlewares', () => {
        const ownerMapping = Mapping.map(Owner)
        .with({name: {alias: 'fullname'}})
        .afterDecode(owner => {
            owner.name = `${owner.name}!`;
        });
        const mapping = Mapping.map(Box).with({owner: ownerMapping});

        return mapping.decode({owner: {fullname: 'Joe'}}).then(box => {
            expect(box.owner).to.be.instanceOf(Owner);
            expect(box.owner.name).to.equal('Joe!');
            return mapping.encode(box);
        }).then(encoded => {
            expect(encoded.owner).to.deep.equal({fullname: 'Joe!', since: undefined});
        });
    });

    it('rejects a nested mapper whose middleware returns a Promise', () => {
        const ownerMapping = Mapping.map(Owner).afterDecode(owner => Promise.resolve(owner));
        const mapping = Mapping.map(Box).with({owner: ownerMapping});

        return expectRejection(mapping.decode(json()), /a mapper nested in a schema/);
    });

    it('recompiles when the mapper is configured again', () => {
        const mapping = Mapping.map(Box);
        expect(mapping.decodeSync(json()).label).to.equal('box');

        mapping.with({label: {set: value => value.toUpperCase()}});
        expect(mapping.decodeSync(json()).label).to.equal('BOX');

        mapping.defaults({permissions: '--'});
        expect(mapping.decodeSync(json()).size).to.equal(undefined);
        expect(mapping.decodeSync(json()).label).to.equal('BOX');

        mapping.normalize(false);
        mapping.defaults({permissions: 'rw'});
        expect(mapping.decodeSync(json()).size).to.equal('40');
    });

    it('keeps mappers of the same class independent', () => {
        const aliased = Mapping.map(Box).with({owner: {name: {alias: 'fullname'}}});
        const plain = Mapping.map(Box);

        expect(aliased.decodeSync({owner: {fullname: 'Joe'}}).owner.name).to.equal('Joe');
        expect(plain.decodeSync({owner: {fullname: 'Joe'}}).owner.name).to.equal(undefined);
        expect(plain.decodeSync({owner: {name: 'Jack'}}).owner.name).to.equal('Jack');
    });

    it('handles recursive types', () => {
        class Node extends Domain {
            get props() {
                return {name: String, children: [Node]};
            }
        }
        const mapping = Mapping.map(Node).with({children: [{name: {alias: 'label'}}]});
        const node = mapping.decodeSync({name: 'a', children: [{label: 'b', children: [{name: 'c'}]}]});

        expect(node.children[0]).to.be.instanceOf(Node);
        expect(node.children[0].name).to.equal('b');
        expect(node.children[0].children[0].name).to.equal('c');
        expect(mapping.encodeSync(node).children[0]).to.deep.equal({label: 'b', children: [{name: 'c', children: []}]});
    });

    it('keeps the behaviours code relies on', () => {
        class Holder extends Domain {
            get props() {
                return {flag: Boolean, count: Number, list: [String], owner: Owner};
            }
        }
        const mapping = Mapping.map(Holder).with({owner: Mapping.map(Owner)});
        const holder = mapping.decodeSync({flag: 'false', count: 'abc'});

        expect(holder.flag).to.equal(true);
        expect(holder.count).to.equal('abc');
        expect(holder.list).to.deep.equal([]);
        expect(holder.owner).to.be.instanceOf(Owner);
        expect(() => mapping.decodeSync({owner: {since: '2017-01-01'}})).to.throw(TypeError);
    });

    it('takes set: true and get: true as visible, without custom transform', () => {
        const mapping = Mapping.map(Box)
        .defaults({permissions: '--'})
        .with({label: {set: true, get: true}, size: {set: true, get: false}, tags: {get: true}});
        const box = mapping.decodeSync(json());

        expect(box.label).to.equal('box');
        expect(box.size).to.equal(40);
        expect(box.tags).to.deep.equal(['a']);
        expect(box.owner).to.equal(undefined);
        expect(mapping.encodeSync(new Box(json()))).to.deep.equal({label: 'box', tags: ['a']});
    });
});
