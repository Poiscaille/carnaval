class Codec {
    constructor(Clazz, MapperClazz) {
        this.Clazz = Clazz;
        this.MapperClazz = MapperClazz;
        this.permissions = 'rw';
        this.normalize = true;
        this.schema = {};
        this.helpers = undefined;
        this._reset();
    }
    encode(object) {
        return object;
    }
    decode(json) {
        return json;
    }
    setSchema(schema) {
        this.schema = schema;
        this._reset();
    }
    setNormalize(normalize) {
        this.normalize = normalize;
        this._reset();
    }
    setHelpers(helpers) {
        this.helpers = helpers;
    }
    setPermissions(permissions) {
        if (!['rw', 'r-', '-w', '--'].includes(permissions)) {
            return;
        }
        this.permissions = permissions;
        this._reset();
    }
    // what is compiled from the schema, the permissions and normalize must be dropped when they change
    _reset() {
    }
    _shouldEncode(transform) {
        return (this.permissions.includes('r') && !transform) || (transform && transform.get !== false);
    }
    _shouldDecode(transform) {
        return (this.permissions.includes('w') && !transform) || (transform && transform.set !== false);
    }
    _alias(transform, defaultValue) {
        return (transform && transform.alias) || defaultValue;
    }
}

module.exports = Codec;
