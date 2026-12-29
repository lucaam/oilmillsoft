from oilmill import oil_categories as oc


def test_one_vocabulary_of_four_virgin_categories_with_the_guide_wording():
    assert oc.CODES == ("evo", "virgin", "lampante", "pending")
    assert oc.label("evo") == "Olio extra vergine di oliva"
    assert oc.label("virgin") == "Olio di oliva vergine"
    assert oc.label("lampante") == "Olio di oliva lampante"
    assert oc.label("pending") == "Olio in attesa di classificazione"
    assert oc.DEFAULT == "pending"


def test_the_old_names_of_the_packages_read_as_the_codes():
    assert [oc.normalize(name) for name in ("extra_virgin", "Extravergine", " unclassified ", "vergine", "evo")] == [
        "evo", "evo", "pending", "virgin", "evo"]
    assert oc.normalize(None) == "" and oc.normalize("") == ""


def test_refined_oils_never_come_out_of_a_milling():
    # olive oil and olive-pomace oil come from a refinery (guida v6 pp. 69, 78, 81)
    for name in ("olive_oil", "pomace_oil"):
        assert not oc.is_known(name)
        assert oc.normalize(name) == name  # left as it is, so that a check refuses it
        assert oc.label(name) == ""


def test_what_may_be_packaged_and_what_carries_an_origin():
    assert oc.PACKAGEABLE == {"evo", "virgin"}
    assert "lampante" not in oc.WITH_ORIGIN and {"evo", "virgin", "pending"} <= oc.WITH_ORIGIN


def test_the_codes_and_their_old_names_are_known_nothing_else():
    assert [oc.is_known(value) for value in ("evo", "virgin", "lampante", "pending", " Extravergine ", "unclassified")] == [
        True, True, True, True, True, True]
    assert [oc.is_known(value) for value in (None, "", "olio buono")] == [False, False, False]
