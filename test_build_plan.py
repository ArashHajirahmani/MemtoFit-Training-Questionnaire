"""Publisher regressions; no remote writes or personal data required."""
import unittest
from urllib.parse import parse_qs, urlparse

import build_plan as b


def plan(finish="January 18, 2027"):
    text = "# 12 Week Program\n**Start:** October 26, 2026\n**Finish:** " + finish + "\n"
    for week in ("Ⅰ", "Ⅱ"):
        text += f"\nWEEK {week}\n"
        for day, weekday in enumerate(("Monday", "Wednesday", "Saturday"), 1):
            text += f"\n## Week {week} - Day {day} ({weekday})\n| Exercise | Sets |\n|---|---|\n| [Plank](https://example.com) | 3 x 30 sec |\n"
    return b.parse_gym(text)


def plan_text_with_extras():
    text = "# 6 Week Program\n**Start:** October 26, 2026\n**Finish:** December 7, 2026\n\nWEEK Ⅰ\n"
    text += "\n## Week Ⅰ - Day 1 (Monday)\n| Exercise | Sets |\n|---|---|\n| [Plank](https://example.com) | 3 x 30 sec |\n"
    text += "\n================================\n🎁 BONUS DAY\n================================\n\n### Support\n\n| Exercise | Sets |\n|---|---|\n| [Foam Rolling](https://example.com) | 1 x 5 min |\n"
    return text


class PublisherTests(unittest.TestCase):
    def test_duration_from_review_boundary_without_parenthetical(self):
        self.assertEqual(b.cycle_metadata(plan()), ("2026-10-26", "12"))
        self.assertEqual(b.cycle_metadata(plan("January 18, 2027 (12 Weeks)"))[1], "12")

    def test_invalid_or_conflicting_dates_fail(self):
        for finish in ("missing", "February 30, 2027", "October 26, 2026", "October 19, 2026", "January 18, 2027 (13 Weeks)"):
            with self.subTest(finish=finish), self.assertRaises(SystemExit):
                b.cycle_metadata(plan(finish))

    def test_leap_year_and_partial_final_week(self):
        self.assertEqual(b.cycle_metadata({"start": "February 26, 2028", "finish": "March 11, 2028"})[1], "2")
        self.assertEqual(b.cycle_metadata(plan("January 19, 2027"))[1], "13")

    def test_instructional_video_query(self):
        for name in ("Step-Up", "Ab Crunch Machine", "Smith Machine Squat"):
            query = parse_qs(urlparse(b.yt(name)).query)
            self.assertEqual(query["q"], [f'how to do "{name}" exercise site:youtube.com'])
            self.assertEqual(query["udm"], ["7"])
            self.assertEqual(query["tbs"], ["dur:s"])

    def test_render_keeps_all_note_defaults_empty(self):
        # A stale source section must never reintroduce anticipated symptom prompts.
        page, _ = b.render(plan(), "## Critical feedback\n| Week | Day | Feedback prompt |\n|---|---|---|\n| 1 | 2 | Setup comfort: |", "Test", "test-slot", "2026-10-13")
        self.assertIn('data-start="2026-10-26" data-weeks="12"', page)
        import re
        fields = re.findall(r'<textarea\b[^>]*>(.*?)</textarea>', page, re.S)
        self.assertEqual(len(fields), 6)
        self.assertTrue(all(value == "" for value in fields))
        self.assertNotIn('Setup comfort:', page)

    def test_open_check_in_links_to_the_portal_tile(self):
        open_text = "# Follow-up\n\n## Questions\n<!-- questions -->\n\n- **q1:** How is the shoulder?\n"
        page, _ = b.render(plan(), "", "Test", "test-slot", "2026-10-13", open_text)
        self.assertIn('class="check-in" href="/?s=test-slot&amp;home=1#check-in" target="_top"', page)
        self.assertIn("A few questions from your trainer", page)
        answered = open_text + "\n## Answers\n<!-- answers -->\n\n- **q1:** Fine\n"
        quiet, _ = b.render(plan(), "", "Test", "test-slot", "2026-10-13", answered)
        self.assertNotIn('class="check-in"', quiet)

    def test_footer_preserves_recorded_issue_date(self):
        page, _ = b.render(plan(), "", "Test", "test-slot", "2026-10-13")
        self.assertIn('Issued on <time datetime="2026-10-13">Oct 13, 2026</time>', page)
        self.assertIn('data-storage-key="memtofit-done-test-slot-2026-10-13"', page)
        self.assertNotIn('v2.1', page)
        self.assertNotIn('{{', page)

    def test_day_head_active_on_shell(self):
        page, _ = b.render(plan(), "", "Test", "test-slot", "2026-10-13")
        self.assertEqual(page.count('class="day-head"'), 6)
        self.assertEqual(page.count('class="day-head-slot"'), 6)
        self.assertEqual(page.count('class="active-on"'), 6)
        self.assertEqual(page.count('class="switch-program"'), 6)
        self.assertEqual(page.count('class="activate-day"'), 6)
        self.assertIn(">Started</span>", page)
        self.assertIn("Pick another day", page)
        self.assertIn(">Start this day</button>", page)
        for old in ("Active on", "Switch program", ">Active</button>"):
            self.assertNotIn(old, page)
        self.assertNotIn("active-on-row", page)
        self.assertNotIn('class="panel bonus-panel"', page)
        self.assertNotIn('id="bonus-tab"', page)

    def test_page_wording_for_gym_file_tokens(self):
        self.assertEqual(b.fmt_sets("3 x 8-12 (2 loads)"), "3 × 8–12 (2 weights)")
        self.assertEqual(b.display_hint("Light · Limited ROM"), "Light · Limited range")

    def test_note_box_wording(self):
        page, _ = b.render(plan(), "", "Test", "test-slot", "2026-10-13")
        self.assertEqual(page.count("<span>Workout note</span>"), 6)
        self.assertEqual(page.count("Pain, swaps, or anything off? We'll read this."), 6)
        self.assertNotIn("Note for this day", page)

    def test_program_note_uses_new_headings_and_accepts_old(self):
        new = "## About this program\nShort.\n\n## Quick key\n| On the page | Means |\n|---|---|\n| Light | Easy. |\n"
        old = "## Why this plan works\nShort.\n\n## How to read the gym file\n| On the page | Means |\n|---|---|\n| Light | Easy. |\n\n## How to use a session\n| When | Do |\n|---|---|\n| Log | Save. |\n"
        for source in (new, old):
            found = b.sections(source)
            note = b.program_note(found)
            self.assertIn("<h3>About this program</h3>", note)
            self.assertIn("<h3>Quick key</h3>", note)
            for gone in ("Why this plan works", "How to read the gym file", "How to use a session"):
                self.assertNotIn(gone, note)
        self.assertIn("<h3>Basics</h3>", b.program_note(b.sections(old)))

    def test_extras_tab_and_brief(self):
        text = plan_text_with_extras()
        notes = "## The days\n\n### Day 1\nBrief.\n\n### Rest-day extras\nOptional. Skip anytime.\n"
        page, _ = b.render(b.parse_gym(text), notes, "Test", "test-slot", "2026-10-13")
        self.assertIn("<small>OPTIONAL</small>Extras</button>", page)
        self.assertIn("<span>Rest-day extras</span>", page)
        self.assertIn("Optional. Skip anytime.", page)
        self.assertNotIn(">Bonus<", page)
        legacy, _ = b.render(b.parse_gym(text), notes.replace("### Rest-day extras", "### Bonus"), "Test", "test-slot", "2026-10-13")
        self.assertIn("Optional. Skip anytime.", legacy)

    def test_issue_date_requires_calendar_date_without_time(self):
        for value in (None, "", "20261013", "2026-02-30", "2026-10-13T12:00:00Z"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                b.issue_date(value)
        self.assertEqual(b.issue_date("2028-02-29").isoformat(), "2028-02-29")

    def test_superset_contract(self):
        self.assertEqual(b.superset_self_test(), [])


if __name__ == "__main__":
    unittest.main()
