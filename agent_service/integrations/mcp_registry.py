from jsonschema import Draft202012Validator, SchemaError, ValidationError
from referencing import Registry


class InvalidToolSchema(Exception):
    pass


def validate_schema(schema, arguments=None):
    try:
        Draft202012Validator.check_schema(schema)
        if schema.get("type") != "object":
            raise InvalidToolSchema("MCP tool parameters must be an object")
        if arguments is not None:
            Draft202012Validator(schema, registry=Registry()).validate(arguments)
    except (SchemaError, ValidationError) as exc:
        raise InvalidToolSchema("MCP schema or arguments are incompatible") from exc
