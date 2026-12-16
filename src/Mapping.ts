import {Mapper} from './Mapper';
import type {AbstractConstructor} from './types';

export class Mapping {
    /** A mapper between instances of `Clazz` and json. */
    static map<T, TOutput = any>(Clazz: AbstractConstructor<T>): Mapper<T, TOutput> {
        return new Mapper<T, TOutput>(Clazz);
    }
}
