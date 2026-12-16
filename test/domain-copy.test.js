const {expect} = require('chai');

const Domain = require('../lib/Domain');
const Mapping = require('../lib/Mapping');

const built = {};
const count = name => {
    built[name] = (built[name] || 0) + 1;
};

class Leaf extends Domain {
    constructor(data) {
        super(data);
        count('Leaf');
    }
    get props() {
        return {value: Number, at: Date, tags: [String]};
    }
}
class Branch extends Domain {
    constructor(data) {
        super(data);
        count('Branch');
    }
    get props() {
        return {leaf: Leaf, leaves: [Leaf], meta: {label: String, leaf: Leaf}};
    }
}
class Trunk extends Domain {
    constructor(data) {
        super(data);
        count('Trunk');
    }
    get props() {
        return {branch: Branch};
    }
}
class Root extends Domain {
    constructor(data) {
        super(data);
        count('Root');
    }
    get props() {
        return {trunk: Trunk};
    }
}

const seen = [];
class Arrival extends Domain {
    get props() {
        return {qty: Number};
    }
}
class Slice extends Domain {
    constructor(data = {}) {
        super(data);
        Domain.assign(this, data);
        seen.push({isInstance: data instanceof Domain, extra: data.extra, keys: Object.keys(data)});
        this.copy = new Arrival(data);
    }
    get props() {
        return {qty: Number, tags: [String], arrival: Arrival};
    }
}
class Holder extends Domain {
    get props() {
        return {slice: Slice, slices: [Slice]};
    }
}

const tree = () => ({trunk: {branch: {leaf: {value: 1, tags: ['a']}, leaves: [{value: 2}, {value: 3}], meta: {label: 'm', leaf: {value: 4}}}}});

describe('domain copy', () => {
    beforeEach(() => {
        Object.keys(built).forEach(key => delete built[key]);
        seen.length = 0;
    });

    it('builds each nested instance once on new', () => {
        const root = new Root(tree());
        Object.keys(built).forEach(key => delete built[key]);

        const copy = new Root(root);

        expect(copy.trunk.branch.leaves[1].value).to.equal(3);
        expect(built).to.deep.equal({Root: 1, Trunk: 1, Branch: 1, Leaf: 4});
    });

    it('builds each nested instance once on decode', () => {
        return Mapping.map(Root).decode(tree()).then(root => {
            expect(root.trunk.branch.meta.leaf).to.be.instanceOf(Leaf);
            expect(built).to.deep.equal({Root: 1, Trunk: 1, Branch: 1, Leaf: 4});
        });
    });

    it('copies deeply on new', () => {
        const root = new Root(tree());
        const copy = new Root({...root});

        copy.trunk.branch.leaf.tags.push('z');
        copy.trunk.branch.leaves[0].value = 0;
        copy.trunk.branch.meta.leaf.value = 0;

        expect(copy.trunk).to.not.equal(root.trunk);
        expect(root.trunk.branch.leaf.tags).to.deep.equal(['a']);
        expect(root.trunk.branch.leaves[0].value).to.equal(2);
        expect(root.trunk.branch.meta.leaf.value).to.equal(4);
    });

    it('copies deeply on decode', () => {
        const json = tree();
        return Mapping.map(Root).decode(json).then(root => {
            root.trunk.branch.leaf.tags.push('z');
            root.trunk.branch.meta.label = 'changed';

            expect(json.trunk.branch.leaf.tags).to.deep.equal(['a']);
            expect(json.trunk.branch.meta.label).to.equal('m');
        });
    });

    it('keeps Date by reference, as it always did', () => {
        const at = new Date(0);
        const leaf = new Leaf({at});

        expect(new Leaf(leaf).at).to.equal(at);
    });

    it('gives nested constructors a literal of their props, not the instance', () => {
        const slice = new Slice({qty: 1, tags: ['a'], arrival: {qty: 2}});
        slice.extra = 42;
        seen.length = 0;

        new Holder({slice, slices: [slice]}); // eslint-disable-line no-new

        expect(seen.length).to.equal(2);
        seen.forEach(entry => {
            expect(entry.isInstance).to.equal(false);
            expect(entry.extra).to.equal(undefined);
            expect(entry.keys).to.deep.equal(['qty', 'tags', 'arrival']);
        });
    });

    it('copies into another instance built from the same data inside a constructor', () => {
        const holder = new Holder({slice: {qty: 1, tags: ['a'], arrival: {qty: 2}}});

        expect(holder.slice.copy).to.be.instanceOf(Arrival);
        expect(holder.slice.copy.qty).to.equal(1);
        expect(holder.slice.tags).to.deep.equal(['a']);
    });

    it('copies into an instance of another class built from the data first', () => {
        class Person extends Domain {
            get props() {
                return {name: String};
            }
        }
        class Inner {
            constructor(data) {
                Domain.assign(this, data);
            }
            get props() {
                return {owner: Person};
            }
        }
        class Wrapper {
            constructor(data) {
                this.inner = new Inner(data);
            }
            get props() {
                return {owner: Object};
            }
        }
        class Box extends Domain {
            get props() {
                return {wrapper: Wrapper};
            }
        }

        expect(new Box({wrapper: {owner: {name: 'a'}}}).wrapper.inner.owner).to.be.instanceOf(Person);
    });

    describe('a constructor that builds its parent class from the data first', () => {
        class Item extends Domain {
            get props() {
                return {leaf: Leaf, quantity: Number};
            }
        }
        class PickedItem extends Item {
            constructor(data) {
                const item = new Item(data);
                super({leaf: item.leaf, quantity: item.quantity * 1000});
            }
            get props() {
                return {...super.props, multiplier: Number};
            }
        }
        class Pick extends Domain {
            get props() {
                return {items: [PickedItem]};
            }
        }
        const pick = () => ({items: [{leaf: {value: 1, tags: ['a']}, quantity: 1}]});

        // the parent class adopts the values copied for PickedItem, then super copies them once: not twice
        it('lets the parent class adopt the props it declares with the same type, on new', () => {
            const picked = new Pick(pick()).items[0];

            expect(picked.leaf).to.be.instanceOf(Leaf);
            expect(picked.quantity).to.equal(1000);
            expect(built).to.deep.equal({Leaf: 2});
        });

        it('lets the parent class adopt the props it declares with the same type, on decode', () => {
            return Mapping.map(Pick).decode(pick()).then(decoded => {
                expect(decoded.items[0].leaf.tags).to.deep.equal(['a']);
                expect(built).to.deep.equal({Leaf: 2});
            });
        });

        it('copies into the parent class the props the subclass declares with another type', () => {
            class Person extends Domain {
                get props() {
                    return {name: String};
                }
            }
            class Card extends Domain {
                get props() {
                    return {owner: Person, tags: [String]};
                }
            }
            class RawCard extends Card {
                constructor(data) {
                    const card = new Card(data);
                    super(data);
                    this.card = card;
                }
                get props() {
                    return {owner: Object, tags: [String]};
                }
            }
            class Wallet extends Domain {
                get props() {
                    return {card: RawCard};
                }
            }

            const card = new Wallet({card: {owner: {name: 'a'}, tags: ['t']}}).card;

            expect(card.card.owner).to.be.instanceOf(Person);
            expect(card.owner).to.not.be.instanceOf(Person);
            // the parent class adopted tags: the instance built next copies it
            expect(card.tags).to.deep.equal(['t']);
            expect(card.tags).to.not.equal(card.card.tags);
        });
    });

    it('lets a subclass change what super.props returns', () => {
        class Base extends Domain {
            get props() {
                return {child: {name: String}};
            }
        }
        class Derived extends Base {
            get props() {
                const props = super.props;
                props.child.size = Number;
                return props;
            }
        }

        expect(new Base({child: {name: 'a', size: 1}}).child).to.deep.equal({name: 'a'});
        expect(new Derived({child: {name: 'a', size: 1}}).child).to.deep.equal({name: 'a', size: 1});
        expect(new Base({child: {name: 'a', size: 1}}).child).to.deep.equal({name: 'a'});
    });

    it('handles recursive types', () => {
        class Node extends Domain {
            get props() {
                return {name: String, children: [Node]};
            }
        }
        const node = new Node({name: 'a', children: [{name: 'b', children: [{name: 'c'}]}]});

        expect(node.children[0]).to.be.instanceOf(Node);
        expect(node.children[0].children[0].name).to.equal('c');
        expect(node.children[0].children[0].children).to.equal(undefined);
    });
});
