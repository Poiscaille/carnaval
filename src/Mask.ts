import {Masker} from './Masker';
import type {Constructor} from './types';

export class Mask {
    /** A mask to settle an instance of `Clazz` from another one, in update scenarios. */
    static cover<T>(Clazz: Constructor<T>): Masker<T> {
        return new Masker<T>(Clazz);
    }
}
