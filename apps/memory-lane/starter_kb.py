"""Starter knowledge for the MemoryLane demo.

Unofficial fan notes about Jason and Lucia from Grand Theft Auto VI, written in
our own words from what Rockstar has published (character bios and trailers).
No spoilers, no private data, and it may be out of date. Grand Theft Auto and
its characters belong to Rockstar Games / Take-Two Interactive.

Kept as Python, not JSON, on purpose: the repo's data fence ignores *.json.
"""

SOURCE_BIO = "Rockstar character bio"
SOURCE_T1 = "Trailer 1 (Dec 2023)"
SOURCE_T2 = "Trailer 2 (May 2025)"
SOURCE_PRESS = "Press coverage"
SOURCE_OPEN = "Open question"

# who: whose note it is ABOUT: "jason", "lucia" or "both".
# In the demo you play one character and see the notes about your partner, so
# Jason sees the "lucia" and "both" notes, and Lucia sees "jason" and "both".
# seen_by: optional wording for the viewer, so a note reads "you" instead of the
# viewer's own name. The original wording is still used for searching.
STARTER = [
    # --- Jason ---
    dict(id="s-jason-1", who="jason", source=SOURCE_BIO, title="What Jason wants",
         text="Jason wants an easier life, but he keeps getting pulled back into crime. He hopes to make a fresh start with Lucia.",
         tags=["motive", "future", "see", "view"],
         seen_by={"lucia": dict(title='What Jason wants', text='Jason wants an easier life, but he keeps getting pulled back into crime. He hopes to make a fresh start with you.')}),
    dict(id="s-jason-2", who="jason", source=SOURCE_BIO, title="Jason's past work",
         text="Before the story begins, Jason worked for local drug runners in the Leonida Keys.",
         tags=["past", "crime", "keys"]),
    dict(id="s-jason-3", who="jason", source=SOURCE_BIO, title="Cal Hampton, Jason's friend",
         text="Cal Hampton is a friend of Jason's. He is conspiracy-minded and keeps an ear on Coast Guard radio communications.",
         tags=["friend", "ally"]),
    dict(id="s-jason-4", who="jason", source=SOURCE_BIO, title="A place to stay",
         text="Brian Heder, a drug smuggler, lets Jason stay on one of his properties.",
         tags=["home", "housing", "smuggler"]),
    dict(id="s-jason-5", who="jason", source=SOURCE_T2, title="Waiting at the gate",
         text="Trailer 2 shows Jason waiting for Lucia when she is released from prison, which suggests the two already know each other well.",
         tags=["release", "prison", "partner", "see", "view"],
         seen_by={"lucia": dict(title='Waiting at the gate', text='Trailer 2 shows Jason waiting for you when you are released from prison, which suggests the two of you already know each other well.')}),
    # --- Lucia ---
    dict(id="s-lucia-1", who="lucia", source=SOURCE_BIO, title="Why Lucia was in prison",
         text="Lucia was locked up in Leonida Penitentiary after fighting to protect her family. Luck is what got her out.",
         tags=["prison", "family", "past"]),
    dict(id="s-lucia-2", who="lucia", source=SOURCE_BIO, title="Lucia's plan for a better life",
         text="Lucia wants a better life, following a plan her mother has had since the family lived in Liberty City.",
         tags=["motive", "mother", "future", "liberty city"]),
    dict(id="s-lucia-3", who="lucia", source=SOURCE_BIO, title="A way out",
         text="Rockstar's bio frames a life with Jason as Lucia's possible way out.",
         tags=["partner", "future", "see", "view", "feel"],
         seen_by={"jason": dict(title='A way out', text="Rockstar's bio frames a life with you as Lucia's possible way out.")}),
    dict(id="s-lucia-4", who="lucia", source=SOURCE_T1, title="The courthouse line",
         text="Trailer 1 shows Lucia in a courthouse or custody scene with a line about serving her time.",
         tags=["prison", "court", "past"]),
    dict(id="s-lucia-5", who="lucia", source=SOURCE_T2, title="Walking free",
         text="Trailer 2 opens with Lucia's release from prison, then moves on to the two of them out in the world.",
         tags=["release", "prison"],
         seen_by={"jason": dict(title='Walking free', text="Trailer 2 opens with Lucia's release from prison, then moves on to the two of you out in the world.")}),
    # --- Both ---
    dict(id="s-both-1", who="both", source=SOURCE_BIO, title="Two outsiders who rely on each other",
         text="Rockstar describes Jason and Lucia as outsiders who depend on each other. Their lives are already hard before an easy score goes wrong.",
         tags=["relationship", "partner", "bond"]),
    dict(id="s-both-2", who="both", source=SOURCE_BIO, title="The score that goes wrong",
         text="An easy score goes wrong and pulls the pair into a conspiracy. Their relationship is described as central to the story.",
         tags=["plot", "crime", "conspiracy"]),
    dict(id="s-both-3", who="both", source=SOURCE_T2, title="Together on screen",
         text="Trailer 2 shows the two partying, traveling and working jobs together. Both are shown as fugitives at several points.",
         tags=["partner", "fugitive", "jobs"]),
    dict(id="s-both-4", who="both", source=SOURCE_BIO, title="Both are playable",
         text="Jason and Lucia are both playable characters. Rockstar has not shown how switching between them works.",
         tags=["gameplay", "playable"]),
    dict(id="s-both-5", who="both", source=SOURCE_T1, title="Where it happens",
         text="The story is set in the state of Leonida, which includes a modern Vice City, the Leonida Keys, and swampy bayou country. Rockstar describes Leonida as a statewide criminal network.",
         tags=["setting", "vice city", "keys", "swamp"]),
    dict(id="s-both-6", who="both", source=SOURCE_BIO, title="Faces they meet",
         text="Characters Rockstar has named include Boobie Ike, a Vice City figure with music, real-estate and club businesses; Dre'Quan Priest, a music promoter; the Real Dimez, viral rappers; and Raul Bautista, a veteran bank robber.",
         tags=["characters", "vice city", "music"]),
    dict(id="s-both-7", who="both", source=SOURCE_PRESS, title="Bonnie and Clyde comparison",
         text="Press coverage reports that a Rockstar narrative executive likened the story to a Bonnie and Clyde-type narrative.",
         tags=["tone", "romance", "crime"]),
    dict(id="s-both-8", who="both", source=SOURCE_BIO, title="Romantic partners through everything",
         text="Jason Duval and Lucia Caminos are romantic partners whose love and trust sit at the center of the story. Small moments—holding hands, going on dates, checking in by text when apart, and quiet nights at the safehouse—keep their bond strong (from Running on Empty up to Crazy in Love and Hot Together).",
         tags=["relationship", "love", "romance", "dates", "bond"]),
    dict(id="s-both-10", who="both", source=SOURCE_BIO, title="Keeping the spark alive",
         text="When they are apart on jobs, checking in over text messages, planning date nights in Vice City or the Keys, and backing each other up builds their relationship meter and changes how they talk to each other.",
         tags=["dates", "romance", "text", "ideas", "partner"]),
    dict(id="s-both-9", who="both", source=SOURCE_OPEN, title="What is still unknown",
         text="Not yet shown: how character switching works, the structure of the heists, and how the two start the game.",
         tags=["unknown", "gameplay"]),
]

PERSONAS = {
    "jason": {
        "name": "Jason",
        "partner": "lucia",
        "partner_name": "Lucia",
        "blurb": "You're Jason. Ask about Lucia, your relationship, and what matters to her.",
        "prompts": [
            "Why was Lucia in prison?",
            "What is her plan?",
            "How does she see me?",
            "How do we keep our relationship strong?",
        ],
    },
    "lucia": {
        "name": "Lucia",
        "partner": "jason",
        "partner_name": "Jason",
        "blurb": "You're Lucia. Ask about Jason, your relationship, and what matters to him.",
        "prompts": [
            "What does Jason want?",
            "Who are his friends?",
            "Where does he stay?",
            "What keeps our bond strong?",
        ],
    },
}


def notes_for(viewer: str) -> list[dict]:
    """The demo notes the viewer has about their partner."""
    partner = PERSONAS[viewer]["partner"]
    out = []
    for n in STARTER:
        if n["who"] not in (partner, "both"):
            continue
        seen = n.get("seen_by", {}).get(viewer, {})
        out.append({
            "id": n["id"], "kind": "starter",
            "title": seen.get("title", n["title"]),
            "text": seen.get("text", n["text"]),
            "tags": n["tags"], "source": n["source"],
            # Original wording keeps names searchable ("Jason", "Lucia").
            "search": f"{n['title']} {n['text']}",
        })
    return out
