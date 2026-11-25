"""Delivery notes (DDT) giving a customer's oil back, packaged by lot or bulk (ADM-3, wave F;
docs/specs/amministrazione-sian-pacchetti.md §8.3; DPR 472/1996 art. 1 c. 3).

PLACEHOLDER written by F0: the schema is in place (``DeliveryNote``, ``DeliveryNoteLine``,
migration 0079), the rules are ADM-3's. Its seams, already in place:

- ``numbering.allocate(f"ddt:{year}")`` with the year of ``issued_on``, after the locks of the
  request and of the lots (§1.4);
- ``sian_hooks.on_delivery_note(note, *, actor)`` and ``on_delivery_note_voided(note, *, actor)``
  after the writes, in the same transaction;
- services.pdf (F0) for the print: ``new_canvas``, ``mill_header(canvas, config, *, title)``,
  ``draw_table(canvas, rows, *, x, y, widths)``, the DejaVu fonts; A4, two pages ("Copia
  frantoio", "Copia cliente"); each print increments ``print_count``, the PDF is never stored;
- ``staff_alerts.publish("bottling.updated", order_id=...)``; ``audit.record`` with the actor
  (``ddt.issued``, ``ddt.voided``, ``ddt.printed``), never the customer's name.

The sender is the mill's legal data on ``AppConfiguration`` (``legal_name``,
``registered_office``, ``plant_address``, ``vat_number``, ``tax_code``); sender, recipient and
carrier are frozen in ``DeliveryNote.snapshot`` at the issue, so a reprint never changes.
"""
