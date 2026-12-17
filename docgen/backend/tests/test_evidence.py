"""Which evidence goes with a request: about this feature first, the most fitting first, short for a local model."""
from types import SimpleNamespace

from app.domain.evidence import Evidence, Item, pick
from app.pipeline.handlers.stage13_generate import GROUP, Generator


def item(iid, text, pool="SNIP", title="", **meta):
    return Item(iid, pool, title or iid, text, iid, meta=meta)


def evidence(*items, name="AI Tutor"):
    return Evidence({"name": name}, {i.id: i for i in items}, [], None)


def ids(picked):
    return [p["id"] for p in picked]


def test_a_rare_word_counts_more_than_a_long_text():
    ev = evidence(item("D1#1", "The platform shows the user a page for the user of the platform. " * 8), item("D2#1", "Dashboards show the weekly export of questions."),
                  item("D3#1", "The platform has a page."))
    assert ids(pick(ev, ["SNIP"], "Dashboards and reporting: which platform data a user may export", 120)) == ["D2#1"]


def test_documents_of_another_feature_come_last_but_stay_usable():
    ours = item("D1#1", "The AI-Tutor answers questions about access to a lesson."), item("D1#2", "Access depends on the organisation of the learner.")
    other = item("D2#1", "Access control of a learning pathway: access by role, access by organisation, access by group.")
    reqs = item("REQ:1", "Access is checked for each question.", "REQ", req={"citations": ["D1#2"]}), item("REQ:2", "Access control, access rules and access groups.", "REQ", req={"citations": ["D2#1"]})
    ev = evidence(*ours, other, *reqs)
    got = ids(pick(ev, ["REQ", "SNIP"], "Access control", 260))
    assert "D1#1" in got and "REQ:1" in got and "D2#1" not in got and "REQ:2" not in got
    assert len(pick(ev, ["REQ", "SNIP"], "Access control", 5000)) == 5
    unnamed = Evidence({"name": "Something else"}, ev.items, [], None)      # no document names it: only the fit counts
    assert "D2#1" in ids(pick(unnamed, ["SNIP"], "Access control", 130))


def test_empty_and_repeated_texts_are_not_sent():
    ev = evidence(item("D1#1", "none"), item("D2#1", "The AI Tutor is opened from the player."), item("D3#1", "The AI  Tutor is opened from the player."))
    assert ids(pick(ev, ["SNIP"], "player", 5000)) == ["D2#1"]


def test_a_local_model_gets_short_evidence_for_each_group():
    ev = evidence(*(item(f"D{n}#1", f"The AI Tutor has topic{n} and more about topic{n}. " * 10) for n in range(60)))
    secs = [{"title": f"Topic{n}", "guidance": "", "pools": ["SNIP"]} for n in range(GROUP + 2)]
    gen = object.__new__(Generator)
    gen.c = SimpleNamespace(settings=SimpleNamespace(document_source_chars=4000))
    local, online = (SimpleNamespace(locality=x, source_chars=None, whole_document=False) for x in ("local", "online"))
    parts = gen.groups(ev, secs, local)
    assert len(parts) == len(secs) and parts[0] is parts[GROUP - 1] and parts[GROUP] is not parts[0]
    assert all(sum(len(s["text"]) for s in p) <= 2000 for p in parts)
    assert {f"D{n}#1" for n in (GROUP, GROUP + 1)} <= set(ids(parts[GROUP]))
    alone = gen.groups(ev, secs, online)
    assert all(f"D{n}#1" in ids(p) for n, p in enumerate(alone)) and alone[0] is not alone[1]
