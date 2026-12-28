"""The interface of a SIAN export adapter: ``render`` turns the confirmed lines into a file for the
portal, ``parse_outcome`` reads the outcome back. A new record layout (the official
S-AGE-ABAA-C3-11002) is a new adapter; a file name never holds a customer's identifier."""

from dataclasses import dataclass

OUTCOMES = ("accepted", "accepted_with_errors", "rejected", "processing")


class OutcomeFileInvalid(Exception):
    """The outcome file is not in the adapter's format (400 ``invalid_outcome_file``)."""


@dataclass
class OutcomeLine:
    operation_id: int
    revision: int | None
    outcome: str
    sian_operation_number: str = ""
    message: str = ""


class Adapter:
    code = ""
    version = ""
    official = False
    description = ""

    def render(self, submission, operations, subjects, tanks, *, policy):  # pragma: no cover - interface
        raise NotImplementedError

    def parse_outcome(self, data: bytes) -> list:  # pragma: no cover - interface
        raise NotImplementedError

    def describe(self) -> dict:
        return {"code": self.code, "version": self.version, "official": self.official, "description": self.description}
