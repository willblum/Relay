import actions

"""Explicit, bounded feedback cycles inside a forward-only workflow."""

import ast
import json
import agent_tools

SIDES = ("frontend", "backend")


class LimitReached(Exception):
    pass


def validate(nodes, edges):
    for gate, d in nodes.items():
        if d["role"] != "Tests":
            continue
        limit = d.get("maxFixes", 2)
        if type(limit) is not int or not 1 <= limit <= 5:
            raise ValueError("Select 1–5 correction rounds.")
        inputs = [e for e in edges if e["target"] == gate]
        owners = set()
        for side in SIDES:
            owner = d.get(side)
            if not owner:
                continue
            if (
                owner not in nodes
                or nodes[owner]["role"] in actions.ROLES | {"Trigger", "Tests"}
                or owner in owners
            ):
                raise ValueError(
                    "Choose distinct developer agents for the test suites."
                )
            outgoing = [e for e in edges if e["source"] == owner]
            if (
                len(outgoing) != 1
                or outgoing[0]["target"] != gate
                or outgoing[0].get("data", {}).get("op", "always") != "always"
            ):
                raise ValueError(
                    "Connect each developer directly and exclusively to its Tests node using Always."
                )
            owners.add(owner)
            code = d.get(side + "Test", "")
            try:
                if (
                    not isinstance(code, str)
                    or len(code) > 4000
                    or not any(
                        isinstance(stmt, ast.Assert) for stmt in ast.parse(code).body
                    )
                ):
                    raise ValueError()
            except (SyntaxError, ValueError, RecursionError):
                raise ValueError(
                    f"Enter valid Python with a top-level assert for {side} (max 4,000 characters)."
                )
        if not owners or owners != {e["source"] for e in inputs}:
            raise ValueError("Assign every incoming developer to a test suite.")


def script(side, code, artifacts):
    # Treat agent responses as data, including quotes, newlines and code fences.
    return f"""import json
frontend, backend = {artifacts['frontend']!r}, {artifacts['backend']!r}
try:
    exec(compile({code!r}, {side!r}, 'exec'), {{'frontend': frontend, 'backend': backend}})
except AssertionError as error:
    print(json.dumps({{'passed': False, 'message': str(error)[:1200] or 'Assertion failed on line ' + str(error.__traceback__.tb_next.tb_lineno)}}))
else:
    print(json.dumps({{'passed': True, 'message': 'Passed'}}))
"""


async def check(d, out, review, checkpoint):
    suites = {side: d[side + "Test"] for side in SIDES if d.get(side)}
    values = {side: out.get(d.get(side), "") for side in SIDES}
    await review("tests", dict(suites=suites, outputs=values))
    results = {}
    for side, code in suites.items():
        await checkpoint()
        text = await agent_tools.sandbox(script(side, code, values))
        result = json.loads(text.strip().splitlines()[-1])
        if type(result.get("passed")) is not bool or not isinstance(
            result.get("message"), str
        ):
            raise ValueError("Invalid test report")
        results[side] = result
    return results
