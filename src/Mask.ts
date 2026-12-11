import {Masker} from './Masker';
import type {AbstractConstructor} from './types';

/** A mask settles an instance from another one, in update scenarios: `Mask.cover(Friend).with({age: true})`. */
export class Mask<T = any> extends Masker<T> {
    static cover<T>(Clazz: AbstractConstructor<T>): Mask<T> {
        return new Mask<T>(Clazz);
    }
}
