# Self-Contained Presentation HTML & PDF Spec

Shared Plan B delivery contract for `ops-docs` (all standalone deliverables) and `ops-pentest-report`. Always author and verify the comprehensive `.md` source **first**, then adapt it into `.html` and render `.pdf`.

## 1. Self-Containment & Fact-Parity Rules

- **Strict Fact Parity**: restructure narrative order, condense raw appendices, and add visual layout, but every number, verdict, severity/CVSS score, rating, command flag, and limitation in `.html` / `.pdf` must match `.md` with zero drift.
- **Zero Repo Links**: remove every repo-relative URL (`./`, `../`, `file://`). External `https://` links are allowed.
- **100% Offline HTML**: zero `<link rel="stylesheet" href="http...">`, external `<script src="...">`, CDN icons, or webfont imports. Put all CSS in `<style>`, diagrams as inline `<svg>` (or `archify` offline exports), and system fonts in CSS (`system-ui, -apple-system, "Segoe UI", "PingFang SC", "Noto Sans CJK SC", sans-serif` + monospace stack).
- **Redaction**: strip secrets, internal hostnames, tokens, and PII before emission.

## 2. Print-Clean CSS Paged Media Blueprint (Chrome 131+)

Follow this baseline inside `<style>` so screen reading and PDF pagination both hold up:

```css
@page {
  size: A4;
  margin: 18mm 14mm 18mm 14mm;
  /* For ops-pentest-report, set @top-left content to the TLP marking (e.g. "TLP:AMBER"). */
  @top-left {
    content: "<Title or Classification>";
    font: 8pt system-ui, -apple-system, sans-serif;
    color: #475569;
  }
  @bottom-right {
    content: "Page " counter(page) " of " counter(pages);
    font: 8pt system-ui, -apple-system, sans-serif;
    color: #475569;
  }
}
*, *::before, *::after {
  box-sizing: border-box;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
h1, h2, h3, h4 { break-after: avoid; page-break-after: avoid; }
p { orphans: 3; widows: 3; }
thead { display: table-header-group; }
/* Wrap flex/grid cards inside a block element before applying break-inside: avoid (Chromium quirk). */
.block-card, tr, figure, pre, blockquote { break-inside: avoid; page-break-inside: avoid; }
@media print {
  .no-print { display: none !important; }
  details:not([open]) { display: block; }
}
```

Gotchas to respect:
- Chrome ignores `@page` margin boxes without `content:` or when page margin is `0`, and margin boxes do not inherit `body` font/color styles — style each `@top-*` / `@bottom-*` explicitly.
- Keep main page cards clean light-background by default (`#ffffff` / `#f8fafc`) so printed PDFs read crisply on paper and monitors; preserve dark/accent contrast on small status badges with `print-color-adjust: exact`.

## 3. Zero-Script PDF Export & Verification

Resolve an installed headless browser and print without browser-injected headers (so `@page` margin boxes render cleanly):

```bash
# macOS Google Chrome
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --disable-gpu --no-pdf-header-footer \
  --print-to-pdf="<output.pdf>" "<input.html>"

# Linux Chrome / Chromium (try google-chrome or chromium)
google-chrome --headless=new --disable-gpu --no-pdf-header-footer \
  --print-to-pdf="<output.pdf>" "<input.html>"
```

If Chrome CLI is unavailable directly, use `playwright-cli` (`open` -> `pdf`, or Node Playwright with `{ format: 'A4', printBackground: true, preferCSSPageSize: true }`) if installed. If no browser/PDF runtime is present, deliver `.md` + `.html`, explicitly mark PDF delivery `blocked`, and report the missing browser binary.

**Post-render verification gate before returning:**
1. Grep `.md` and `.html` to confirm zero repo-relative links (`href="\./`, `href="\.\./`, `file://`) and zero remote stylesheet/script dependencies (`https?://.*\.css`, `<script src=`).
2. Confirm `<output.pdf>` exists, is non-empty, and matches `.html` content (check page count / visual render via `pdftoppm` + `read_file` or QuickLook/browser inspection when available).
