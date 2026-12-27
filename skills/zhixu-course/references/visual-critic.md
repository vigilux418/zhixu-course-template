# Independent visual review

This protocol adapts [PaperVizAgent](../NOTICE) for offline interactive lessons. Machine checks and visual review are separate requirements.

Have a read-only critic in a separate context inspect the actual PNG or JPEG files from `visual --shots` alongside the manifest, source and `critic-bundle.json`. An optional local validator is available in `engine/paperviz-critic-bridge.py`. Never substitute replay logs for viewing the screenshots.

## Evidence

Require a successful bundle. Verify the file signature and SHA-256 of each screenshot. Record the actual filenames inspected. Cover at least three distinct images and every available category among wide light initial, wide light interactive, wide dark and narrow views. Include sepia when available. If the bundle includes `htmlSha256`, copy it and supply `bundleSha256` calculated from the unmodified bundle bytes.

## Scoring

Rate each dimension from 1 to 5.

- **Faithfulness** checks the numerical result, state transitions, arrows, scales and the correspondence between the model and the drawing.
- **Readability** checks label placement, contrast, overlap, clipping, text size and narrow layouts.
- **Pedagogy** checks that input changes lead to visible consequences and an explanation of the rule. A geometric or algorithmic question requires an actual diagram.
- **Aesthetics** checks the hierarchy, spacing and use of color across light, sepia and dark themes.

Use `pending` for missing evidence. Use `revise` for incorrect results, missing states, ambiguous encoding, significant overlap or other blockers. A `pass` requires `visionVerified: true`, all required fields, no major or blocking findings, a mean score of at least 4 and no score below 3. Give concrete corrections for a revision, regenerate the screenshots and review the new bundle.

## Review object

Include the matching checksums when required. The following example shows the remaining fields.

```json
{
  "schema": "zhixu-visual-critic-review/v1",
  "id": "secant",
  "visionVerified": true,
  "verdict": "pass",
  "inspectedShots": [
    "secant-663-light-initial.jpg",
    "secant-663-light-1.jpg",
    "secant-663-dark-1.jpg",
    "secant-325-light-1.jpg",
    "secant-255-light-1.jpg"
  ],
  "scores": {
    "faithfulness": 5,
    "readability": 4,
    "pedagogy": 5,
    "aesthetics": 4
  },
  "findings": [
    {
      "severity": "minor",
      "shot": "secant-255-light-1.jpg",
      "detail": "Readouts wrap into two columns and remain clear."
    }
  ],
  "revisions": []
}
```
