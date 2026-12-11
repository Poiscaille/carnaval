import {Mapper} from './Mapper';
import type {Constructor} from './types';

export class Mapping {
    /** A mapper between instances of `Clazz` and json. */
    static map<T, TOutput = Record<string, any>>(Clazz: Constructor<T>): Mapper<T, TOutput> {
        return new Mapper<T, TOutput>(Clazz);
    }
}
