"""Exercise the portable artifact with all network access disabled."""

from __future__ import annotations

import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "artifacts"


def main() -> None:
    """Verify routing, paired review, keyboard access, edit isolation and local I/O."""
    OUT.mkdir(exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context(viewport={"width": 1440, "height": 1000}, offline=True)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on(
            "request", lambda req: errors.append(req.url) if req.url.startswith("http") else None
        )
        page.goto((ROOT / "dist" / "relay.html").as_uri())
        page.set_default_timeout(2500)

        def click(action: str) -> None:
            page.locator(f'[data-do="{action}"]:visible').first.click()

        expect(page.locator("#review")).to_contain_text("Hold the rollout")
        page.screenshot(path=OUT / "review.png", full_page=True)
        page.pdf(
            path=ROOT / "dist" / "relay-release-review.pdf",
            print_background=True,
            prefer_css_page_size=True,
        )
        assert page.locator(".comparisonRow").count() == 6
        expect(page.locator(".incident")).to_contain_text("$34.00")
        expect(page.locator(".incident")).to_contain_text("$40.00")
        click("refund")
        expect(page.locator("#holdId")).to_have_value("H-REF-01-original")
        expect(page.locator("#modalbody")).to_contain_text("3400")
        click("close")
        click("hosted")
        expect(page.locator("#modalbody")).to_contain_text("Nebius")
        expect(page.locator("#modalbody")).to_contain_text("0.0006991")
        expect(page.locator("#modalbody tbody tr")).to_have_count(4)
        click("close")
        click("catalog")
        expect(page.locator("#modalbody")).to_contain_text("SiliconFlow")
        expect(page.locator("#modalbody")).to_contain_text("Exit 2")
        click("close")
        click("bench")
        decision = page.locator("#decision")
        expect(page.locator("#origin")).to_have_text("Recorded locally")
        expect(page.locator(".tile")).to_have_count(96)
        expect(page.locator("#study")).to_contain_text("12 answers")
        expect(decision).to_contain_text("No eligible provider")
        page.screenshot(path=OUT / "preview.png", full_page=True)
        click("holdout")
        expect(page.locator("#holdTable")).to_contain_text("144 prompts")
        expect(page.locator("#holdTable tbody tr")).to_have_count(5)
        page.screenshot(path=OUT / "holdout.png")
        page.select_option("#holdFormat", "delimited")
        page.select_option("#holdGroup", "Refunds")
        expect(page.locator("#holdTable")).to_contain_text("16 prompts")
        page.select_option("#holdId", "H-REF-13-delimited")
        expect(page.locator("#modalbody")).to_contain_text("Unverified refund limits")
        expect(page.locator("#modalbody")).to_contain_text("5600")
        page.select_option("#holdFormat", "prose")
        expect(page.locator("#modalbody")).to_contain_text("Unsupported format")
        click("close")
        click("losses")
        expect(page.locator("#lossTable strong")).to_have_text("Review all")
        page.locator("#weight").press("Home")
        expect(page.locator("#lossTable strong")).to_have_text("Guided retry")
        click("close")
        click("evidence")
        expect(page.locator("#example")).to_have_value("4")
        expect(page.locator("#modalbody")).to_contain_text("Unverified billed quantity")
        page.screenshot(path=OUT / "comparison.png")
        page.select_option("#example", "0")
        expect(page.locator("#modalbody")).to_contain_text("BX-107")
        click("close")
        click("jump")
        expect(page.locator("#sim")).to_contain_text("22/48")
        page.select_option("#guard", "schema")
        expect(page.locator("#sim")).to_contain_text("48 calls")
        page.select_option("#guard", "rules")
        page.select_option("#primary", "llama.cpp")
        expect(page.locator("#backup")).to_have_value("Ollama")
        click("path")
        expect(page.locator("#modalbody")).to_contain_text("Order SKU mismatch")
        click("close")
        page.locator("#deadline").press("Home")
        expect(page.locator("#sim")).to_contain_text("0/48")
        click("changes")
        page.locator(".breach").first.click()
        expect(page.locator("#modalbody")).to_contain_text("Latency")
        click("close")
        click("overview")
        expect(page.locator("#review")).to_be_visible()
        page.reload()
        click("bench")
        for action in ("report", "capture", "handoff"):
            click("export")
            with page.expect_download() as result:
                click(action)
            result.value.save_as(OUT / ("local-" + result.value.suggested_filename))
        report = json.loads((OUT / "local-relay-report.json").read_text())
        assert len(report["holdout"]) == 144
        page.select_option("#source", "demo")
        expect(page.locator("#holdout")).to_be_hidden()
        expect(decision).to_contain_text("Route to Juniper")
        expect(page.locator(".tile")).to_have_count(192)
        page.screenshot(path=OUT / "synthetic.png", full_page=True)
        click("sandbox")
        trial = page.locator("#trial")
        grade = page.locator("#trialgrade")
        original = trial.input_value()
        assert "BX-170" in original
        for text, expected in [
            ("{", "Invalid call"),
            (original.replace("BX-170", "BX-107"), "Correct"),
        ]:
            trial.fill(text)
            click("score")
            expect(grade).to_contain_text(expected)
        click("restore")
        expect(grade).to_contain_text("Wrong value")
        click("close")
        click("raw")
        expect(page.locator("#modalbody")).to_contain_text("BX-170")
        page.keyboard.press("Escape")
        page.locator(".tile").first.press("ArrowRight")
        expect(page.locator("#detail")).to_contain_text("REC-02")
        click("baseline")
        expect(decision).to_contain_text("Route to Cobalt")
        click("candidate")
        page.select_option("#group", "Invoices")
        expect(page.locator(".tile")).to_have_count(64)
        page.select_option("#group", "all")
        page.select_option("#goal", "latency")
        expect(decision).to_contain_text("Route to Vesper")
        click("reset")
        page.select_option("#gate", "schema")
        expect(decision).to_contain_text("Route to Cobalt")
        click("reset")
        page.locator("#floor").press("End")
        expect(decision).to_contain_text("No eligible provider")
        click("reset")
        expect(page.locator("#backtest button").first).to_contain_text("16/16 → 8/16")
        click("segment")
        expect(page.locator("#group")).to_have_value("Invoices")
        page.select_option("#group", "all")
        click("changes")
        click("loss")
        expect(page.locator("#detail")).to_contain_text("Wrong value")
        click("methods")
        expect(page.locator("#modalbody")).to_contain_text("Wilson")
        click("close")
        click("replay")
        expect(page.locator("#notice")).to_contain_text("384 responses")
        page.locator(".tile").first.click()
        for action in ("report", "csv", "capture", "handoff"):
            click("export")
            with page.expect_download() as result:
                click(action)
            result.value.save_as(OUT / result.value.suggested_filename)
        assert json.loads((OUT / "relay-report.json").read_text())["route"] == "Juniper"
        assert len((OUT / "relay-csv.csv").read_text().splitlines()) == 193
        ticket = (OUT / "relay-handoff.txt").read_text()
        assert "SYNTHETIC EXAMPLE" in ticket and "BX-170" in ticket and "REC-08" in ticket
        capture = OUT / "relay-capture.json"
        data = json.loads(capture.read_text())
        assert len(data["records"]) == 384
        data["records"].pop()
        invalid = OUT / "incomplete.json"
        invalid.write_text(json.dumps(data))
        for file in (capture, invalid):
            click("import")
            with page.expect_file_chooser() as chooser:
                click("pick")
            chooser.value.set_files(file)
            if file == capture:
                expect(page.locator("#notice")).to_contain_text("Capture loaded")
            else:
                expect(page.locator("#dialogtitle")).to_have_text("Import rejected")
                click("close")
            expect(decision).to_contain_text("Route to Juniper")
        for width in (1024, 768, 390, 320):
            page.set_viewport_size({"width": width, "height": 844})
            page.reload()
            assert page.evaluate("document.documentElement.scrollWidth") <= width, width
            if width == 390:
                page.screenshot(path=OUT / "review-mobile.png", full_page=True)
            click("holdout")
            expect(page.locator("#holdId option")).to_have_count(144)
            assert page.locator("#holdTable").evaluate(
                "t => t.offsetWidth <= t.parentElement.clientWidth"
            )
            assert page.locator("dialog").evaluate("d => d.scrollWidth <= d.clientWidth")
            if width == 390:
                page.screenshot(path=OUT / "holdout-mobile.png")
            click("close")
            click("bench")
            assert page.evaluate("document.documentElement.scrollWidth") <= width, width
            if width == 390:
                page.screenshot(path=OUT / "mobile.png", full_page=True)
                page.locator(".tile").nth(1).click()
                expect(page.locator("#detail")).to_contain_text("REC-02")
        assert not errors, errors
        browser.close()
        print(
            "Offline Chromium checks passed at five widths. Zero external requests or page errors."
        )


if __name__ == "__main__":
    main()
