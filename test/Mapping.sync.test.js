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

describe('Mapping (synchronous)', () => {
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
