// Type tests: compiled by `tsc -p test/types`, never run. A `@ts-expect-error` fails the build when its line compiles.
import {Domain, Mapping} from '../..';
import type {RequiredProps, RequiredRule} from '../..';

type Equal<A, B> = (<V>() => V extends A ? 1 : 2) extends (<V>() => V extends B ? 1 : 2) ? true : false;
const expectType = <T>(_value: T): void => undefined;
const assertType = <T extends true>(): void => undefined;

// Domain.of: fields declared once, inferred from props

class Product extends Domain.of({_id: String, name: String, price: Number, tags: [String], available: Boolean, at: Date, extra: Object}) {
    get label(): string {
        return `${this.name} (${this.price})`;
    }
}
class Line extends Domain.of({quantity: Number, product: Product, origin: {boat: String, port: String}}) {
    get total(): number {
        return (this.quantity || 0) * (this.product?.price || 0);
    }
}
class Sale extends Domain.of({_id: String, createdAt: Date, lines: [Line], grid: [[Number]]}) {}

const product = new Product({name: 'Bar', price: 12});
assertType<Equal<typeof product.name, string | undefined>>();
assertType<Equal<typeof product.tags, string[] | undefined>>();
assertType<Equal<typeof product.at, Date | undefined>>();
assertType<Equal<typeof product.available, boolean | undefined>>();
expectType<string>(product.label);

const sale = new Sale({lines: [{quantity: 2, product: {name: 'Bar', price: 12}}, new Line({quantity: 1})]});
assertType<Equal<typeof sale.lines, Line[] | undefined>>();
assertType<Equal<typeof sale.grid, number[][] | undefined>>();
expectType<string | undefined>(sale.lines?.[0].origin?.boat);
expectType<number>(sale.lines![0].total);
expectType<boolean>(sale instanceof Domain);
new Sale();
// @ts-expect-error null throws, as it always did
new Sale(null);

// @ts-expect-error unknown prop
new Sale({nope: 1});
// @ts-expect-error wrong primitive
new Product({price: '12'});
// @ts-expect-error wrong nested literal
new Line({origin: {boat: 1}});
// @ts-expect-error wrong array item
new Sale({lines: [{quantity: 'two'}]});

// Domain.of with a base: the class extends it and adds props

class PickableLine extends Domain.of({pickingId: String}, Line) {}
const pickable = new PickableLine({quantity: 1, pickingId: 'a'});
expectType<number>(pickable.total);
expectType<string | undefined>(pickable.pickingId);
expectType<Line>(pickable);
// @ts-expect-error unknown prop on the extended class
new PickableLine({nope: 1});

// Classic style: fields declared by hand, props inferred from the getter

class Friend extends Domain {
    _id?: string;
    name?: string;
    age?: number;
    get props() {
        return {_id: String, name: String, age: Number};
    }
    static rules(options: RequiredRule) {
        return {name: options};
    }
}
class BestFriend extends Friend {
    since?: Date;
    get props() {
        return {...super.props, since: Date};
    }
}
expectType<{_id: StringConstructor; name: StringConstructor; age: NumberConstructor; since: DateConstructor}>(new BestFriend().props);
Domain.assign(new Friend(), {name: 'Joe'});
expectType<boolean>(Domain.match(Friend));

// What poiscaille builds on top of these types (apps/api/lib/api-types.ts)
type ClassProperties<T> = {[K in keyof T]: T[K] extends (...args: any[]) => any ? never : K}[keyof T];
type RawDomain<T> = Omit<Pick<T, ClassProperties<T>>, RequiredProps> & {_id?: string};
type DomainProps<T extends {props: Record<string, any>}> = Pick<T, keyof T['props']> & Omit<T, RequiredProps>;
const raw: RawDomain<BestFriend> = {name: 'Joe', since: new Date()};
const view: DomainProps<BestFriend> = new BestFriend(raw);
expectType<string | undefined>(view.name);
const ofView: DomainProps<Sale> = new Sale();
expectType<Line[] | undefined>(ofView.lines);

Mapping.map(Product).decodeSync({});
