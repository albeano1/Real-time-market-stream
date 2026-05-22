import json
from pathlib import Path

from jsonschema import Draft7Validator

_SCHEMA_DIR = Path(__file__).resolve().parents[2] / "schemas"
_VALIDATORS: dict[str, Draft7Validator] = {}


def _get_validator(name: str) -> Draft7Validator:
    if name not in _VALIDATORS:
        path = _SCHEMA_DIR / f"{name}.json"
        with open(path) as f:
            schema = json.load(f)
        _VALIDATORS[name] = Draft7Validator(schema)
    return _VALIDATORS[name]


def validate_event(name: str, event: dict) -> None:
    validator = _get_validator(name)
    errors = sorted(validator.iter_errors(event), key=lambda e: e.path)
    if errors:
        msg = "; ".join(f"{list(e.path)}: {e.message}" for e in errors[:3])
        raise ValueError(f"Invalid {name} event: {msg}")
