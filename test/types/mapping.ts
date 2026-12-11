// Type tests: compiled by `tsc -p test/types`, never run. A `@ts-expect-error` fails the build when its line compiles.
import {Domain, Mapping, Mapper, Mask} from '../..';
import type {Clazz, Schema, Touched, TouchedOf} from '../..';

const expectType = <T>(_value: T): void => undefined;

class Place extends Domain.of({_id: String, label: String, closing: {from: Date, to: Date}}) {}
class Line extends Domain.of({quantity: Number, label: String}) {}
class Sale extends Domain.of({_id: String, createdAt: Date, place: Place, lines: [Line], tags: [String], total: Number}) {}

const dateTransform = {set: (value: string) => value ? new Date(value) : undefined, get: (value: Date | undefined) => value && value.toISOString()};
const readonlyTransform = {set: false as const};

// Schemas: keys, transforms, nested schemas, items of arrays, nested mappers

const placeMapping = Mapping.map(Place).with({_id: {alias: 'id'}}).afterDecode(place => place);
const mapping = Mapping.map(Sale).with({
    _id: {alias: 'id'},
    createdAt: readonlyTransform,
    place: placeMapping,
    lines: [{label: {alias: 'name'}, quantity: {set: value => Number(value)}}],
    tags: [{get: value => value && value.toUpperCase()}],
    total: {get: (value, object) => [value, object]}
});
Mapping.map(Sale).with({place: {closing: {from: dateTransform, to: dateTransform}}, tags: {set: () => ['a']}});
Mapping.map(Sale).defaults({permissions: '--'}).with({_id: {}, place: {label: {}}});

// @ts-expect-error unknown key
Mapping.map(Sale).with({nope: {set: false}});
// @ts-expect-error unknown nested key
Mapping.map(Sale).with({place: {nope: {}}});
// @ts-expect-error set must give the prop type
Mapping.map(Sale).with({total: {set: () => 'a'}});
// @ts-expect-error unknown permissions
Mapping.map(Sale).defaults({permissions: 'rx'});

// decode / encode

async function decoding(json: object, jsons: object[]) {
    expectType<Sale>(await mapping.decode(json));
    expectType<Sale[]>(await mapping.decode(jsons));
    expectType<Sale>(mapping.decodeSync(json));
    expectType<Sale[]>(mapping.decodeSync(jsons));
    expectType<Record<string, any>>(await mapping.encode(new Sale()));
    expectType<Record<string, any>[]>(mapping.encodeSync([new Sale()]));
}

// Generics and names poiscaille uses

type SaleJson = {id: string};
const typed: Mapper<Sale, SaleJson> = Mapping.map<Sale, SaleJson>(Sale);
async function typedOutput() {
    expectType<SaleJson>(await typed.encode(new Sale()));
}
const untyped: Mapper<unknown, Record<string, unknown>> = Mapping.map(Object);
class SaleViewMapping {
    static map(clazz: Clazz<Sale>) {
        return Mapping.map(clazz).with({_id: {alias: 'id'}});
    }
}
expectType<Mapper<Sale>>(SaleViewMapping.map(Sale));

// Middlewares and providers

Mapping.map(Sale)
.beforeDecode(json => ({...json, id: String(json.id)}))
.afterDecode((sale, json) => {
    expectType<Sale>(sale);
    return json ? sale : undefined;
})
.afterEncode(async json => json)
.providers({upperCase: (value: string) => value.toUpperCase()})
.with({tags: [{get: (value, object, providers) => value && providers.upperCase(value)}]});

// Masks

const touched: TouchedOf<Sale['props']> = Mask.cover(Sale).with({createdAt: true, place: {label: true}}).settle(new Sale(), new Sale());
expectType<Touched | undefined>(touched.lines);
Mask.cover(Sale).except({_id: false, lines: [{quantity: false}]});
// @ts-expect-error unknown key in a mask
Mask.cover(Sale).with({nope: true});

export const schema: Schema<Sale['props']> = {lines: [{label: {alias: 'name'}}]};
export {decoding, typedOutput, untyped};
