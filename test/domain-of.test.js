const {expect} = require('chai');

const {Domain, Mapping, Mask} = require('../');

class Product extends Domain.of({name: String, price: Number, tags: [String]}) {
    get label() {
        return `${this.name} (${this.price})`;
    }
}
class Line extends Domain.of({quantity: Number, product: Product, origin: {boat: String}}) {}
class PickableLine extends Domain.of({pickingId: String}, Line) {}

describe('Domain.of', () => {
    it('builds instances holding the props, deeply copied', () => {
        const data = {quantity: 2, product: {name: 'Bar', price: 12, tags: ['fish']}, origin: {boat: 'Le Bateau'}, other: true};
        const line = new Line(data);

        expect(line).to.be.instanceOf(Line);
        expect(line).to.be.instanceOf(Domain);
        expect(line.product).to.be.instanceOf(Product);
        expect(line.product.label).to.equal('Bar (12)');
        expect(line.other).to.equal(undefined);
        expect(line.product.tags).to.not.equal(data.product.tags);
        expect(Object.keys(line)).to.deep.equal(['quantity', 'product', 'origin']);
    });

    it('decodes and encodes through a mapping', () => {
        const mapping = Mapping.map(Line).with({product: {name: {alias: 'label'}}});
        const line = mapping.decodeSync({quantity: '2', product: {label: 'Bar'}});

        expect(line.quantity).to.equal(2);
        expect(line.product).to.be.instanceOf(Product);
        expect(line.product.name).to.equal('Bar');
        expect(mapping.encodeSync(line).product).to.deep.equal({label: 'Bar', price: undefined, tags: []});
    });

    it('extends a base class with more props', () => {
        const line = new PickableLine({quantity: 1, pickingId: 'a', product: {name: 'Bar'}});

        expect(line).to.be.instanceOf(Line);
        expect(line.pickingId).to.equal('a');
        expect(line.product).to.be.instanceOf(Product);
        expect(Object.keys(line.props)).to.deep.equal(['quantity', 'product', 'origin', 'pickingId']);
        expect(Object.keys(new Line().props)).to.deep.equal(['quantity', 'product', 'origin']);
    });

    it('extends a classic base class', () => {
        class Friend extends Domain {
            get props() {
                return {name: String};
            }
        }
        class BestFriend extends Domain.of({since: Date}, Friend) {}
        const since = new Date(0);

        expect(new BestFriend({name: 'Joe', since})).to.deep.include({name: 'Joe', since});
    });

    it('freezes its props, which a subclass extends by spreading them', () => {
        class Extended extends Line {
            get props() {
                return {...super.props, note: String};
            }
        }
        class Mutating extends Line {
            get props() {
                const props = super.props;
                props.note = String;
                return props;
            }
        }

        expect(new Extended({note: 'n', quantity: 1})).to.deep.include({note: 'n', quantity: 1});
        expect(() => new Mutating()).to.throw(TypeError);
        expect(Object.isFrozen(new Line().props.origin)).to.equal(true);
    });

    it('keeps the props given to it untouched', () => {
        const props = {name: String, details: {size: Number}};
        Domain.of(props);

        expect(Object.isFrozen(props)).to.equal(false);
        expect(Object.isFrozen(props.details)).to.equal(false);
    });

    it('works with masks', () => {
        const line = new Line({quantity: 1, origin: {boat: 'A'}});
        const touched = Mask.cover(Line).with({quantity: true}).settle(line, new Line({quantity: 2, origin: {boat: 'B'}}));

        expect(line.quantity).to.equal(2);
        expect(touched).to.deep.equal({origin: {boat: true}});
    });
});
