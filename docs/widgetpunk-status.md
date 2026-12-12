# WidgetPunk redesign: status (branch Beta only)

Updated 2026-12-11. Work happens only on `Beta` (betaoverlay.sandschi.xyz). No PR, no merge to `main`.

## Done (pushed to origin/Beta)
- fa8f117: fonts, brand assets, widgetpunk.css, single look, two-row AppHeader, sign-in, Access pending/denied, Live Chat
- ac525b7: Settings tabs (Overlay / Sound and Media / Account), zoom + old shell files removed
- 21adce7: History, Users, Remote
- fea2fee: Broadcasters, KaraFun (partly), Karaoke (partly)
- 39dc770: shared form controls (Field, TextInput, Select, RangeSlider, ToggleSwitch), dialogs
- c652c3a: aligned with StreamCastMore (Settings pills, Users role select, guest-mod header, viewer mode)
- next commit: Broadcasters / Delete account / Remote per StreamCastMore (Admin + Delete account sections), Karaoke singer view per board

## Boards
All three boards read in full: StreamCast.dc.html, StreamCastKaraoke.dc.html, StreamCastMore.dc.html.

## Not verified
Logged-in screens have NOT been checked in a browser (the Browser pane has no Twitch session). Only the sign-in page
was verified visually. Build and lint pass; undefined-identifier check passes.

## Open / known
- KaraFun page: right column (Rotation Order, Party Connection, Overlay Style) is still the old grid of panels with new
  controls; board shows Rotation Order + Party Connection only (Overlay Style panel is extra, kept for features).
- Pane icons in KaraFun right column still 13px.
- Apple icon / PWA PNGs, landing page, /privacy, /terms: not part of this work.
- Remote action list keeps group headers (board has a flat list).
- Delete account dialog keeps the detailed bullet list below the board sentence (privacy-relevant detail).
