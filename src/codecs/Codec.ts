import type {Permissions} from '../types';

export class Codec {
    Clazz: any;
    MapperClazz: any;
    permissions: Permissions;
    normalize: boolean;
    schema: any;
    helpers: any;

    constructor(Clazz: any, MapperClazz: any) {
        this.Clazz = Clazz;
        this.MapperClazz = MapperClazz;
        this.permissions = 'rw';
        this.normalize = true;
        this.schema = {};
        this._reset();
    }
    encode(object: any): any {
        return object;
    }
    decode(json: any): any {
        return json;
    }
    setSchema(schema: any): void {
        this.schema = schema;
        this._reset();
    }
    setNormalize(normalize: boolean): void {
        this.normalize = normalize;
        this._reset();
    }
    setHelpers(helpers: any): void {
        this.helpers = helpers;
    }
    setPermissions(permissions: Permissions): void {
        if (!['rw', 'r-', '-w', '--'].includes(permissions)) {
            return;
        }
        this.permissions = permissions;
        this._reset();
    }
    // what is compiled from the schema, the permissions and normalize must be dropped when they change
    protected _reset(): void {
    }
    protected _shouldEncode(transform: any): boolean {
        return (this.permissions.includes('r') && !transform) || (transform && transform.get !== false);
    }
    protected _shouldDecode(transform: any): boolean {
        return (this.permissions.includes('w') && !transform) || (transform && transform.set !== false);
    }
    protected _alias(transform: any, defaultValue: string): string {
        return (transform && transform.alias) || defaultValue;
    }
}
