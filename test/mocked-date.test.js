const {expect} = require('chai');

const Domain = require('../lib/Domain');
const Mapping = require('../lib/Mapping');

const RealDate = Date;

const MOCKS = {
    'sharing its prototype, as mockdate does': () => {
        function MockDate(...args) {
            return args.length ? new RealDate(...args) : new RealDate(0);
        }
        MockDate.prototype = RealDate.prototype;
        return MockDate;
    },
    'by a subclass, as fake timers do': () => class FakeDate extends RealDate {
        constructor(...args) {
            super(...(args.length ? args : [0]));
        }
    }
};

Object.keys(MOCKS).forEach(name => {
    const mockDate = () => {
        global.Date = MOCKS[name]();
        return () => {
            global.Date = RealDate;
        };
    };

    describe(`Date replaced by a mock ${name}`, () => {
        const at = new RealDate('2026-11-12T00:00:00.000Z');

        it('keeps a Date prop of a class first built while Date is mocked', () => {
            class Stamp extends Domain {
                get props() {
                    return {at: Date};
                }
            }

            const restore = mockDate();
            let during;
            try {
                during = new Stamp({at});
            } finally {
                restore();
            }
            const after = new Stamp({at});

            expect(during.at.getTime()).to.equal(at.getTime());
            expect(after.at.getTime()).to.equal(at.getTime());
        });

        it('decodes and encodes a Date prop with a mapper first run while Date is mocked', () => {
            class Stamp extends Domain {
                get props() {
                    return {at: Date};
                }
            }
            const stamp = new Stamp({at}); // props read with the real Date
            const mapping = Mapping.map(Stamp);

            const restore = mockDate();
            let decoded;
            let encoded;
            try {
                decoded = mapping.decodeSync({at});
                encoded = mapping.encodeSync(stamp);
            } finally {
                restore();
            }

            expect(decoded.at.getTime()).to.equal(at.getTime());
            expect(encoded.at.getTime()).to.equal(at.getTime());
            expect(mapping.decodeSync({at}).at.getTime()).to.equal(at.getTime());
            expect(mapping.encodeSync(stamp).at.getTime()).to.equal(at.getTime());
        });
    });
});

describe('Date replaced by a subclass while carnaval is loaded', () => {
    it('still recognizes the real Date once restored', () => {
        const modules = Object.keys(require.cache).filter(key => key.includes(`${require('path').sep}lib${require('path').sep}`));
        const cached = modules.map(key => [key, require.cache[key]]);
        modules.forEach(key => delete require.cache[key]);

        global.Date = class FakeDate extends RealDate {};
        let Fresh;
        try {
            Fresh = require('../lib/Domain');
        } finally {
            global.Date = RealDate;
            cached.forEach(([key, module]) => {
                require.cache[key] = module;
            });
        }
        class Stamp extends Fresh {
            get props() {
                return {at: Date};
            }
        }

        expect(new Stamp({at: new RealDate(0)}).at.getTime()).to.equal(0);
    });
});
