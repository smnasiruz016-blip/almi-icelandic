# WHAT SOUNDS THE SAME IN ICELANDIC (used by ear-check.py and short-clips.py).
# Compare rule (ours, stated once): capitals and punctuation do not count; a number in digits is the number in words (in any gender, for the listener
# writes 4 for fjórir, fjórar and fjögur); a letter is its name (S = ess); y = i and ý = í (one sound each in Icelandic); where the border between two
# written words lies is not heard. Pairs with the same sound are listed in SAME.
# What CAN be heard counts: a / á, i / í, o / ó, u / ú, hálf níu / níu, þreyttur / þreytt. There is no "nearly right".
import re
import unicodedata

LANG = "is"
LEAD = "Hlustaðu og endurtaktu."
# The names help with a sentence; one word alone gets LEAD instead (names do harm there: measured in the French course).
NAMES = "Íslenska, í Reykjavík. Kristín Jónsdóttir, Hina Qureshi, Imran, Khalid Mansour, Rania, Yusuf, Einar, Jón, Anna, Breiðholt, Þingvellir, Faisalabad, Lahore, Alexandria, Pakistan, Egyptaland, strætó, kennitala, dvalarleyfi."
ONES = "núll einn tveir þrír fjórir fimm sex sjö átta níu tíu ellefu tólf þrettán fjórtán fimmtán sextán sautján átján nítján".split()
TENS = "_ _ tuttugu þrjátíu fjörutíu fimmtíu sextíu sjötíu áttatíu níutíu".split()
ORDINALS = "_ fyrsti annar þriðji fjórði fimmti sjötti sjöundi áttundi níundi tíundi ellefti tólfti þrettándi fjórtándi fimmtándi sextándi sautjándi átjándi nítjándi tuttugasti".split() + [f"tuttugasti og {o}" for o in "fyrsti annar þriðji fjórði fimmti sjötti sjöundi áttundi níundi".split()] + ["þrítugasti", "þrítugasti og fyrsti"]
W = "a-záðéíóúýþæöøå"
LETTERS = {"a": "a", "á": "á", "b": "bé", "c": "sé", "d": "dé", "ð": "eð", "e": "e", "é": "é", "f": "eff", "g": "gé", "h": "há", "i": "i", "í": "í", "j": "joð", "k": "ká", "l": "ell", "m": "emm", "n": "enn", "o": "o", "ó": "ó", "p": "pé", "q": "kú", "r": "err", "s": "ess", "t": "té", "u": "u", "ú": "ú", "v": "vaff", "w": "tvöfaltvaff", "x": "ex", "y": "ufsilon", "ý": "ufsilon_í", "z": "seta", "þ": "þorn", "æ": "æ", "ö": "ö"}
LETTERS_ALSO = {"be": "bé", "bje": "bé", "bjé": "bé", "de": "dé", "djé": "dé", "ed": "eð", "je": "é", "jé": "é", "ef": "eff", "ge": "gé", "gjé": "gé", "hau": "há", "jod": "joð", "jóð": "joð", "kau": "ká", "el": "ell", "edl": "ell", "em": "emm", "en": "enn", "pe": "pé", "pjé": "pé", "er": "err", "es": "ess", "te": "té", "tjé": "té", "vaf": "vaff", "waff": "vaff", "eks": "ex", "ypsilon": "ufsilon", "ufsílon": "ufsilon", "ifsilon": "ufsilon", "upsilon": "ufsilon", "ufsilon-y": "ufsilon", "þorrn": "þorn", "thorn": "þorn", "ai": "æ", "ø": "ö"}
NAME_OF = {v: k for k, v in LETTERS.items()}
SAME = [
    "krikket kriket cricket krikkett krikkert_", "strætó stræto strætó", "kortér korter", "ókei ok okay", "app appp ap", "appinu apinu_", "sjónvarp sjónvarpi_", "hvað kvað", "hvar kvar", "hver kver", "hvernig kvernig hverni", "hvaða kvaða", "hvenær kvenær", "hvaðan kvaðan", "hvítur kvítur", "hverju kverju", "af av", "klukkan kl", "krónur kr", "kíló kg kílo", "sms esemmess", "bless blés", "halló hallo haló", "mamma mama", "pabbi papi_", "takk tak", "hæ hai", "jæja jaja_",
    "og ok_ o_ á_", "ekkert eggert_", "þú þu", "nú nu", "jú ju", "já ja", "té te",
    # names: only another way to write the same sound
    "hina hinna hena_ heena hína", "imran imram_ emran ímran imrann", "khalid kalid khaled kaled kallid kalled kallit khalit kalit", "rania ranía ranja ranya raniya", "yusuf yusúf jusuf júsuf júsúf yousuf yousef jusúf yussuf ísuf_", "kristín kristin kristínu_", "einar eynar einnar", "jón jon", "anna ana", "qureshi kureshi kúreshi kuresi quresi kúresi kureisi", "mansour mansúr mansur mansor", "jónsdóttir jónsdottir",
    "reykjavík reykjavik", "breiðholt breiðhollt", "breiðholti breiðhollti", "faisalabad faísalabad fæsalabad faisalabath feisalabad faisalabat faisalabád", "lahore lahor lahóre lahóri_ lahori_", "alexandria alexandría", "pakistan pakistann", "halal hallal halall", "úrdú urdu úrdu urdú", "vinnumálastofnun vinnumála_stofnun", "þingvöllum þingvöllun",
]


def number(n):
    if n < 20:
        return ONES[n]
    if n < 100:
        t, u = divmod(n, 10)
        return TENS[t] + ("" if u == 0 else " og " + ONES[u])
    if n < 1000:
        h, r = divmod(n, 100)
        return ("" if h == 1 else HUNDREDS[h] + " ") + ("hundrað" if h == 1 else "hundruð") + ("" if r == 0 else (" og " if r <= 20 or r % 10 == 0 else " ") + number(r))
    if n < 10000:
        k, r = divmod(n, 1000)
        return ("" if k == 1 else HUNDREDS[k] + " ") + "þúsund" + ("" if r == 0 else (" og " if r < 100 else " ") + number(r))
    return " ".join(ONES[int(d)] for d in str(n))


# a number in digits may stand for any gender or case of the number; only a number the listener wrote in digits is read so (see same())
ANY = {"einn": "einn ein eitt einu", "tveir": "tveir tvær tvö", "þrír": "þrír þrjár þrjú", "fjórir": "fjórir fjórar fjögur"}
HUNDREDS = "_ eitt tvö þrjú fjögur fimm sex sjö átta níu".split()

CLASS = {}
for group in SAME:
    g = [w.replace("-", "").replace("'", "") for w in group.split() if not w.endswith("_")]
    for w in g:
        CLASS[w] = g[0]


def words(s, digits="number", letters=False, et=False):
    """what is heard, as a list of sounds-alike classes"""
    s = unicodedata.normalize("NFC", s).replace("’", "'").replace("\u00a0", " ")
    if letters:  # A, Y, E → the listener writes AYE
        s = re.sub(r"\b[A-ZÁÐÉÍÓÚÝÞÆÖ]{2,}\b", lambda m: " ".join(m[0]), s)
        s = re.sub(r"\b(?:tvöfalt|double)[ -]?(?:vaff|v)\b", "tvöfaltvaff", s.lower())
    s = s.lower().replace("'", "")
    s = re.sub(rf"\b([12]?\d|3[01]|\d)\.(?= ?(?:janúar|febrúar|mars|apríl|maí|júní|júlí|ágúst|september|október|nóvember|desember|hæð|bekk))", lambda m: ORDINALS[int(m[1])], s)
    # a time in digits is read as it stands: 8.30 = átta þrjátíu. "hálf níu", "korter yfir" must be heard as words
    s = re.sub(r"\b(\d{1,2})[:.](\d\d)\b(?! ?kr)", lambda m: number(int(m[1])) + ("" if m[2] == "00" else " " + number(int(m[2]))), s)
    s = re.sub(r"(\d+)(?:,00|,-|,–)? ?kr\b\.?", r"\1 krónur", s)
    s = re.sub(r"(\d+) ?kg\b\.?", r"\1 kíló", re.sub(r"(\d+) ?%", r"\1 prósent", s))
    s = re.sub(r"(?<=\d)[ .](?=\d{3}\b)", "", s)
    s = re.sub(r"\d+", (lambda m: " " + " ".join(ONES[int(d)] for d in m[0]) + " ") if digits == "digits" else (lambda m: " " + number(int(m[0])) + " "), s)
    if et:  # 100 = eitt hundrað
        s = re.sub(r"(?<!\w )\bhundrað\b", "eitt hundrað", s)
    s = re.sub(rf"(?<=[{W}])-(?=[{W}])", "" if not letters else " ", s)
    out = []
    for w in re.findall(rf"[{W}]+", s):
        if letters:
            w = LETTERS.get(w, w)
            w = LETTERS_ALSO.get(w, w)
        w = CLASS.get(w, w)
        out.append(w if letters else w.replace("y", "i").replace("ý", "í"))  # y and i, ý and í are one sound
    return out


def spelled(s):
    """a row of three letters or letter names: "Y, I, U", "há, i, enn, a" """
    t = re.split(r"[,.:?!–— -]+", s.strip(" .?!"))
    one = [x in NAME_OF or (len(x) == 1 and x.isalpha() and x.isupper()) for x in t]
    return any(all(one[i:i + 3]) for i in range(len(one) - 2))


def same(want, heard, voice=""):
    a = words(want)
    has_digit = re.search(r"\d", heard)
    for b in [words(heard)] + ([words(heard, "digits"), words(heard, et=True)] if has_digit else []):
        # where the border between two words is written is not heard: átta hundruð = áttahundruð
        if a == b or "".join(a) == "".join(b):
            return True
        if has_digit and len(a) == len(b) and all(x == y or (y in ANY and x in ANY[y].split()) for x, y in zip(a, b)) and not re.search(r"\b(?:einn|tveir|þrír|fjórir)\b", heard.lower()):
            return True
    # the listener sometimes writes a short sentence twice; the clip's length is measured, so a clip that really says it twice fails there
    if any(len(b) == k * len(a) and b == a * k for b in (words(heard), words(heard, "digits")) for k in (2, 3)):
        return True
    row = spelled(want)
    if (row or len(want.strip(" .!?")) == 1) and words(want, letters=True) == words(heard, letters=True):
        return True
    # letters said one by one may be written as one word: há, i, enn, a → HINA. The names around the row are compared by their class first
    if row:
        raw = lambda s: "".join(NAME_OF.get(w, w) for w in words(s, letters=True))
        return raw(want) == raw(heard)
    return False


RULES = [  # want, heard, is it the same sound?
    ("Ég heiti Hina.", "ég heiti Hinna", True), ("Klukkan er hálf níu.", "Klukkan er hálf 9.", True), ("Klukkan er hálf níu.", "Klukkan er 8.30.", False), ("Klukkan er hálf níu.", "Klukkan er níu.", False), ("fjögur", "4", True), ("fjórir", "4", True), ("fjórar", "fjögur", False), ("tvö", "2", True), ("tvö", "tveir", False), ("þrjú", "3", True), ("fimmtíu", "50", True), ("fimmtíu", "15", False), ("sextíu", "60", True), ("sjötíu", "70", True), ("áttatíu", "80", True), ("níutíu", "90", True), ("nítján", "19", True), ("sautján", "17", True), ("sautján", "18", False),
    ("Það kostar átta hundruð krónur.", "Það kostar 800 krónur.", True), ("Það kostar átta hundruð krónur.", "Það kostar 800 kr.", True), ("eitt hundrað", "100", True), ("hundrað", "100", True), ("tuttugu og fimm", "25", True), ("tuttugu og fimm", "26", False), ("tvö hundruð og fimmtíu krónur", "250 krónur", True), ("þúsund", "1000", True),
    ("Hina: há, i, enn, a.", "Hina, H, I, N, A.", True), ("Hina: há, i, enn, a.", "Hina H-I-N-A", True), ("Hina: há, i, enn, a.", "Hina, HINA.", True), ("Hina: há, i, enn, a.", "Hina, H, I, N.", False), ("Einar: e, i, enn, a, err.", "Einar, E, I, N, A, R.", True), ("Einar: e, i, enn, a, err.", "Einar, E, I, N, R.", False), ("A, Á, O, Ó, U, Ú.", "A, Á, O, Ó, U, Ú.", True), ("A, Á, O, Ó, U, Ú.", "A, A, O, Ó, U, Ú.", False), ("Þ, Ð, D, T, B, P.", "Þ, Ð, D, T, B, P", True), ("L, M, S, X, Y, Ý.", "L, M, S, X, Y", False),
    ("H", "Há.", True), ("J", "Joð.", True), ("Þ", "Þorn.", True), ("Ð", "Eð.", True), ("E", "É.", False), ("Á", "A.", False), ("Í", "I.", False), ("B", "D.", False), ("S", "Ess.", True), ("Y", "Ufsilon.", True), ("Ý", "Ufsilon.", False),
    ("Hvað kostar þetta?", "Kvað kostar þetta?", True), ("Ég bý í Breiðholti.", "Ég bí í Breiðholti.", True), ("yfir", "ifir", True), ("á", "a", False), ("Ég er þreyttur.", "Ég er þreytt.", False), ("Húsið er stórt.", "Húsið er stór.", False), ("borða", "borðar", False), ("hús", "húsið", False), ("systir", "sistir", True), ("systir", "systur", False),
    ("Gjörðu svo vel.", "Gjörðu svo vel!", True), ("Ég spila krikket.", "Ég spila cricket.", True), ("Takk.", "Takk. Takk.", True), ("Takk. Bless!", "Takk. Takk.", False), ("Ég á frí.", "Ég á frí, takk.", False), ("Ég tek strætó.", "Ég tek strætó", True), ("Sjáumst á fimmtudaginn.", "Sjáumst á föstudaginn.", False), ("nei", "nú", False), ("tólf", "tólk", False), ("einn", "enn", False),
]
