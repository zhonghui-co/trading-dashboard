"""Bridge long-running calculations to the parent process's shared job status."""
from ..service import record
from ..storage import iso

target = None


def report(stage, **info):
    record("checking", stage, targetDay=iso(target) if target else None,
           done=info.get("completed"), total=info.get("expected"), unit=info.get("unit"))
