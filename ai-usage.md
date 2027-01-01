# Authorship and materials

AI helped with planning, code, tests, editing and review. Codex created the CupRelay interface, vector artwork and video automation. Claude reviewed the prototype. The QR images encode plain demo strings using the locally available MIT-licensed qrcode-generator 2.0.4. No third-party library source is included.

| Date (KST) | Material and attribution |
|---|---|
| Before December 14, 2026 | Prior Qwen demo production methods informed chapter timing. No Qwen footage or service code is included. |
| December 18 | An internal, separate web mockup used a local design system based on measured Muse app and settings styles. We reused a subset of those CSS values and adapted our earlier navigation, list and button rules. We exclude these general-purpose materials from our new project work. No Muse site source, account screenshots, artwork or font files are included. |
| December 27 | CupRelay planning, return scenarios and illustration concept. |
| December 27–28 | CupRelay interface, original drawings, local ledger, competing unsigned requests, tests, calculator, documentation and new screen recordings. The first repository video had English captions and no audio track. The narrated video replaced it. |
| December 30 – January 1 | The current demo video, its narration, music, illustrated scenes and captions. See “Demo video” below. |

All cafés, people in the scenario, balances and prices are fictional. The work has no affiliation with Muse.

## Demo video

- **Voice.** The narration is the creator’s own voice, synthesized with ElevenLabs (Eleven Multilingual v2) on a paid plan. It is not a live recording.
- **Music.** Original instrumental score generated with OpenAI Sound for CupRelay. Mixed with original scan and return sound effects.
- **Pictures.** The app scenes are screenshots of the CupRelay demo. The other scenes are drawn by our own code and rendered with FFmpeg. The cafés and cup return bins are drawings, not photos of installed bins. The cup mark was generated with OpenAI image generation.
- **Testnet scenes.** Ledgers 6487112, 6487116 and 6487118 come from our separate test run. They are not the return shown on screen.
- **AI assistance.** Claude and Codex helped write, edit, render and check the video. The [VTT file](demo.vtt) contains the spoken lines.

The video uses rendered text only. No font files are included.

## Work log

On December 28, Codex added the Cloudflare shared desk, two-device instructions, read-only Stellar lookup and related tests.

Later on December 28, Codex assisted with testnet integration, SDK migration, the anonymous feedback panel, copy and layout changes, duplicate-label review and tests. The published testnet transaction references are from an actual Protocol 30 run. Independent merchant participation and physical delivery were not tested.

The December 28 review update added the receipt export, local result matching, a testnet replay for either café, inline comparison with the published run and a minimum pickup volume calculation. Codex assisted with those changes, tests and documentation.

On December 28–29, Codex assisted with the two-report shortcut, comparison of both testnet runs, offline verification of archived public transactions, shared-trip calculator, new landing screen, tests and documentation. Claude provided independent review. The archive contains public testnet records from the two earlier experiments. It does not document a real café pilot.

On December 29, Codex assisted with the deadline simulation, separate time-conditional testnet experiment, read-only verification, tests and documentation. The video does not show the deadline experiment. Codex also assisted with QA, sample report recovery, screen-specific feedback, touch controls and regression tests.

On December 29, OpenAI image generation produced the new CupRelay cup mark using our existing clay icon style guide. Codex prepared the site icons and captured new landing and receipt images. The QR labels remain unchanged.

On January 1, Claude reviewed the code, added request and storage failure tests, removed an unused browser-only storage path, fixed local links opened from another site and finished the video narration.
