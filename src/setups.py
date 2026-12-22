SETUPS = {
    "latest": {"checkpoint": False, "start": "latest", "key": False},
    "earliest": {"checkpoint": False, "start": "earliest", "key": False},
    "checkpoint": {"checkpoint": True, "start": "earliest", "key": False},
    "checkpoint_key": {"checkpoint": True, "start": "earliest", "key": True},
}


def table_for(setup):
    return "saved_key" if SETUPS[setup]["key"] else "saved_plain"
