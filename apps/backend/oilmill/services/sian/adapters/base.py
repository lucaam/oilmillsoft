"""The interface of an export adapter of the SIAN register (docs/specs/amministrazione-sian-
pacchetti.md §9.3, "Interfaccia dell'adattatore").

An adapter turns confirmed lines into a file to load on the SIAN portal and reads the outcome
file back. A new record layout (the official S-AGE-ABAA-C3-11002) is a new module and a new entry
of the registry (``adapters.register``): drafts, checks and review do not change.

- ``code``, ``version``, ``official`` (an official layout makes ``establishment_code`` a block);
- ``render(submission, operations, subjects, tanks) -> (filename, bytes, content_type)``: the
  ``operations`` in the order of the register (date, ``registration_seq``), each with
  ``original_sian_number`` (the SIAN number of the line a revision corrects, "" otherwise) and
  ``policy`` the AdminPolicy; ``subjects`` the customers of the lines, ``tanks`` their tanks.
  The file name never holds a customer's identifier: the mill's may appear (its establishment
  code, the CUAA of the operator in the official layout);
- ``parse_outcome(data) -> list[OutcomeLine]``; ``OutcomeFileInvalid`` for a file it cannot read.
"""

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
