"""Tests of python_markdown_blocks (scripts/mkdocs_hooks.py), run by build-docs-site.sh.

Each case renders a GitHub-style (CommonMark) source with the extensions of mkdocs.yml
and checks the HTML that the site shows.

    python -m unittest discover -s scripts -p 'test_mkdocs_hooks.py'
"""

from __future__ import annotations

import re
import unittest

import markdown
from mkdocs_hooks import python_markdown_blocks

EXTENSIONS = ["admonition", "attr_list", "sane_lists", "tables", "pymdownx.superfences"]


def render(source):
    html = markdown.markdown(python_markdown_blocks(source), extensions=EXTENSIONS)
    # Only the structure: no whitespace between tags, no <p> inside loose items.
    html = re.sub(r"\s+", " ", re.sub(r">\s+<", "><", html.strip()))
    return re.sub(r"</?p>", "", html)


class ListsTest(unittest.TestCase):
    def test_list_right_after_a_paragraph(self):
        self.assertEqual(
            render("Fonti:\n- una\n- due\n"),
            "Fonti:<ul><li>una</li><li>due</li></ul>",
        )

    def test_nested_by_two_and_three_spaces(self):
        self.assertEqual(
            render("- a\n  - b\n- c\n\n1. uno\n   - x\n2. due\n"),
            "<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>"
            "<ol><li>uno<ul><li>x</li></ul></li><li>due</li></ol>",
        )

    def test_outer_item_after_an_indented_paragraph(self):
        self.assertEqual(
            render("- a\n  - b\n\n  testo di a\n- c\n"),
            "<ul><li>a<ul><li>b</li></ul>testo di a</li><li>c</li></ul>",
        )

    def test_another_bullet_after_numbered_items_starts_another_list(self):
        self.assertEqual(
            render("- a:\n  1. uno\n  2. due\n  - nota\n- b\n"),
            "<ul><li>a:<ol><li>uno</li><li>due</li></ol>"
            "<ul><li>nota</li></ul></li><li>b</li></ul>",
        )

    def test_ordered_list_with_parenthesis_and_start(self):
        self.assertEqual(
            render("1) Principi\n\n2) Regole\n\nTesto\n\n3) Tre\n"),
            "<ol><li>Principi</li><li>Regole</li></ol>"
            'Testo<ol start="3"><li>Tre</li></ol>',
        )

    def test_numbered_on_list_after_a_paragraph(self):
        self.assertEqual(
            render("**Coda**\n29. una\n30. due\n"),
            '<strong>Coda</strong><ol start="29"><li>una</li><li>due</li></ol>',
        )

    def test_a_number_inside_a_paragraph_stays_text(self):
        self.assertEqual(render("Dal\n2021. Poi\n"), "Dal 2021. Poi")

    def test_lazy_line_continues_the_item(self):
        self.assertEqual(render("- a\ncontinua\n"), "<ul><li>a continua</li></ul>")


class BlocksTest(unittest.TestCase):
    def test_table_right_after_a_paragraph(self):
        self.assertEqual(
            render("**A.**\n| x | y |\n|---|---|\n| 1 | 2 |\n"),
            "<strong>A.</strong><table><thead><tr><th>x</th><th>y</th></tr></thead>"
            "<tbody><tr><td>1</td><td>2</td></tr></tbody></table>",
        )

    def test_fence_inside_an_item_with_text_after(self):
        html = render("1. Avvia:\n   ```sh\n   up -d\n   ```\n   Poi.\n2. Fine\n")
        self.assertTrue(html.startswith('<ol><li>Avvia:<div class="highlight">'), html)
        self.assertTrue(html.endswith("</div>Poi.</li><li>Fine</li></ol>"), html)

    def test_fence_after_a_paragraph_and_its_content_untouched(self):
        self.assertEqual(
            render("**Anatomia**\n```\n- non una lista\n```\n"),
            '<strong>Anatomia</strong><div class="highlight"><pre><span></span>'
            "<code>- non una lista </code></pre></div>",
        )

    def test_inline_code_with_three_backticks_is_not_a_fence(self):
        self.assertEqual(
            render("```x``` in linea\n\n- a\n  - b\n"),
            "<code>x</code> in linea<ul><li>a<ul><li>b</li></ul></li></ul>",
        )

    def test_block_quote_after_a_list(self):
        self.assertEqual(
            render("- a\n- b\n\n> Nota\n> - x\n> - y\n"),
            "<ul><li>a</li><li>b</li></ul>"
            "<blockquote>Nota<ul><li>x</li><li>y</li></ul></blockquote>",
        )

    def test_thematic_break_after_a_list(self):
        self.assertEqual(
            render("- a\n- b\n---\ntesto\n"),
            "<ul><li>a</li><li>b</li></ul><hr />testo",
        )

    def test_html_comment_is_left_alone(self):
        self.assertEqual(
            render("Testo\n<!--\n- a\n-->\nAltro\n"), "Testo<!-- - a -->Altro"
        )


if __name__ == "__main__":
    unittest.main()
