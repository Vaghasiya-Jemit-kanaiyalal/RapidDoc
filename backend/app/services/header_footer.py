"""Headers and footers that behave the way a word processor's do.

Three things were wrong with the previous implementation, and all three showed up
in real documents:

1. It painted an opaque white rectangle across the whole top (and bottom) 45
   points of *every* page. Any body content that started up in that band -
   which is common in reports with a small top margin - disappeared behind a
   white box. The fix is to erase only the glyphs that are actually there: each
   existing span is redacted by its own bounding box, so nothing else is
   touched.

2. A page number was written as literal text, so every page carried the same
   number. Fields are now real: DOCX gets Word field codes (``{ PAGE }``), and
   PDF gets the correct value for *that* page, because a PDF page has no
   page-number context to interpolate later.

3. There was no way to say "left pages differ from right pages", which is the
   normal case for a report with the ID on one side and the title on the other.
   Both formats now support odd/even variants plus a separate first page.

A header is a *band* taken from the page's own top margin rather than a fixed
45 points, so it lands where the reader expects it and does not eat into the
body on documents with generous margins.
"""

import logging
import re
from collections import Counter
from datetime import datetime

import pymupdf as fitz  # PyMuPDF (the `fitz` alias is deprecated)
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Emu, Pt

logger = logging.getLogger(__name__)

# Field macros the UI can insert. Both the brace and the guillemet spelling are
# accepted because documents in the wild use either.
FIELD_NAMES = ("PAGE", "NUMPAGES", "DATE", "TIME", "TITLE", "FILENAME")

FIELD_RE = re.compile(
    r"\{\s*(" + "|".join(FIELD_NAMES) + r")\s*\}"
    r"|<<\s*(" + "|".join(FIELD_NAMES) + r")\s*>>",
    re.IGNORECASE,
)

# Header/footer text is grey rather than black: it is furniture, and the body is
# what the reader is there for. Only used when there is no existing furniture to
# inherit from - replacing a black bold header with small grey text is a
# downgrade the user never asked for.
DEFAULT_COLOR = (0.25, 0.25, 0.25)

# Likewise the fallback size for a page that has no furniture to learn from.
DEFAULT_FONT_SIZE = 10.0

# The nominal band depth, used when the page's own margin cannot be read.
DEFAULT_BAND = 45.0

# How far from the paper edge a band is allowed to reach. Furniture never starts
# here - body text on a marginless page can, which is what NEAR_EDGE guards.
EDGE_INSET = 8.0

# A band thinner than this cannot hold 8-10pt text without clipping, and a band
# deeper than this starts covering body content.
MIN_BAND = 30.0
MAX_BAND = 72.0

# Used only when a page has no existing furniture to align to: roughly the 1in
# margin of a US Letter page, capped so it never eats a narrow page.
FALLBACK_INSET = 72.0

# The narrowest text column a replacement will be laid out in before the writer
# gives up and falls back to the full band.
MIN_COLUMN = 48.0

ALIGNMENTS = {
    "left": WD_ALIGN_PARAGRAPH.LEFT,
    "center": WD_ALIGN_PARAGRAPH.CENTER,
    "right": WD_ALIGN_PARAGRAPH.RIGHT,
    "justify": WD_ALIGN_PARAGRAPH.JUSTIFY,
}

PDF_ALIGNMENTS = {
    "left": fitz.TEXT_ALIGN_LEFT,
    "center": fitz.TEXT_ALIGN_CENTER,
    "right": fitz.TEXT_ALIGN_RIGHT,
}

# A tab inside a variant's text splits it into a left and a right section. This
# is the way a real report header is built - the subject on the left, the ID on
# the right - and a tab is how Word itself expresses it, so the same stored text
# renders correctly in a DOCX tab stop and in a PDF as two aligned boxes.
SPLIT_CHAR = "\t"


def split_parts(text):
    """``(left, right)`` for a variant's text.

    Text without a tab is a single section and comes back as ``(text, "")``, so
    every existing header keeps rendering exactly as it did.
    """
    if not text:
        return "", ""
    if SPLIT_CHAR not in text:
        return text, ""
    left, _, right = text.partition(SPLIT_CHAR)
    return left, right


def join_parts(left, right):
    """Build a variant's text from its two sections."""
    left = (left or "").strip()
    right = (right or "").strip()
    if not right:
        return left
    if not left:
        return SPLIT_CHAR + right
    return f"{left}{SPLIT_CHAR}{right}"


def has_split(text) -> bool:
    return bool(text) and SPLIT_CHAR in text


def split_3_parts(text: str) -> tuple[str, str, str]:
    """(left, center, right) for a header/footer variant's text.
    Uses SPLIT_CHAR ('\t') as section separator.
    """
    if not text:
        return "", "", ""
    parts = text.split(SPLIT_CHAR)
    if len(parts) >= 3:
        return parts[0].strip(), parts[1].strip(), SPLIT_CHAR.join(parts[2:]).strip()
    elif len(parts) == 2:
        return parts[0].strip(), "", parts[1].strip()
    else:
        return parts[0].strip(), "", ""


def join_3_parts(left: str = "", center: str = "", right: str = "") -> str:
    """Build a 3-section header/footer text from left, center, right."""
    left = (left or "").strip()
    center = (center or "").strip()
    right = (right or "").strip()

    if center:
        return f"{left}{SPLIT_CHAR}{center}{SPLIT_CHAR}{right}"
    elif right:
        return f"{left}{SPLIT_CHAR}{right}"
    return left


def update_3_part_text(existing_text: str | None, part: int, new_val: str) -> str:
    """Update part 1 (left), 2 (center), or 3 (right) of existing header/footer text,
    preserving the other parts.
    """
    left, center, right = split_3_parts(existing_text or "")
    if part == 1:
        left = new_val.strip()
    elif part == 2:
        center = new_val.strip()
    elif part == 3:
        right = new_val.strip()
    else:
        return new_val.strip()

    return join_3_parts(left, center, right)



# ---------------------------------------------------------------------------
# Field parsing
# ---------------------------------------------------------------------------

def parse_segments(text):
    """Split header/footer text into ``("text"|"field", value)`` segments.

    Splitting rather than substituting up front is what lets DOCX emit a live
    Word field while PDF renders that page's actual value from the same input.
    """
    if not text:
        return []

    segments = []
    cursor = 0
    for match in FIELD_RE.finditer(text):
        if match.start() > cursor:
            segments.append(("text", text[cursor:match.start()]))
        segments.append(("field", (match.group(1) or match.group(2)).upper()))
        cursor = match.end()
    if cursor < len(text):
        segments.append(("text", text[cursor:]))
    return segments


def has_field(text) -> bool:
    return any(kind == "field" for kind, _ in parse_segments(text))


def field_value(name, page_number=None, page_count=None, title="", filename=""):
    """Resolve one field macro to the value it should show."""
    now = datetime.now()
    if name == "PAGE":
        return str(page_number if page_number is not None else 1)
    if name == "NUMPAGES":
        return str(page_count if page_count is not None else 1)
    if name == "DATE":
        return now.strftime("%Y-%m-%d")
    if name == "TIME":
        return now.strftime("%H:%M")
    if name == "TITLE":
        return title or ""
    if name == "FILENAME":
        return filename or ""
    return ""


def render(text, page_number=None, page_count=None, title="", filename="") -> str:
    """Header/footer text with every field replaced by a concrete value."""
    out = []
    for kind, value in parse_segments(text):
        out.append(value if kind == "text" else field_value(
            value, page_number, page_count, title, filename))
    return "".join(out)


# ---------------------------------------------------------------------------
# Choosing which text a page gets
# ---------------------------------------------------------------------------

def text_for_page(spec, page_number):
    """The variant that applies to a 1-based page number.

    ``first`` wins on page 1, then odd/even by page number, then the blanket
    value. Returning ``None`` means "leave this page alone" - which is what makes
    a different-first-page setting possible without blanking the rest.
    """
    if not spec:
        return None
    if spec.get(page_number) is not None:
        return spec[page_number]
    if spec.get(str(page_number)) is not None:
        return spec[str(page_number)]
    if page_number == 1 and spec.get("first") is not None:
        return spec["first"]
    if spec.get("odd") is not None or spec.get("even") is not None:
        variant = "odd" if page_number % 2 else "even"
        chosen = spec.get(variant)
        if chosen is not None:
            return chosen
    return spec.get("all")


def _blank_to_none(value):
    """A text box the user cleared means "not set", not "erase the band".

    The browser posts ``""`` for a field the user emptied. Treating that as a
    real value made the writer erase the existing furniture and then decline to
    write anything, which is how a whole header/footer could disappear.
    """
    if value is None:
        return None
    if not str(value).strip():
        return None
    return value


def spec_from_legacy(header_text=None, footer_text=None,
                     header_odd=None, header_even=None, header_first=None,
                     footer_odd=None, footer_even=None, footer_first=None) -> dict:
    """Build the variant spec from the flat request fields the API accepts.

    An odd/even pair supplied without a blanket value falls back to the odd text
    for odd pages and the even text for even pages, and leaves the first page on
    the odd variant unless a first-page value is given - so enabling the option
    never silently blanks half the document.
    """
    def build(all_text, odd, even, first):
        all_text = _blank_to_none(all_text)
        odd = _blank_to_none(odd)
        even = _blank_to_none(even)
        first = _blank_to_none(first)
        spec = {"all": all_text, "odd": odd, "even": even, "first": first}
        if all_text is None and (odd is not None or even is not None):
            spec["all"] = odd if odd is not None else even
        return spec

    return {
        "header": build(header_text, header_odd, header_even, header_first),
        "footer": build(footer_text, footer_odd, footer_even, footer_first),
    }


# ---------------------------------------------------------------------------
# PDF geometry
# ---------------------------------------------------------------------------

def page_margin(page, which: str):
    """The top or bottom margin of ``page``, or ``None`` when it cannot be read.

    A PDF does not really have margins - they survive only as the coordinates
    Word happened to lay text out at - so this is best-effort. The previous code
    read ``page.margins`` inside a bare ``except`` and then used
    ``min(depth, 45)`` on the result, which capped the depth back to 45 even
    when the margin *was* available. On the installed PyMuPDF (1.24.x)
    ``Page.margins`` does not exist at all, so every document silently fell back
    to the fixed band and furniture sitting outside it was clipped: a 16-page A4
    lab report with its header at y=35.9-49.2 lost the bottom 4.2pt, and its
    footer at y=793.3-806.6 lost the top 3.6pt, because the nominal footer band
    starts at y=796.9.

    The band is therefore derived from whichever source answers, and membership
    is decided by ``zone_spans`` with a tolerance rather than by the band alone.
    """
    sources = []
    margins = getattr(page, "margins", None)
    if margins is not None:
        sources.append(getattr(margins, "top" if which == "header" else "bottom", None))

    rect = getattr(page, "rect", None)
    if rect is not None:
        sources.append(rect.y1 if which == "footer" else None)

    for value in sources:
        try:
            value = float(value)
        except (TypeError, ValueError):
            continue
        if MIN_BAND <= value <= MAX_BAND:
            return value
    return None


def band_rect(page, which: str):
    """The strip of the page reserved for a header or footer.

    A nominal 45pt band, widened to the page's own margin when one can be read.
    It is a *search* region, not a boundary: ``zone_spans`` decides membership
    from a span's centre with ``CLIP_TOLERANCE`` of slack, so furniture that
    straddles the nominal line is still found and still replaceable.
    """
    width = page.rect.width
    height = page.rect.height
    depth = page_margin(page, which) or DEFAULT_BAND
    half = height / 2.0

    if which == "header":
        return fitz.Rect(EDGE_INSET, EDGE_INSET, width - EDGE_INSET,
                         min(depth, half))
    return fitz.Rect(EDGE_INSET, max(height - depth, half),
                     width - EDGE_INSET, height - EDGE_INSET)


def _repeat_key(text):
    """Compare furniture while ignoring the numbers that legitimately change."""
    return re.sub(r"\d+", "#", text.lower()).strip()


def _bottom_rows(page, depth=160.0):
    """``(y0, text)`` for each full line in the bottom ``depth`` of a page."""
    top = max(0.0, page.rect.height - depth)
    clip = fitz.Rect(EDGE_INSET, top,
                     page.rect.width - EDGE_INSET, page.rect.height - EDGE_INSET)
    rows = []
    for block in page.get_text("dict", clip=clip).get("blocks", []):
        for line in block.get("lines", []):
            text = " ".join(
                _span_text(span) for span in line.get("spans", [])
            ).strip()
            box = fitz.Rect(line["bbox"])
            if text and box.y0 >= top:
                rows.append((box.y0, text))
    return rows


def footer_furniture_top(doc, sample=6, depth=160.0, near=110.0):
    """Where repeated bottom-of-page text starts, or ``None`` when there is none.

    The nominal band is 45pt deep, but a document with a generous bottom margin
    puts its footer higher than that: the proposal PDF's "Page 1 of 4" sits
    55pt above the paper edge, so the editor neither showed it nor erased it and
    a new footer was simply added *below* the old one. Widening the band blindly
    would risk swallowing the last line of body text, so the extension is based
    on evidence: a line that recurs near the bottom of most pages, with only its
    digits varying, is furniture, not prose.
    """
    pages = list(doc)[:sample]
    if len(pages) < 2:
        return None

    try:
        return _footer_furniture_top(pages, depth, near)
    except Exception as exc:  # pragma: no cover - defensive, one bad page
        logger.debug("Footer band detection skipped: %s", exc)
        return None


def _footer_furniture_top(pages, depth, near):
    # Only the bottom ``near`` points are candidates: a lone number higher up is
    # far more likely to be a table cell or an equation number, and treating it
    # as furniture would erase body content (this paper's body sits at y=633).
    entries = []  # (page_index, y0, key, text)
    counts = Counter()
    for index, page in enumerate(pages):
        seen = set()
        for y0, text in _bottom_rows(page, depth):
            if y0 < page.rect.height - near:
                continue
            key = _repeat_key(text)
            entries.append((index, y0, key, text.strip()))
            if key not in seen:
                seen.add(key)
                counts[key] += 1

    threshold = max(2, (len(pages) * 3 + 4) // 5)

    def furniture(key):
        if counts[key] < threshold:
            return False
        # A row made only of digits is a page number only if the number tracks
        # the page. Repeating "2026" verbatim on every page is more likely a
        # footer's year, but repeating "1" is a table row number, not furniture.
        if not any(char.isalpha() for char in key):
            values = {text for _, _, k, text in entries if k == key}
            return len(values) >= 2
        return True

    repeated = {key for key in counts if furniture(key)}
    if not repeated:
        return None

    tops = [y0 for _, y0, key, _ in entries if key in repeated]
    return min(tops) if tops else None


def zone_rect(page, which, footer_top=None):
    """The band to read or write, extended to furniture found above the nominal one."""
    rect = band_rect(page, which)
    if which == "footer" and footer_top is not None:
        top = min(rect.y0, footer_top - 2.0)
        if top < rect.y0:
            rect = fitz.Rect(rect.x0, top, rect.x1, rect.y1)
    return rect


# Real headers often straddle the nominal 45pt line - the reference document's
# runs from y=35.9 to y=49.2. Judging membership by the span's centre and
# redacting its whole box keeps such a header replaceable without widening the
# zone into the body.
CLIP_TOLERANCE = 8.0

# Body text on a page with no top margin starts right at the paper edge. Header
# furniture never does: a template with a 36pt top margin puts the header
# baseline around y=49. Refusing to treat the first 30pt as a header zone is what
# stops an edit from deleting a body line, and erring that way is deliberate -
# a stale header is visible and fixable, deleted body text is not.
NEAR_EDGE = 30.0


def _span_text(span):
    return " ".join((span.get("text") or "").split())


def zone_spans(page, rect, which="header", force_text=None):
    """Text spans belonging to a header/footer band.

    ``force_text`` is the header the editor was showing when the user picked it.
    Spans matching it count as furniture wherever they sit, which is what lets
    the user target a specific header the heuristics would otherwise skip.
    """
    search = fitz.Rect(rect.x0 - 4, rect.y0 - CLIP_TOLERANCE,
                       rect.x1 + 4, rect.y1 + CLIP_TOLERANCE)
    forced = " ".join(force_text.split()) if force_text else None

    spans = []
    for block in page.get_text("dict", clip=search).get("blocks", []):
        for line in block.get("lines", []):
            for span in line.get("spans", []):
                text = _span_text(span)
                if not text:
                    continue

                if forced is not None:
                    if forced in text or text in forced:
                        spans.append(span)
                    continue

                box = fitz.Rect(span["bbox"])
                centre_y = (box.y0 + box.y1) / 2
                if rect.y0 - CLIP_TOLERANCE <= centre_y <= rect.y1 + CLIP_TOLERANCE:
                    baseline = span["origin"][1] if span.get("origin") else box.y1
                    if which == "header" and baseline < NEAR_EDGE:
                        continue
                    if which == "footer" and baseline > page.rect.height - NEAR_EDGE:
                        continue
                    spans.append(span)
    return spans


# ---------------------------------------------------------------------------
# Reading a band back as left and right sections
# ---------------------------------------------------------------------------

# A gap wider than this is a column break rather than a word space. Word spacing
# in body text runs to about a quarter of the font size; the gap between a
# left-aligned subject and a right-aligned ID in a report header is far wider
# than that. The threshold also scales with the font so a large header does not
# get read as one column.
COLUMN_GAP_MIN = 18.0

# Two spans belong to the same row when their baselines are this close, relative
# to the font size. Keying rows on the exact top of the box instead put the page
# number on its own line: Word exported it at y0=793.5 against the footer's
# 793.3, an eighth of a point apart, which is a baseline rounding difference
# rather than a second row.
ROW_TOLERANCE = 0.6


def zone_words(page, rect, which="header", force_text=None):
    """Words of a band, each carrying its span's font size.

    A span is not the same thing as a column. Word and LibreOffice routinely emit
    a whole footer line as one span with a long run of literal spaces between the
    left text and the right text, so ``band_columns`` (which looks for a gap
    *between* spans) sees a single span and flattens the two columns into one
    string. Reading word boxes instead keeps the gap, so "DEPSTAR    Department
    of Computer Science" round-trips as left and right instead of becoming one
    centred line.
    """
    spans = zone_spans(page, rect, which, force_text)
    if not spans:
        return []

    boxes = [(fitz.Rect(s["bbox"]), float(s.get("size") or 0)) for s in spans]
    search = fitz.Rect(rect.x0 - 4, rect.y0 - CLIP_TOLERANCE,
                       rect.x1 + 4, rect.y1 + CLIP_TOLERANCE)

    words = []
    for x0, y0, x1, y1, word, *_ in page.get_text("words", clip=search):
        text = " ".join((word or "").split())
        if not text:
            continue
        cx = (x0 + x1) / 2.0
        cy = (y0 + y1) / 2.0
        size = 0.0
        for sbox, ssize in boxes:
            if sbox.x0 - 1 <= cx <= sbox.x1 + 1 and sbox.y0 - 1 <= cy <= sbox.y1 + 1:
                size = ssize
                break
        words.append({"bbox": (x0, y0, x1, y1), "text": text, "size": size})
    return words


def band_rows(spans):
    """Spans grouped into rows by baseline proximity, top to bottom."""
    ordered = sorted(
        spans,
        key=lambda s: ((fitz.Rect(s["bbox"]).y0 + fitz.Rect(s["bbox"]).y1) / 2,
                       fitz.Rect(s["bbox"]).x0),
    )
    rows = []
    for span in ordered:
        box = fitz.Rect(span["bbox"])
        centre = (box.y0 + box.y1) / 2
        tolerance = max(2.0, ROW_TOLERANCE * (span.get("size") or 0))

        for row in rows:
            if abs(centre - row["centre"]) <= tolerance:
                row["spans"].append(span)
                row["centre"] = sum(
                    (fitz.Rect(s["bbox"]).y0 + fitz.Rect(s["bbox"]).y1) / 2
                    for s in row["spans"]
                ) / len(row["spans"])
                break
        else:
            rows.append({"centre": centre, "spans": [span]})
    return [row["spans"] for row in rows]


def band_columns(spans):
    """A band's spans grouped into rows, then into columns within each row.

    This is what makes "the left and the right are both in the page" survive a
    round trip. A real report header is two things on one line - the subject on
    the left, the ID on the right - and PyMuPDF reports them as separate spans
    with a wide gap between them. Joining them with a space, as the reader used
    to, collapses the layout: the editor then shows one string, and saving
    rewrites the whole line as a single centred block, so the ID ends up in the
    middle of the page instead of flush right.
    """
    result = []
    for row in band_rows(spans):
        row = sorted(row, key=lambda s: fitz.Rect(s["bbox"]).x0)
        columns = [[row[0]]]
        for previous, span in zip(row, row[1:]):
            gap = fitz.Rect(span["bbox"]).x0 - fitz.Rect(previous["bbox"]).x1
            biggest = max(span.get("size") or 0, previous.get("size") or 0)
            if gap > max(COLUMN_GAP_MIN, 1.2 * biggest):
                columns.append([span])
            else:
                columns[-1].append(span)
        result.append([" ".join(_span_text(s) for s in column) for column in columns])
    return result


def _page_number_field(cell, page_number, page_count):
    """Turn a cell that is only this page's number into a ``{PAGE}`` macro.

    Without this a 16-page document reads as having 16 different footers,
    ``different_odd_even`` comes back True purely because the number changes,
    and a save then freezes page 2's number onto every left-hand page.

    Only an outermost column is considered, because a page number lives in a
    corner. A bare number in the middle of a footer is far more likely to be part
    of the content - a roll number, a year, a version - and turning that into a
    field would silently replace the user's data.
    """
    stripped = cell.strip()
    if not stripped.isdigit() or len(stripped) > 4:
        return cell

    value = int(stripped)
    if page_number is not None and value == page_number:
        return "{PAGE}"
    if page_count and value == page_count and value != (page_number or 0):
        return "{NUMPAGES}"
    return cell


def band_text(page, which="header", page_number=None, page_count=None,
              force_text=None, rect=None):
    """The band's text as the editor should show it, sections joined by a tab.

    One extraction path, used by the reader, by the "apply to matching text
    only" filter and by the tests, so the three can never disagree about what a
    page's furniture says. Reading used to clip to the raw band while erasing
    searched with ``CLIP_TOLERANCE`` of slack, so a header sitting just outside
    the band was visible in the editor, failed to match when targeted, and was
    then drawn a second time on top of itself.

    ``rect`` lets the caller supply a band that was extended for furniture
    sitting above the nominal one (see ``zone_rect``).
    """
    rect = rect or band_rect(page, which)
    # Word boxes, not span boxes: one span can hold several columns separated by
    # literal spaces (see ``zone_words``).
    rows = band_columns(zone_words(page, rect, which, force_text))
    if not rows:
        return ""

    lines = []
    for columns in rows:
        cells = columns[:]
        # Only the outermost columns can be a page number - a bare number in the
        # middle of a footer is far more likely to be a roll number, a year or a
        # version. A footer whose only column is the page number is an outermost
        # column too, and was left as a literal "1": the editor then showed a
        # fixed number where the user had typed {PAGE}, and re-saving froze it.
        cells[0] = _page_number_field(cells[0], page_number, page_count)
        cells[-1] = _page_number_field(cells[-1], page_number, page_count)
        if len(cells) == 2:
            lines.append(join_parts(cells[0], cells[1]))
        elif len(cells) >= 3:
            lines.append(join_3_parts(cells[0], cells[1], cells[2]))
        else:
            lines.append(" ".join(cells))
    return "\n".join(line for line in lines if line)


# ---------------------------------------------------------------------------
# Inheriting the look of the furniture being replaced
# ---------------------------------------------------------------------------

# Base-14 names, indexed by family then weight. PyMuPDF can only write these
# without embedding a font file, so a detected family is mapped onto the closest
# one instead of silently becoming Helvetica.
BASE14_BOLD = {"tiro": "tibo", "helv": "hebo", "cour": "cobo"}
BASE14_ITALIC = {"tiro": "tiit", "helv": "heit", "cour": "coit"}

BASE14_FAMILIES = (
    ("courier", "cour"), ("mono", "cour"),
    ("times", "tiro"), ("serif", "tiro"), ("roman", "tiro"),
    ("cambria", "tiro"), ("georgia", "tiro"), ("garamond", "tiro"),
    ("book", "tiro"), ("minion", "tiro"),
    ("helvetica", "helv"), ("arial", "helv"), ("calibri", "helv"),
    ("segoe", "helv"), ("verdana", "helv"), ("tahoma", "helv"),
)

BASE14_CODES = frozenset(
    list(BASE14_BOLD) + list(BASE14_ITALIC) + ["hebi", "tibi", "cobi"]
) | {code for code in ("tiro", "helv", "cour")}

# The names a browser actually understands, so a detected style can be shown to
# the user and echoed back in the preview instead of a raw PDF font code.
BASE14_DISPLAY = {
    "tiro": "Times New Roman", "tibo": "Times New Roman",
    "tiit": "Times New Roman", "tibi": "Times New Roman",
    "helv": "Helvetica", "hebo": "Helvetica",
    "heit": "Helvetica", "hebi": "Helvetica",
    "cour": "Courier New", "cobo": "Courier New",
    "coit": "Courier New", "cobi": "Courier New",
}


def base14_font(name):
    """Map a font name onto a base-14 code, keeping bold and italic.

    The old mapping tested only for the family, so ``TimesNewRomanPS-BoldMT``
    became ``tiro`` and a bold header came back regular. Weight is part of a
    header's appearance and has to survive the round trip.
    """
    if not name:
        return "helv"
    key = str(name).strip().lower()
    if key in BASE14_CODES:
        return key

    family = "helv"
    for needle, code in BASE14_FAMILIES:
        if needle in key:
            family = code
            break

    if any(word in key for word in ("bold", "black", "heavy", "semibold", "demibold")):
        return BASE14_BOLD[family]
    if any(word in key for word in ("italic", "oblique")):
        return BASE14_ITALIC[family]
    return family


def _span_rgb(span):
    """A span's colour as the float triple ``insert_textbox`` wants."""
    packed = span.get("color")
    if packed is None:
        return None
    try:
        packed = int(packed)
    except (TypeError, ValueError):
        return None
    return (((packed >> 16) & 255) / 255.0,
            ((packed >> 8) & 255) / 255.0,
            (packed & 255) / 255.0)


def band_style(spans):
    """The dominant ``(font, size, colour)`` of the furniture being replaced.

    Weighted by character count rather than taken from the first span, so one
    stray glyph in a different font does not decide the look of the whole band.
    Returns ``(None, None, None)`` when there is no furniture to learn from.
    """
    if not spans:
        return None, None, None

    weights = {}
    for span in spans:
        text = _span_text(span)
        if not text:
            continue
        key = (base14_font(span.get("font")),
               round(float(span.get("size") or 0), 1),
               span.get("color"))
        weights[key] = weights.get(key, 0) + len(text)

    if not weights:
        return None, None, None

    font, size, packed = max(weights.items(), key=lambda item: item[1])[0]
    return font, (size or None), _span_rgb({"color": packed})


def _style_report(spans):
    """The band's look in a shape the editor can display.

    "Match document" is only a useful promise if the user can see what it is
    going to match, so the detected font, weight, size and colour are reported
    back alongside the text rather than being applied invisibly.
    """
    font, size, rgb = band_style(spans)
    if font is None and size is None:
        return None
    return {
        "font": BASE14_DISPLAY.get(font, "Helvetica"),
        "bold": font in ("tibo", "hebo", "cobo"),
        "italic": font in ("tiit", "heit", "coit", "tibi", "hebi", "cobi"),
        "size": size,
        "color": "#%02x%02x%02x" % tuple(round(c * 255) for c in (rgb or (0, 0, 0))),
    }


def text_column(page, which="header", erased_box=None, fallback=None):
    """The horizontal text column a replacement should be aligned to.

    A PDF has no page margins, so the only trustworthy column is the one the
    existing furniture already occupies. Writing to a fixed inset instead put a
    rewritten header 64pt left of the body text and 47pt right of it on an A4
    lab report whose margins sat at x=72 and x=540 - furniture hanging into the
    paper edge, visibly not part of the document.
    """
    width = page.rect.width
    if erased_box is not None and erased_box.width > 1:
        left, right = erased_box.x0, erased_box.x1
    elif fallback:
        left, right = fallback
    else:
        left, right = FALLBACK_INSET, width - FALLBACK_INSET

    left = max(EDGE_INSET, min(float(left), width - MIN_COLUMN))
    right = min(width - EDGE_INSET, max(float(right), left + MIN_COLUMN))
    return left, right


def body_column(doc, sample=4):
    """The body's own text column, sampled from the first few pages.

    Only used for pages that carry no furniture at all, so a first-time header
    lands on the text column instead of an arbitrary inset.

    Where body text *stops* is not where the text column *ends*. A page holding
    one short paragraph ends its text at x=191 while its margin is at 523, and
    using that as the column's right edge left the left section 45pt wide - too
    narrow for any header, so the first header added to a document without one
    was rejected and nothing was written. The column is therefore widened to
    cover both the observed text and the default text width.
    """
    for index, page in enumerate(doc):
        if index >= sample:
            break
        rect = band_rect(page, "header")
        floor = fitz.Rect(EDGE_INSET, rect.y1 + CLIP_TOLERANCE,
                          page.rect.width - EDGE_INSET,
                          band_rect(page, "footer").y0 - CLIP_TOLERANCE)
        left, right = None, None
        for block in page.get_text("dict", clip=floor).get("blocks", []):
            for line in block.get("lines", []):
                for span in line.get("spans", []):
                    if not _span_text(span):
                        continue
                    box = fitz.Rect(span["bbox"])
                    left = box.x0 if left is None else min(left, box.x0)
                    right = box.x1 if right is None else max(right, box.x1)
        if left is None:
            continue

        # Where body text stops is not where the text column ends: a page holding
        # one short paragraph stops at x=191 while its margin is at 523. The
        # column is therefore the union of the observed text and the default
        # text width, so it can only ever be at least as wide as a normal margin.
        # Using only the observed extent is what left the left section 45pt wide
        # and silently refused to write a first header at all.
        left = min(left, FALLBACK_INSET)
        right = max(right, page.rect.width - FALLBACK_INSET)
        if right - left >= MIN_COLUMN:
            return left, right
    return None


def body_top(doc, sample=4):
    """Where body text first starts, or ``None`` when there is none.

    A new band may grow downwards into the space above the body, but only into
    space that is actually free. A fixed growth allowance does not know that the
    body of this document starts at y=76, and gives up on text that would have
    fitted in the gap.
    """
    for index, page in enumerate(doc):
        if index >= sample:
            break
        floor = fitz.Rect(EDGE_INSET, band_rect(page, "header").y1 + CLIP_TOLERANCE,
                          page.rect.width - EDGE_INSET,
                          band_rect(page, "footer").y0 - CLIP_TOLERANCE)
        tops = [fitz.Rect(span["bbox"]).y0
                for block in page.get_text("dict", clip=floor).get("blocks", [])
                for line in block.get("lines", [])
                for span in line.get("spans", [])
                if _span_text(span)]
        if tops:
            return min(tops)
    return None


def clear_zone_text(page, rect, which="header", force_text=None):
    """Erase only the text that already occupies a band.

    A full-band white rectangle is what used to blank body content; redacting
    each span's own box keeps everything outside those boxes - including
    images, rules and body text - exactly as it was.
    """
    try:
        spans = zone_spans(page, rect, which, force_text)
        if not spans:
            return 0

        for span in spans:
            page.add_redact_annot(fitz.Rect(span["bbox"]), fill=(1, 1, 1))

        page.apply_redactions(
            images=fitz.PDF_REDACT_IMAGE_NONE,
            graphics=fitz.PDF_REDACT_LINE_ART_NONE,
            text=fitz.PDF_REDACT_TEXT_REMOVE,
        )
        return len(spans)
    except Exception as e:
        logger.warning("Could not clear existing text from a header/footer band: %s", e)
        return 0


def _written_lines(page, clip):
    """How many lines of text ended up inside ``clip``."""
    total = 0
    for block in page.get_text("dict", clip=clip).get("blocks", []):
        total += len(block.get("lines", []))
    return total


def _fits(page_rect, body, inner, fontsize, fontname, align):
    """The largest size at or below ``fontsize`` that lays ``body`` out in ``inner``.

    ``insert_textbox`` never reports "this does not fit" the way the old code
    assumed. Given a narrow box it silently *wraps* onto a second line and
    reports success, so shrinking never triggered and the overflow line landed
    below the band, where it was clipped - a header of
    "Practical2_AWDF_24DCS140.pdf" came back missing its "p". The line count is
    therefore checked explicitly: furniture wraps only when the author asked it
    to, with a newline.

    The second pass is what stops genuinely long text from vanishing. Refusing to
    wrap meant a 300-character header could not be laid out at any legal size, so
    it reported "does not fit" and was dropped on the floor - the editor showed
    the text, the save succeeded, and the PDF had no header at all. When nothing
    fits on the requested number of lines, wrapping is allowed as long as the
    lines stay inside ``inner``: ``insert_textbox`` returns a negative height when
    the text runs past the bottom of its box, so vertical containment is still
    checked, and nothing can escape the band.

    Asking the question on a scratch page is what lets the caller leave the
    existing furniture alone instead of erasing it and only then discovering
    there was no room for the replacement.
    """
    allowed = max(1, len(body.split("\n")))
    size = float(fontsize)

    for max_lines in (allowed, None):
        probe_size = size
        while probe_size >= 6.0:
            try:
                probe = fitz.open()
                page = probe.new_page(width=page_rect.width, height=page_rect.height)
                written = page.insert_textbox(
                    inner, body, fontsize=probe_size, fontname=fontname, align=align,
                )
                lines = _written_lines(page, inner) if written >= 0 else 0
                probe.close()
            except Exception:
                # An empty/infinite box (possible when the body starts above the
                # old header) cannot be laid out at any size. Reporting it as a
                # fit let the writer call insert_textbox unprotected and abort
                # the whole document, so this is a genuine "does not fit".
                return None

            if written >= 0 and lines > 0 and (max_lines is None or lines <= max_lines):
                return probe_size
            probe_size -= 1.0

    return None


def _ensure_box(box, page_height, min_height=8.0):
    """Clamp a layout rectangle so it is finite, non-empty and on the page.

    The band geometry is heuristic: on a document whose first lines are tall
    enough to look like body text, the "body ceiling" can sit *above* the old
    header, which produced a rectangle with a negative height. PyMuPDF refuses
    such a box, and because the fit check treated the refusal as success the
    error surfaced later and failed the entire save. Growing the box to at least
    one line keeps the header on the page instead of dropping the request.
    """
    x0, y0, x1, y1 = box
    if x1 <= x0:
        x1 = x0 + 1.0
    min_height = max(1.0, float(min_height))
    limit = max(min_height, page_height - EDGE_INSET)
    y0 = max(0.0, min(float(y0), limit - min_height))
    y1 = float(y1)
    # Always leave room for at least one line: a box clamped to a couple of
    # points high is "non-empty" but still cannot lay any text out.
    if y1 < y0 + min_height:
        y1 = y0 + min_height
    if y1 > limit:
        y1 = limit
        y0 = max(0.0, y1 - min_height)
    return fitz.Rect(float(x0), y0, float(x1), y1)


def _zone_box(page, rect, erased_box, which="header", fallback_column=None,
              fontsize=DEFAULT_FONT_SIZE, body_ceiling=None, wide=False):
    """The box a replacement header/footer is laid out in.

    ``insert_textbox`` writes downwards from the top of its rectangle, so the top
    edge is what decides where the text lands, and it has to sit on the old
    furniture. The footer branch used to set the top to ``old_top - ZONE_GROWTH``,
    growing the box *upwards* to make room; that moved the rewritten footer 18pt
    above where it had been, which put it outside the band entirely - so the
    edit reported success and the footer then read as absent.

    Growth is therefore added to the far edge, and the near edge stays put on both
    sides. Horizontally the box is the text column the document already uses.
    ``wide`` widens that column to the body's when the replacement has more than
    one section: a document whose old footer was a short centred "Page 3 of 4"
    would otherwise squeeze a new "Confidential ... 4" into the same narrow strip
    instead of placing it flush left and right.
    """
    left, right = text_column(page, which, erased_box, fallback_column)
    if wide:
        if fallback_column:
            left = min(left, fallback_column[0])
            right = max(right, fallback_column[1])
        else:
            left = min(left, FALLBACK_INSET)
            right = max(right, page.rect.width - FALLBACK_INSET)
    height = page.rect.height

    # A band with nothing to replace can grow into the empty space above the body.
    # The fixed ZONE_GROWTH allowance is a guess at that space, and a document
    # whose body starts at y=288 has far more of it: a two-sided header of 300
    # characters per side needs 41pt at the smallest legal size against the 34.8pt
    # the fixed allowance allows, so both sections were rejected and the header
    # was written as nothing at all. Growth is therefore bounded by where the body
    # actually begins, which is the only thing that makes it safe to go further.
    ceiling = body_ceiling
    growth = ZONE_GROWTH
    if ceiling is not None:
        growth = max(growth, ceiling - rect.y1)

    if erased_box is None:
        # A brand new band has no baseline to inherit, so placement is derived
        # from the font instead: the first baseline lands about 1.075em below the
        # box's top edge.
        #
        # A new *header* is pushed to the far edge of its band. Anchored at the
        # near edge, 12pt text put its baseline at y=20.8 - exactly where the
        # first line of body text sits on a marginless page - so ``zone_spans``
        # rightly refused to read it back as furniture and the header looked as
        # though it had never been written. Sitting low, just above the body, is
        # also where a template with a real top margin puts its header.
        #
        # A new *footer* is anchored at the near edge of its band, which is the
        # existing behaviour and already reads back correctly; the far edge is
        # the page itself, so pushing text down there would bury it in the
        # NEAR_EDGE margin that keeps body text from being mistaken for a footer.
        size = max(1.0, float(fontsize))
        ascent = 1.075 * size

        if which == "header":
            baseline = rect.y1 - BAND_INSET
            floor = rect.y1 + growth
            if ceiling is not None:
                # The ceiling is where the body starts, not a hint about how far
                # to grow: adding it to the band edge would put the box's bottom
                # below the ceiling and let a long header be drawn over the first
                # line of body text.
                floor = min(floor, ceiling)
            return _ensure_box(
                (left, baseline - ascent, right,
                 min(floor, height - EDGE_INSET)),
                height, min_height=max(1.0, 1.6 * size),
            )

        top = rect.y0
        return _ensure_box(
            (left, top, right,
             min(top + max(ascent * 1.6, rect.height), height - EDGE_INSET)),
            height, min_height=max(1.0, 1.6 * size),
        )

    if which == "header":
        top = erased_box.y0 - 2
        floor = max(rect.y1, erased_box.y1)
        if ceiling is not None:
            floor = min(floor + ZONE_GROWTH, ceiling)
        else:
            floor += ZONE_GROWTH
        return _ensure_box(
            (left, top, right, min(floor, height - EDGE_INSET)),
            height, min_height=max(1.0, 1.6 * float(fontsize)),
        )

    top = erased_box.y0 - 2
    bottom = erased_box.y1 + ZONE_GROWTH
    return _ensure_box(
        (left, top, right, min(bottom, height - EDGE_INSET)),
        height, min_height=max(1.0, 1.6 * float(fontsize)),
    )


# How far a replacement may extend past the furniture it replaces. Enough for a
# second or third line, small enough to stay well clear of the body: the AWDF and
# OSD reports both start their body around y=76.
ZONE_GROWTH = 18.0

# How far inside a band's far edge a brand new header's baseline is placed.
# Without it the first line lands on the same y as body text on a marginless
# page and cannot be recognised as furniture.
BAND_INSET = 6.0


# Base-14 PDF fonts carry WinAnsi, and PyMuPDF maps anything outside it to '?'
# instead of raising. Rewriting the footer of a report whose text read
# "DEPSTAR (CSE) - 5CSE - 2(C)" with an en dash produced
# "DEPSTAR (CSE) ? 5CSE - 2(C)": the save returned success and silently
# corrupted the text, one '?' per occurrence on every page. These substitutions
# keep the meaning and stay inside the font.
PDF_SAFE_TEXT = {
    "‐": "-", "‑": "-", "‒": "-", "–": "-", "―": "-",
    "—": "--", "―": "--",
    "‘": "'", "’": "'", "‚": ",", "‛": "'",
    "“": '"', "”": '"', "„": '"', "‟": '"',
    "…": "...",
    "•": "-", "‣": "-", "⁃": "-",
    " ": " ", " ": " ", " ": " ", " ": " ",
    "": "", "‌": "", "‍": "", "﻿": "",
    "′": "'", "″": '"',
    "­": "",
}

# Above Latin-1 nothing can be assumed renderable in a base-14 font.
_PDF_SAFE_LIMIT = 0xFF


def pdf_safe_text(text):
    """``text`` with typographic characters folded into the base-14 repertoire.

    Anything still outside Latin-1 after this cannot be drawn in a base-14 font.
    PyMuPDF would emit '?' for it, so it is dropped and logged: losing a glyph is
    bad, but silently writing a page full of question marks is worse, and the log
    says exactly what was dropped.
    """
    if not text:
        return text

    out = []
    dropped = set()
    for char in text:
        if ord(char) <= _PDF_SAFE_LIMIT:
            out.append(char)
            continue
        replacement = PDF_SAFE_TEXT.get(char)
        if replacement is None:
            dropped.add(char)
            continue
        out.append(replacement)

    if dropped:
        logger.warning(
            "Header/footer text has %d character(s) a base-14 PDF font cannot "
            "show and they were dropped: %s",
            len(dropped), " ".join(f"U+{ord(c):04X}" for c in sorted(dropped)),
        )
    return "".join(out)


def _zone_sections(text, page_number, page_count, title, filename):
    """The rendered left, center and right sections of one variant's text."""
    left_raw, center_raw, right_raw = split_3_parts(text)
    return (render(pdf_safe_text(left_raw), page_number, page_count, title, filename),
            render(pdf_safe_text(center_raw), page_number, page_count, title, filename),
            render(pdf_safe_text(right_raw), page_number, page_count, title, filename))


def _uses_full_width(text, alignment):
    """Whether a replacement should span the document's full text column.

    Multi-section text is laid out left/center/right and needs the whole column;
    a single section only needs it when the user chose left or right alignment,
    because a centred line in a narrow old band is already where it belongs.
    """
    return "\t" in (text or "") or (alignment or "center").lower() in ("left", "right")


def _zone_plan(sections, inner, alignment, fontname="helv", fontsize=10.0):
    """Which box and alignment each section of a band is written into."""
    left = sections.get("left", "")
    center = sections.get("center", "")
    right = sections.get("right", "")

    if center:
        col_w = inner.width / 3.0
        plan = []
        if left.strip():
            plan.append(("left", fitz.Rect(inner.x0, inner.y0, inner.x0 + col_w, inner.y1), fitz.TEXT_ALIGN_LEFT))
        if center.strip():
            plan.append(("center", fitz.Rect(inner.x0 + col_w, inner.y0, inner.x1 - col_w, inner.y1), fitz.TEXT_ALIGN_CENTER))
        if right.strip():
            plan.append(("right", fitz.Rect(inner.x1 - col_w, inner.y0, inner.x1, inner.y1), fitz.TEXT_ALIGN_RIGHT))
        return tuple(plan)

    if right and not left.strip():
        return (("right", fitz.Rect(inner.x0, inner.y0, inner.x1, inner.y1),
                 fitz.TEXT_ALIGN_RIGHT),)

    if right:
        try:
            reserved = fitz.get_text_length(right, fontname=fontname,
                                            fontsize=fontsize)
        except Exception:
            reserved = inner.width / 2
        gap = max(6.0, float(fontsize))
        split = inner.x1 - reserved - gap

        if split > inner.x0 + inner.width * 0.35:
            return (("left", fitz.Rect(inner.x0, inner.y0, split, inner.y1),
                     fitz.TEXT_ALIGN_LEFT),
                    ("right", fitz.Rect(split + gap, inner.y0, inner.x1, inner.y1),
                     fitz.TEXT_ALIGN_RIGHT))

        middle = inner.x0 + inner.width / 2
        return (("left", fitz.Rect(inner.x0, inner.y0, middle, inner.y1),
                 fitz.TEXT_ALIGN_LEFT),
                ("right", fitz.Rect(middle, inner.y0, inner.x1, inner.y1),
                 fitz.TEXT_ALIGN_RIGHT))

    align = PDF_ALIGNMENTS.get((alignment or "center").lower(), fitz.TEXT_ALIGN_CENTER)
    return (("left", inner, align),)


def write_pdf_zone(page, rect, text, page_number, page_count, fontname,
                   fontsize, alignment, color=DEFAULT_COLOR, erased_box=None,
                   title="", filename="", which="header", fallback_column=None,
                   body_ceiling=None):
    """Write one header/footer band, with this page's field values resolved.

    When the old text was found it is replaced in its own vertical position, so
    an edited header stays on the same line instead of jumping to the top.

    Text containing a tab is written as two or three sections: left, center, right.
    """
    if text is None:
        return False

    sections = dict(zip(("left", "center", "right"),
                        _zone_sections(text, page_number, page_count, title, filename)))
    inner = _zone_box(page, rect, erased_box, which, fallback_column, fontsize,
                      body_ceiling, wide=_uses_full_width(text, alignment))
    plan = _zone_plan(sections, inner, alignment, fontname, fontsize)
    if not any(sections.get(name, "").strip() for name, _, _ in plan):
        return False

    written = True
    for name, box, align in plan:
        body = sections.get(name, "")
        if not body.strip():
            continue
        written &= _write_pdf_text(page, box, body, page.rect, fontname,
                                   fontsize, color, align)
    return bool(written)


def zone_fits(page, rect, text, erased_box, which, alignment, fontname, fontsize,
              title="", filename="", page_number=1, page_count=1,
              fallback_column=None, body_ceiling=None):
    """Whether every section of a band can be laid out, trying smaller sizes.

    ``insert_textbox`` writes nothing and returns a negative height when text
    does not fit. Asking that question before erasing the old furniture is what
    keeps a too-long header from being wiped and replaced with nothing.
    """
    sections = dict(zip(("left", "center", "right"),
                        _zone_sections(text, page_number, page_count, title, filename)))
    inner = _zone_box(page, rect, erased_box, which, fallback_column, fontsize,
                      body_ceiling, wide=_uses_full_width(text, alignment))
    for name, box, align in _zone_plan(sections, inner, alignment, fontname, fontsize):
        body = sections.get(name, "")
        if not body.strip():
            continue
        if _fits(page.rect, body, box, fontsize, fontname, align) is None:
            return False
    return True


def _write_pdf_text(page, box, body, page_rect, fontname, fontsize, color, align):
    """Lay one aligned section out in ``box``, shrinking rather than dropping it."""
    size = _fits(page_rect, body, box, fontsize, fontname, align)
    if size is None:
        return False
    return page.insert_textbox(
        box, body, fontsize=size, fontname=fontname, color=color,
        align=align, overlay=True,
    ) >= 0


def _union_box(spans):
    box = fitz.Rect(spans[0]["bbox"])
    for span in spans[1:]:
        box |= fitz.Rect(span["bbox"])
    return box


def apply_pdf_headers_footers(doc, spec: dict, fontname=None, fontsize=None,
                              header_align="center", footer_align="center",
                              title="", filename="", targets=None, color=None):
    """Apply the header/footer spec to every page of an open PDF.

    ``fontname``/``fontsize``/``color`` left as ``None`` mean "keep whatever the
    page already looks like". That is the default from the editor, because
    rewriting a black 12pt bold Times header as 10pt grey Helvetica is a visible
    downgrade the user did not ask for; the change they asked for was to the
    words.
    """
    targets = targets or {}
    page_count = doc.page_count
    fallback_column = body_column(doc)
    top = body_top(doc)
    footer_top = footer_furniture_top(doc)
    # The gap a new header may grow into, stopping short of the body. The footer
    # grows the other way, towards the paper edge, which has no such limit.
    body_ceiling = None if top is None else max(top - ZONE_GROWTH, 0.0)
    touched = {"header": 0, "footer": 0}
    failed = []

    for index, page in enumerate(doc):
        page_number = index + 1
        for which in ("header", "footer"):
            rect = zone_rect(page, which, footer_top)
            wanted = text_for_page(spec.get(which), page_number)
            if wanted is None:
                continue

            # Resolve the fields *before* touching the page. Erasing first and
            # writing afterwards loses the header entirely whenever the requested
            # text turns out to be empty - which is exactly what an emptied text
            # box, or a page whose variant was never filled in, produced.
            sections = _zone_sections(wanted, page_number, page_count, title, filename)
            if not any(part.strip() for part in sections):
                continue

            spans = zone_spans(page, rect, which, targets.get(which))
            erased_box = _union_box(spans) if spans else None

            inherited_font, inherited_size, inherited_color = band_style(spans)
            use_font = fontname or inherited_font or "helv"
            use_size = float(fontsize or inherited_size or DEFAULT_FONT_SIZE)
            if color is not None:
                use_color = color
            else:
                use_color = inherited_color or DEFAULT_COLOR

            align_name = header_align if which == "header" else footer_align

            # Prove the replacement fits *before* erasing the old furniture.
            # Otherwise a header too long for its band is wiped and then nothing
            # is drawn in its place, which is how a header disappears entirely.
            if not zone_fits(page, rect, wanted, erased_box, which, align_name,
                             use_font, use_size, title=title, filename=filename,
                             page_number=page_number, page_count=page_count,
                             fallback_column=fallback_column,
                             body_ceiling=body_ceiling):
                failed.append((which, page_number))
                continue

            if spans:
                clear_zone_text(page, rect, which, targets.get(which))
            ok = write_pdf_zone(
                page, rect, wanted, page_number, page_count, use_font, use_size,
                align_name, color=use_color, erased_box=erased_box, title=title,
                filename=filename, which=which, fallback_column=fallback_column,
                body_ceiling=body_ceiling,
            )
            if ok:
                touched[which] += 1
            else:
                failed.append((which, page_number))

    if failed:
        # Reported rather than swallowed: a header that is too long for its band
        # is a problem the user has to be told about, not a silent no-op.
        logger.warning(
            "Header/footer text did not fit its band on %d page(s): %s",
            len(failed), sorted({f"{w} p{n}" for w, n in failed})[:8],
        )
        touched["failed"] = [
            {"zone": w, "page": n} for w, n in failed[:20]
        ]
        touched["failure_count"] = len(failed)
    return touched


# ---------------------------------------------------------------------------
# DOCX
# ---------------------------------------------------------------------------

def _field_char(kind):
    element = OxmlElement("w:fldChar")
    element.set(qn("w:fldCharType"), kind)
    return element


def _add_field_run(paragraph, name, placeholder=""):
    """Append a real Word field (``{ PAGE }`` and friends) to a paragraph.

    Word and LibreOffice recalculate it on open; the cached result between the
    field separator and end keeps something sensible on screen before that
    happens, so a header never reads as blank in a preview.
    """
    paragraph.add_run()._r.append(_field_char("begin"))

    instr_run = paragraph.add_run()
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = f" {name} "
    instr_run._r.append(instr)

    paragraph.add_run()._r.append(_field_char("separate"))
    result_run = paragraph.add_run(placeholder)
    paragraph.add_run()._r.append(_field_char("end"))
    return result_run


def _add_tab_run(paragraph):
    run = paragraph.add_run()
    run._r.append(OxmlElement("w:tab"))
    return run


def _apply_tab_stops(paragraph, stops):
    """Set a header/footer paragraph's tab stops exactly, style included.

    ``stops`` is a list of ``(position_emu, alignment)``.

    Word merges the tab stops of the paragraph *style* with the paragraph's own,
    so writing a single right tab left the Header style's 3.25in centre tab in
    force. A two-section header's first tab therefore jumped to the middle of the
    page and the right text landed there - which is exactly the broken layout the
    editor used to produce.

    Two details make this reliable:

    * inherited positions are overridden with explicit ``clear`` entries, and
    * positions are handed to python-docx as ``Emu`` objects, because ``w:pos``
      is stored in twips. The old code wrote an EMU value straight into the
      attribute, putting the stop roughly 4000 inches to the right where Word
      simply ignored it.
    """
    tab_stops = paragraph.paragraph_format.tab_stops
    tab_stops.clear_all()

    wanted = {int(position): alignment for position, alignment in stops}
    try:
        inherited = [int(stop.position)
                     for stop in paragraph.style.paragraph_format.tab_stops]
    except Exception:
        inherited = []

    for position in inherited:
        if position in wanted:
            continue
        try:
            tab_stops.add_tab_stop(Emu(position), WD_TAB_ALIGNMENT.CLEAR)
        except Exception:
            pass

    for position, alignment in sorted(wanted.items()):
        try:
            tab_stops.add_tab_stop(Emu(position), alignment)
        except Exception:
            pass


def write_docx_paragraph(paragraph, text, font_name=None, font_size=None,
                         alignment=None, title="", text_width=None):
    """Replace a header/footer paragraph's content, honouring field macros.

    A tab in ``text`` splits it into a left, centre and right section. The
    paragraph then carries matching tab stops, so the subject stays at the left
    margin, the centre sits in the middle and the ID sits flush right - the
    layout Word produces when someone types tabs between the three.

    The font is applied to every run, not only to the field runs. Applying it
    only inside the field branch meant the literal text of a header came out in
    whatever the document default happened to be, so choosing Times New Roman
    12pt in the editor changed the page number and left the words alone.
    """
    # Empty the paragraph completely, keeping only its formatting properties.
    # Removing just ``paragraph.runs`` left other children behind - notably a
    # ``w:fldSimple`` page number from the old footer, which reappeared in front
    # of the new text ("1Confidential") because it is not part of ``runs``.
    paragraph_el = paragraph._p
    for child in list(paragraph_el):
        if child.tag != qn("w:pPr"):
            paragraph_el.remove(child)

    if alignment and alignment.lower() in ALIGNMENTS:
        paragraph.alignment = ALIGNMENTS[alignment.lower()]

    left_raw, center_raw, right_raw = split_3_parts(text)

    def style(run):
        if font_name:
            run.font.name = font_name
        if font_size:
            run.font.size = Pt(font_size)

    def emit(chunk):
        for kind, value in parse_segments(chunk):
            if kind == "text":
                if value:
                    style(paragraph.add_run(value))
                continue
            style(_add_field_run(paragraph, value,
                                 placeholder=field_value(value, 1, 1, title)))

    if not text_width:
        # Fall back to US Letter with 1in margins; a stop a little short still
        # reads correctly rather than being parked off the page.
        text_width = int(6.5 * 914400)
    text_width = int(text_width)

    if center_raw:
        _apply_tab_stops(paragraph, [
            (text_width // 2, WD_TAB_ALIGNMENT.CENTER),
            (text_width, WD_TAB_ALIGNMENT.RIGHT),
        ])
        emit(left_raw)
        _add_tab_run(paragraph)
        emit(center_raw)
        if right_raw:
            _add_tab_run(paragraph)
            emit(right_raw)
    elif right_raw:
        _apply_tab_stops(paragraph, [(text_width, WD_TAB_ALIGNMENT.RIGHT)])
        emit(left_raw)
        _add_tab_run(paragraph)
        emit(right_raw)
    else:
        _apply_tab_stops(paragraph, [])
        emit(text)


def part_style(part):
    """The ``(font_name, size)`` of a header/footer part's existing text.

    Lets "match the document" mean the same thing for DOCX as it does for PDF:
    keep the look the part already had instead of imposing Helvetica 10pt on a
    header that was Times New Roman 12pt bold.
    """
    try:
        for paragraph in part.paragraphs:
            for run in paragraph.runs:
                if not run.text.strip():
                    continue
                return (run.font.name or None,
                        run.font.size.pt if run.font.size else None)
    except Exception:
        pass
    return None, None


def _single_paragraph(container):
    """A header/footer part reduced to exactly one empty paragraph.

    Clearing text but leaving the paragraphs behind leaves blank lines that push
    the *body* down - which is another way a header change silently reflows a
    document.
    """
    paragraphs = list(container.paragraphs)
    if not paragraphs:
        return container.add_paragraph()
    keep = paragraphs[0]
    for extra in paragraphs[1:]:
        extra._p.getparent().remove(extra._p)
    for run in list(keep.runs):
        run._r.getparent().remove(run._r)
    return keep


def _field_macro(instruction):
    """The ``{PAGE}``-style macro for a Word field instruction, if it has one."""
    name = (instruction or "").strip().split(" ")[0].upper()
    return "{" + name + "}" if name in FIELD_NAMES else None


def _paragraph_text(paragraph):
    """A header paragraph's text with Word fields rendered as editor macros.

    ``paragraph.text`` drops the field instruction and keeps only the cached
    result, so a PAGE field read back as page 1's literal "1". The editor then
    showed a fixed number instead of ``{PAGE}`` and re-saving froze it onto every
    page. Walking the runs keeps the macro. Unknown fields (TOC, IF, ...) fall
    back to their cached result rather than disappearing.
    """
    out = []
    state = None        # "instruction" while reading instrText, "result" after it
    instruction = ""
    macro = None

    def add(text):
        if text:
            out.append(text)

    nodes = (
        node for node in paragraph._p.iter(qn("w:r"), qn("w:fldSimple"))
        if not any(a.tag == qn("w:fldSimple") for a in node.iterancestors())
    )
    for node in nodes:
        if node.tag == qn("w:fldSimple"):
            name = node.get(qn("w:instr"))
            resolved = _field_macro(name)
            if resolved:
                add(resolved)
            else:
                add("".join(node.itertext()).strip())
            continue

        for child in node.iterchildren():
            tag = child.tag
            if tag == qn("w:fldChar"):
                kind = child.get(qn("w:fldCharType"))
                if kind == "begin":
                    state, instruction, macro = "instruction", "", None
                elif kind == "separate":
                    macro = _field_macro(instruction)
                    state = "result"
                    if macro:
                        add(macro)
                elif kind == "end":
                    state, instruction, macro = None, "", None
            elif tag == qn("w:instrText"):
                if state == "instruction":
                    instruction += child.text or ""
            elif state == "result" and macro is not None:
                # Known field: the macro already stands in for the cached value.
                continue
            elif tag == qn("w:t"):
                add(child.text or "")
            elif tag == qn("w:tab"):
                add("\t")
            elif tag in (qn("w:br"), qn("w:cr")):
                add("\n")
    return "".join(out)


def _part_text(part):
    return "\n".join(_paragraph_text(p) for p in part.paragraphs).strip()


def _all_parts(section, which):
    if which == "header":
        return [section.header, section.even_page_header, section.first_page_header]
    return [section.footer, section.even_page_footer, section.first_page_footer]


EMPTY_SPEC = {"all": None, "odd": None, "even": None, "first": None}


def restrict_docx_spec(doc, spec, target_header=None, target_footer=None):
    """Blank a zone's spec when no section currently carries the target text.

    This preserves the editor's "apply to the header I clicked" behaviour: if the
    document's headers all differ from what the editor showed, nothing is written.
    """
    result = {which: dict(variants or EMPTY_SPEC) for which, variants in spec.items()}

    for which, target in (("header", target_header), ("footer", target_footer)):
        if target is None:
            continue
        wanted = " ".join(target.split())
        matched = any(
            " ".join(_part_text(part).split()) == wanted
            for section in doc.sections
            for part in _all_parts(section, which)
        )
        if not matched:
            result[which] = dict(EMPTY_SPEC)

    return result


def apply_docx_headers_footers(doc, spec: dict, font_name=None, font_size=None,
                               header_align="center", footer_align="center",
                               title=""):
    """Apply the header/footer spec to every section of a DOCX."""
    touched = {"header": 0, "footer": 0}

    for section in doc.sections:
        header_spec = spec.get("header") or {}
        footer_spec = spec.get("footer") or {}

        wants_odd_even = any(
            (variants.get("odd") is not None or variants.get("even") is not None)
            for variants in (header_spec, footer_spec)
        )
        wants_first = any(
            variants.get("first") is not None
            for variants in (header_spec, footer_spec)
        )

        if wants_odd_even:
            _enable_odd_even_headers(doc)
            section.different_first_page_header_footer = wants_first
        elif wants_first:
            section.different_first_page_header_footer = True
        else:
            # Switching a previously odd/even document back to "all pages" must
            # switch the setting off too, or Word keeps using the stale even part.
            _disable_odd_even_headers(doc)
            section.different_first_page_header_footer = False

        for which, align in (("header", header_align), ("footer", footer_align)):
            variants = spec.get(which) or {}
            if not variants or all(v is None for v in variants.values()):
                continue

            for variant, part in _docx_parts(section, which, variants):
                wanted = _docx_variant_text(variants, variant)
                paragraph = _single_paragraph(part)
                if wanted is None:
                    # This variant is not part of the new header/footer, but an
                    # earlier edit may have left text in the part. Leaving it
                    # behind is how a "side-specific" header survived being
                    # replaced with a single line for every page.
                    if _clear_paragraph(paragraph):
                        touched[which] += 1
                    continue

                # "Match the document" means keep the part's own font unless the
                # user actually chose one. Read before the paragraph is emptied,
                # because afterwards there is nothing left to read it from.
                if font_name is None or font_size is None:
                    existing_font, existing_size = part_style(part)
                    run_font = font_name or existing_font
                    run_size = font_size or existing_size
                else:
                    run_font, run_size = font_name, font_size

                # The tab stops that position the centre/right sections are
                # measured from this section's text column, so a document with
                # wider or narrower margins still lines up with its body text.
                text_width = None
                try:
                    text_width = int(section.page_width
                                     - section.left_margin
                                     - section.right_margin)
                except Exception:
                    text_width = None

                write_docx_paragraph(paragraph, wanted, run_font, run_size,
                                     align, title, text_width=text_width)
                touched[which] += 1

    return touched


def _clear_paragraph(paragraph) -> bool:
    """Empty a header/footer paragraph, leaving one empty run behind.

    Word wants at least one paragraph in a header part, so the runs are emptied
    rather than the paragraph removed.
    """
    runs = paragraph.runs
    if not runs:
        if not paragraph.text.strip():
            return False
        paragraph.add_run("")
        return True
    for run in runs[1:]:
        run._r.getparent().remove(run._r)
    runs[0].text = ""
    # A field code left behind would re-render on open.
    for field in paragraph._p.findall(qn("w:fldSimple")):
        paragraph._p.remove(field)
    for instr in paragraph._p.iter(qn("w:instrText")):
        parent = instr.getparent()
        if parent is not None:
            parent.text = ""
    return True


def _disable_odd_even_headers(doc):
    """Turn Word's "different odd & even pages" document setting back off."""
    settings = doc.settings.element
    element = settings.find(qn("w:evenAndOddHeaders"))
    if element is not None:
        settings.remove(element)


def _docx_parts(section, which, variants):
    """The header/footer parts a section needs written, in a stable order."""
    if which == "header":
        first, odd, even = section.first_page_header, section.header, section.even_page_header
    else:
        first, odd, even = section.first_page_footer, section.footer, section.even_page_footer

    side_specific = variants.get("odd") is not None or variants.get("even") is not None
    if not side_specific:
        # No odd/even split: writing the default part alone would leave the
        # document-wide odd/even setting pointing at stale text, so clear the
        # even (and first) parts when they exist.
        yield "all", odd
        yield "even", even
        yield "first", first
        return

    yield "odd", odd
    yield "even", even
    if variants.get("first") is not None:
        yield "first", first


def _docx_variant_text(variants, variant):
    """Which text belongs in a part, falling back the way Word does."""
    if variant == "even":
        return variants.get("even")
    if variant == "first":
        return variants.get("first")
    if variant == "odd":
        return variants.get("odd")
    # The blanket part: prefer an explicit value, else the odd side's.
    return variants.get("all", variants.get("odd"))


def _enable_odd_even_headers(doc):
    """Turn on Word's "different odd & even pages" document setting."""
    settings = doc.settings.element
    if settings.find(qn("w:evenAndOddHeaders")) is None:
        settings.append(OxmlElement("w:evenAndOddHeaders"))


def read_docx_headers_footers(doc) -> dict:
    """Report the header/footer variants a DOCX already defines.

    Odd/even are reported separately so the editor can prefill both sides instead
    of showing one and silently overwriting the other.
    """
    result = {
        "headers": [], "footers": [],
        "header_odd": None, "header_even": None, "header_first": None,
        "footer_odd": None, "footer_even": None, "footer_first": None,
        "different_odd_even": False, "different_first": False,
    }
    try:
        seen_h = set()
        seen_f = set()

        def part_text(part):
            return _part_text(part)

        for section in doc.sections:
            if section.different_first_page_header_footer:
                result["different_first"] = True
            odd_h = part_text(section.header)
            even_h = part_text(section.even_page_header)
            if even_h and even_h != odd_h:
                result["different_odd_even"] = True
            if odd_h and odd_h not in seen_h:
                seen_h.add(odd_h)
                result["headers"].append(odd_h)
            if even_h and even_h not in seen_h:
                seen_h.add(even_h)
                result["headers"].append(even_h)

            odd_f = part_text(section.footer)
            even_f = part_text(section.even_page_footer)
            if even_f and even_f != odd_f:
                result["different_odd_even"] = True
            if odd_f and odd_f not in seen_f:
                seen_f.add(odd_f)
                result["footers"].append(odd_f)
            if even_f and even_f not in seen_f:
                seen_f.add(even_f)
                result["footers"].append(even_f)

            if result["header_odd"] is None and odd_h:
                result["header_odd"] = odd_h
            if result["header_even"] is None and even_h:
                result["header_even"] = even_h
            if result["header_first"] is None and part_text(section.first_page_header):
                result["header_first"] = part_text(section.first_page_header)
            if result["footer_odd"] is None and odd_f:
                result["footer_odd"] = odd_f
            if result["footer_even"] is None and even_f:
                result["footer_even"] = even_f
            if result["footer_first"] is None and part_text(section.first_page_footer):
                result["footer_first"] = part_text(section.first_page_footer)

        return result
    except Exception as e:
        logger.error("Error reading DOCX headers/footers: %s", e)
        return result


def _middle_page_number_column(doc, which, sample=8, footer_top=None):
    """The middle column that is this page's number on every sampled page.

    An outermost bare number is recognised per page by ``band_text``, but a
    three-column band often centres the page number ("Left  {PAGE}  Right").
    Read back literally, page 3's "3" and page 2's "2" look like two different
    headers, so ``different_odd_even`` flips on and the editor pre-fills a
    side-specific layout that the document never had. A bare number in the middle
    is legitimately data (a year, a roll number), which is why it is not converted
    blindly; it is only treated as a field when it tracks the page number across
    pages.
    """
    checked = 0
    matched = 0
    for index, page in enumerate(doc):
        if index >= sample:
            break
        rect = zone_rect(page, which, footer_top)
        rows = band_columns(zone_words(page, rect, which))
        if len(rows) != 1:
            continue
        cells = rows[0]
        if len(cells) < 3:
            continue
        middle = cells[1].strip()
        if not middle.isdigit():
            continue
        checked += 1
        if int(middle) == index + 1:
            matched += 1
    # One page is a coincidence, not a pattern.
    return 1 if checked >= 2 and matched == checked else None


def read_pdf_headers_footers(doc) -> dict:
    """Report the header/footer bands of an open PDF, split by page side.

    Every page is read through ``band_text``, so a two-column header comes back
    tab-separated and a page number comes back as a ``{PAGE}`` macro. That is
    what lets the editor show the left and right sections separately and re-save
    them without flattening the layout.

    It is also what stops a false positive on ``different_odd_even``. Comparing
    raw band text made a document with one footer and a page number look like it
    had different left and right footers, purely because "1" and "2" differ; the
    editor then opened in side-specific mode and a save wrote page 2's literal
    number onto every even page in the document.
    """
    result = {
        "headers": [], "footers": [],
        "header_odd": None, "header_even": None, "header_first": None,
        "footer_odd": None, "footer_even": None, "footer_first": None,
        "different_odd_even": False, "different_first": False,
        "header_style": None, "footer_style": None,
    }
    try:
        seen = {"header": set(), "footer": set()}
        styles = {"header": None, "footer": None}
        longest_seen = {"header": 0, "footer": 0}
        odd_headers = []
        odd_footers = []
        page_count = doc.page_count
        footer_top = footer_furniture_top(doc)
        middle_field = {
            which: _middle_page_number_column(doc, which, footer_top=footer_top)
            for which in ("header", "footer")
        }

        for index, page in enumerate(doc):
            page_number = index + 1
            for which in ("header", "footer"):
                rect = zone_rect(page, which, footer_top)
                spans = zone_spans(page, rect, which)
                text = band_text(page, which, page_number, page_count, rect=rect)
                if text and middle_field[which] is not None:
                    cells = text.split("\t")
                    if len(cells) >= 3:
                        cells[1] = _page_number_field(
                            cells[1], page_number, page_count,
                        )
                        text = "\t".join(cells)
                if not text:
                    continue

                if text not in seen[which]:
                    seen[which].add(text)
                    result["headers" if which == "header" else "footers"].append(text)

                # Whichever band carries the most text is the one most worth
                # keeping, so its look is what "Match document" reports on.
                longest = max((len(_span_text(s)) for s in spans), default=0)
                if longest > longest_seen[which]:
                    longest_seen[which] = longest
                    styles[which] = _style_report(spans)

                # The odd side is the document's *default* header, which is what pages
                # after the first one use. Filling it from page 1 would report a
                # cover page's text as the default, so an odd/even document with
                # a distinct cover shows the wrong default in the editor and
                # saving it flattens the cover onto every odd page.
                if page_number % 2:
                    if page_number == 1:
                        if result[f"{which}_first"] is None:
                            result[f"{which}_first"] = text
                    elif result[f"{which}_odd"] is None:
                        result[f"{which}_odd"] = text
                else:
                    slot = f"{which}_even"
                    if result[slot] is None:
                        result[slot] = text
                # Page 1 is odd but carries the *first-page* variant, so it says
                # nothing about which text the normal odd side uses. Collecting
                # it here would make the comparison below compare page 1 with
                # itself.
                if page_number % 2 and page_number > 1:
                    (odd_headers if which == "header" else odd_footers).append(text)
                # A single-page document has no later odd page to fall back on,
                # so page 1 is the odd side as well.
                if page_number == 1 and page_count == 1 and result[f"{which}_odd"] is None:
                    result[f"{which}_odd"] = text

        result["header_style"] = styles["header"]
        result["footer_style"] = styles["footer"]

        result["different_odd_even"] = (
            bool(result["header_even"] and result["header_odd"]
                 and result["header_odd"] != result["header_even"])
            or bool(result["footer_even"] and result["footer_odd"]
                    and result["footer_odd"] != result["footer_even"])
        )
        # "Different first page" is a claim about page 1 against the pages that
        # follow, so the normal side has to be read from a page other than page
        # 1. Page 1 is odd, so on a document whose only odd page is page 1,
        # header_odd *is* the first-page text and the two compared equal -
        # a 3-page document with a cover header read back as a plain
        # all-pages header, and re-saving flattened the cover.
        def first_page_differs(first, odd_pages):
            if not first:
                return False
            later = [text for text in odd_pages if text]
            return bool(later) and all(text != first for text in later)

        result["different_first"] = (
            first_page_differs(result["header_first"], odd_headers)
            or first_page_differs(result["footer_first"], odd_footers)
        )
        return result
    except Exception as e:
        logger.error("Error reading PDF headers/footers: %s", e)
        return result