import docx
import fitz
import pytest
from docx.oxml.ns import qn

from RapidDoc.backend.app.services import header_footer as hf
from RapidDoc.backend.app.services.docx_editor import (
    apply_docx_styling,
    get_docx_headers_footers,
)
from RapidDoc.backend.app.services.pdf_editor import (
    apply_pdf_styling,
    get_pdf_headers_footers,
)