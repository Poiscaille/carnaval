# Carnaval

Minimalist, zero dependency, encoding / decoding class ↔ json for [node](https://nodejs.org).

```javascript
class Friend {
    constructor(data) {
        Object.assign(this, data);
    }
    get props() {
        return {
            name: String,
            age: Number
        };
    }
}

const Mapping = require('carnaval').Mapping;
const mapping = Mapping.map(Friend);

mapping.decode({name: 'Joe', age: 27}).then(friend => { .. });
mapping.encode(new Friend({name: 'Joe', age: 27})).then(json => { .. });
```

## Installation

This is a [node](https://nodejs.org) module available through the [npm registry](https://www.npmjs.com/).
Before installing, [download and install Node.js](https://nodejs.org/en/download/) 6.0.0 or higher.

```
$ npm install carnaval
```

## Features

* Encode & decode objects with a constructor / class
* Handle deep objects and arrays
* Configurable through middlewares & providers
* Options to mask / merge instances for update scenarios
* Provide a domain class to inherit from
* Fast: each schema is compiled once, each object is built once, decoding and encoding run synchronously
* Typed: TypeScript types included, fields typed from `props`; plain JavaScript works as before

## Usage

**Props**

To properly encode / decode / mask a class, this class should list its attributes through a `props` literal. One key per attribute (_ex. `name`_), one value for this attribute type (_ex. `String`_). Types should be `function` / `constructor`, their names are relevant for deep encoding / decoding.

`props` is read once per class, then reused: it must describe the class, not an instance. A subclass may still build its own from `super.props`. A `Date` prop is recognized by its prototype, not by its identity: a `Date` replaced in tests (mockdate, fake timers) works whenever `props` was first read, before, during or after the mock.

### Mapping

A mapping defines the way a json literal will be mapped to a class object (_with `decode`_) or mapped from it (_with `encode`_). In both cases, this returns a `Promise`. By default, every class' `props` will be duplicated (_deep copy_): a decoded object shares nothing with its json, except the values of `Object` props (_and, with `normalize(false)`, every value kept as it is, `Date` included_).

```javascript
const mapping = Mapping.map(Friend);

mapping.decode({name: 'Joe', age: 27}).then(friend => { /* new Friend({name: 'Joe', age: 27}) */ });
mapping.encode(new Friend({name: 'Joe', age: 27})).then(json => { /* {name: 'Joe', age: 27} */ });
```

`decodeSync` and `encodeSync` do the same without a `Promise`. They throw if a middleware returns a `Promise` (_see middlewares_).

```javascript
const friend = mapping.decodeSync({name: 'Joe', age: 27}); /* new Friend({name: 'Joe', age: 27}) */
const json = mapping.encodeSync(friend); /* {name: 'Joe', age: 27} */
```

Lists are handled the same way: `decode` / `encode` of an array give an array. Encoded keys follow the order of `props`.

A mapping can hide some `props` of its target class on encode, decode, or both.

```javascript
const mapping = Mapping.map(Friend).with({
    age: {set: false}
});

mapping.decode({name: 'Joe', age: 27}).then(friend => { /* new Friend({name: 'Joe'}) */ });
```

```javascript
const mapping = Mapping.map(Friend).with({
    age: {get: false}
});

mapping.encode(new Friend({name: 'Joe', age: 27})).then(json => { /* {name: 'Joe'} */ });
```

A mapping can transform some `props`; `set` is called when decoding to a class object, `get` is called when encoding from it. Both take the prop value as first parameter, the json / object being decoded / encoded as second parameter (_as the `before` middlewares returned it, the whole list when given a list_), and the providers as third parameter (_see providers_). They are called even when the value is missing.

```javascript
const mapping = Mapping.map(Friend).with({
    name: {
        set: (value, json) => value && value.trim(),
        get: (value, object) => value && value.toUpperCase()
    }
});

mapping.decode({name: ' Joe '}).then(friend => { /* new Friend({name: 'Joe'}) */ });
mapping.encode(new Friend({name: 'Joe'})).then(json => { /* {name: 'JOE'} */ });
```

`set` and `get` must be synchronous: if one returns a `Promise`, `decode` / `encode` reject with a `TypeError` naming the prop. Asynchronous work, such as a query or a remote check, belongs in a middleware, which runs once per object instead of once per prop.

**Renaming properties**

A mapping can rename some `props` of its target class.

```javascript
const mapping = Mapping.map(Friend).with({
    name: {alias: 'firstName'}
});

mapping.decode({firstName: 'Joe', age: 27}).then(friend => { /* new Friend({name: 'Joe', age: 27}) */ });
mapping.encode(new Friend({name: 'Joe', age: 27})).then(json => { /* {firstName: 'Joe', age: 27} */ });
```

**Deep properties and arrays**

Sub objects are handled automatically (as literal or as class instance). Array types are handled though a type in brackets (_ex. `[String]`_).

```javascript
class Group {
    constructor(data) {
        Object.assign(this, data);
    }
    get props() {
        return {
            rights: {public: Boolean},
            owner: Friend,
            tags: [String]
        };
    }
}

const mapping = Mapping.map(Group);

mapping.decode({
    rights: {public: true},
    owner: {name: 'Joe', age: 27},
    tags: ['music', 'culture']
}).then(group => {
    // new Group({
    //     rights: {public: true},
    //     owner: new Friend({name: 'Joe', age: 27}),
    //     tags: ['music', 'culture']
    // })
});
```

Sub properties can also be transformed. A transform in brackets applies to each item of an array; without brackets, it applies to the whole array.

```javascript
const mapping = Mapping.map(Group).with({
    owner: {
        name: {
            set: value => value && value.toUpperCase()
        }
    },
    tags: [{
        get: value => value && value.toUpperCase()
    }]
});

mapping.decode({owner: {name: 'Joe'}, tags: ['music']}).then(group => { /* new Group({owner: new Friend({name: 'JOE'}), tags: ['music']}) */ });
mapping.encode(new Group({owner: new Friend({name: 'Joe'}), tags: ['music']})).then(json => { /* {owner: {name: 'Joe'}, tags: ['MUSIC']} */ });
```

**Nested mappings**

A mapping can be given for a prop: its schema and middlewares then apply to that prop. Like `set`, it runs even when the value is missing, and then gives an instance whose props are not set.

```javascript
const ownerMapping = Mapping.map(Friend).with({
    name: {alias: 'fullName'}
});
const mapping = Mapping.map(Group).with({
    owner: ownerMapping
});

mapping.decode({owner: {fullName: 'Joe'}}).then(group => { /* new Group({owner: new Friend({name: 'Joe'})}) */ });
```

A nested mapping runs within the synchronous pass of its parent: its middlewares must not return a `Promise`.

**Middlewares**

Encoding and decoding transforms can be supplemented by middlewares `beforeEncode`, `beforeDecode`, `afterEncode` and `afterDecode`. For example, decoding json may need a validation or a query to a database while encoding an object to json may add some formatted property.

```javascript
const validate = object => {
    if (object.age < 18)
        throw new Error('must be an adult of full age');
};

const formattedName = json => {
    json.formattedName = json.name && json.name.toUpperCase();
};

const mapping = Mapping.map(Friend)
.afterDecode(object => validate(object))
.afterEncode(json => formattedName(json));
```

Middlewares are available **before** and **after** transforms. Before, they receive the json / object given to `decode` / `encode` itself, not a copy: to change it, return a modified copy. After, they work on the proper result. Each one gets the value, the original json / object, and the providers. Calling `afterDecode` (_or any other_) again replaces its middlewares.

They may return nothing, a value or a `Promise`. If they return a value of the `Promise` of a value, this value will be passed to the next middleware and as a transform's result if this was the last middleware. If they don't return any value (_or a falsy one_), the previous value will be passed to the next middleware and as a transform's result if this was the last middleware. If one throws, `decode` / `encode` reject.

On a list, each middleware runs on every item, with the matching item of the original list as second parameter.

With `decodeSync` / `encodeSync`, and within a nested mapping, middlewares must be synchronous: a returned `Promise` throws a `TypeError`.

**Providers**

Helpers can be transmitted to custom get / set and to middlewares through `providers`. Once a provider is configured, it is given to every custom `beforeEncode`, `beforeDecode`, `afterEncode`, `afterDecode`, `get`, and `set`.

```javascript
const mapping = Mapping.map(Friend)
.providers({
    upperCase: value => value.toUpperCase()
})
.afterEncode((json, original, providers) => {
    json.formattedName = providers.upperCase(json.name)
});
```

**Defaults**

Defaults permissions can be configured to avoid repetition. All `props` are read and written if not stated otherwise. Valid flags are `'rw'`, `'r-'`,`'-w'` and `'--'`.

```javascript
const mapping = Mapping.map(Friend)
.defaults({
    permissions: 'r-'
});

mapping.decode({name: 'Joe', age: 27}).then(friend => { /* new Friend() */ });
```

**Casting to primitive**

By default, String, Number, Boolean and Date are parsed. This can be turned off through `normalize`.

```javascript
const mapping = Mapping.map(Friend);
const mappingNotCasted = Mapping.map(Friend).normalize(false);

mapping.decode({age: '27'}).then(friend => { /* new Friend({age: 27}) */ });
mappingNotCasted.decode({age: '27'}).then(friend => { /* new Friend({age: '27'}) */ });
```

Parsing uses `String(value)`, `Number(value)` and `Boolean(value)`: the string `'false'` gives `true`, and a value that is not a number is kept as it is. A Date prop expects a `Date`, which is copied: to read a string, use a `set`. Missing arrays are decoded and encoded as `[]`.

### Mask

Used after mapping json to class, masks ease update scenarios. A mask defines the way an instance can be overriden by another one (of the same type) according to a 'readonly' schema (thus erasing on the new instance the attributes from the original that should not be changed).

```javascript
const mask = Mask.cover(Friend).with({age: true});
const friend = new Friend({name: 'Joe', age: 27});
const touched = mask.settle(friend, new Friend({name: 'Jack', age: 33})); /* settle(destination, source) */

friend; /* {name: 'Joe', age: 33} */
touched; /* {name: true} */
```

With `except`, every prop is copied from the source except those set to `false`.

```javascript
const mask = Mask.cover(Friend).except({age: false});
const friend = new Friend({name: 'Joe', age: 27});
const touched = mask.settle(friend, new Friend({name: 'Jack', age: 33})); /* settle(destination, source) */

friend; /* {name: 'Jack', age: 27} */
touched; /* {age: true} */
```

A `touched` literal is returned a list of the updated attributes.

### Domain

A domain class is supplied optionally to inherit from, in order to ease `props` definition and creation (its constructor copy only defined props in the instance attributes on `new`).

```javascript
const Domain = carnaval.Domain;

class Friend extends Domain {
    get props() {
        return {
            name: String,
            age: Number
        };
    }
}
```

The copy is deep: nested instances, literals and arrays are rebuilt, so `new Friend({...friend})` shares nothing with `friend`, except `Date` and `Object` values, kept as they are. Each nested instance is built once, and its constructor receives a literal of its `props`, holding the very values the instance keeps (_after `super(data)`, `data.items` is `this.items`; a constructor that first builds another instance from `data`, as `new Parent(data)`, gives that one the values of the props it declares with the same type, and the instance gets copies_).

`Domain.of(props)` builds such a class from its props, and `Domain.of(props, Base)` extends `Base` with more props. These props are frozen: a subclass adds its own with `{...super.props, more: String}` (_see TypeScript_).

```javascript
class Line extends Domain.of({quantity: Number, product: Product}) {}
class PickableLine extends Domain.of({pickingId: String}, Line) {}
```

Note that if you declare class properties, you need to override default constructor:
```javascript
const Domain = carnaval.Domain;

class Friend extends Domain {
    name;
    age;

    constructor(data) {
        super();
        Domain.assign(this, data);
    }
    
    get props() {
        return {
            name: String,
            age: Number
        };
    }
}
```

**Domain validation**

A `rules` attributes can be used to define a validation schema. A custom validate implentation can then handle all the checks. An [ajv implentation](./test/extras/validator-ajv.js) is providen as an example.

```javascript
class Friend extends Domain {
    get props() {
        return {
            name: String,
            age: Number
        };
    }
    get rules() {
        return {
            name: {required: true}
        }
    }
}

const mapping = Mapping.map(Friend).afterDecode(object => validate(object));
mapping.decode({}) // depending on validate, this will throw an error
```

### TypeScript

Types are included: there is nothing to install, and plain JavaScript works as before (editors use the types for completion).

With `Domain.of`, fields are declared once, and typed from the props:

```typescript
class Product extends Domain.of({name: String, price: Number, tags: [String]}) {
    get label() {
        return `${this.name} (${this.price})`;
    }
}
class Line extends Domain.of({quantity: Number, product: Product, origin: {boat: String}}) {}

const line = new Line({quantity: 2, product: {name: 'Bar', price: 12}});
line.product?.label; // string | undefined
line.origin?.boat; // string | undefined
new Line({quantity: '2'}); // type error
```

Every field may be missing (_`undefined`_), as when decoding. A class whose props reference itself, or a class in a circular import, keeps the classic style: `Domain.of` reads its props when the class is defined.

With the classic style, declare the fields with `declare`: they then need no constructor (_see the note on class properties_).

```typescript
class Friend extends Domain {
    declare name?: string;
    declare age?: number;

    get props() {
        return {name: String, age: Number};
    }
}
```

In both styles, mappings and masks are typed from the props: an unknown key in a schema, or a `set` that does not give the type of its prop, is a type error. `decode` gives a `Promise<Friend>`, or a `Promise<Friend[]>` for a list.

```typescript
const mapping = Mapping.map(Friend).with({
    name: {alias: 'firstName'},
    age: {set: value => Number(value)}
});
const friend: Friend = mapping.decodeSync({firstName: 'Joe', age: '27'});
```

The json is `any` unless its type is given: `Mapping.map<Friend, FriendJson>(Friend)` types what `encode` gives and what middlewares get. A mask reports with the shape of the props: `Mask.cover(Line).settle(line, source).product?.price` is `true` when the price changed.

`Schema`, `Transform`, `Infer`, `Fields`, `Input`, `PropsOf`, `Clazz` and the other types are exported.

## Upgrading to 0.4.0

* The package is built to `dist/`: a `require('carnaval/lib/...')` no longer works.
* A project that declares its own `declare module "carnaval"` keeps using it, before the included types: remove it to use them.
* `set: true` and `get: true` keep a prop visible, as `{}` does (they threw before).

## Upgrading to 0.3.0

* `set` and `get` must be synchronous. Move asynchronous work to a middleware.
* Middlewares of a mapping nested in a schema must be synchronous.
* Encoded keys follow the order of `props`.
* An error thrown by a middleware rejects the `Promise` returned by `decode` / `encode`, instead of being thrown.
* `decode` / `encode` run synchronously until a middleware returns a `Promise`: changing the json / object after the call no longer changes the result.
* `props` is read once per class: a `props` getter must not depend on the instance.
* The constructor of a nested instance receives the values the instance keeps, no longer a copy of them: after `super(data)`, `data.items` is `this.items`.
* A prop typed with a subclass of `Date` is handled as a `Date`.
