# JIZURA 0.13.0

Source: https://github.com/852wa/JIZURA/tree/4c8278cef161b38b132055e7b5efa112a5d41790

jizura.js combines the following files from the source commit above, in the
order shown. The render modules load first and the selected packs follow
their upstream index order. LX runs set classification and automatic
selection after the selected registrations.

1. `src/01_util.js`
2. `src/02_fonts.js`
3. `src/02b_lang.js`
4. `src/03_text.js`
5. `src/04_styles.js`
6. `src/05_anim.js`
7. `src/05b_registry.js`
8. `src/06_layouts.js`
9. `src/07_decor.js`
10. `src/08_planner.js`
11. `src/09_render.js`
12. `src/11p_decor.js`
13. `src/11p_enter.js`
14. `src/11p_exit.js` (the `exitHold` pack)
15. `src/11p_layoutsA.js`
16. `src/11p_layoutsB.js`
17. `src/11p_looks.js`
18. `src/11p_styles.js`
19. `src/11p_treattrans.js` (adds text treatments and the transition registry)
20. `src/11q_sets.js`
21. `src/08b_omakase.js`

LX sets the version token to 0.13.0 and gives `J.plan` an optional third
argument for already parsed lyric rows. This keeps lyric punctuation literal
and preserves input timestamps. The bundled `02_fonts` code removes the Google
Fonts URL, remote stylesheet loader and remote font preloader. `J.fontCSS`
adds the bundled LX PV sc before system fallbacks. The variable-weight
text setting uses the selected offline face at its packaged weight instead
of switching away to an unbundled JP variable font. Files are concatenated
with normalized line endings and trailing whitespace.

The LX host registers bundled font faces after decoding, caps rendering at
30 FPS and a 1,280-pixel long edge, and applies its own preset and effect
limits. The app embeds WOFF2 assets as CSS data URLs. Its CSP adds only
`font-src https://lx-lyric-pv.invalid/ data:` for that purpose, and the
synthetic origin serves no remote assets.

## Fonts

All source fonts and adjacent `OFL.txt` files are from the Google Fonts
repository at commit `3be84ecb1cb6f259e6766badc72d86fcb28f5232`.

| Asset | Original under `ofl/` | License in APK |
| --- | --- | --- |
| `reggae.woff2` | `reggaeone/ReggaeOne-Regular.ttf` | `reggae-OFL.txt` |
| `rampart.woff2` | `rampartone/RampartOne-Regular.ttf` | `rampart-OFL.txt` |
| `potta.woff2` | `pottaone/PottaOne-Regular.ttf` | `potta-OFL.txt` |
| `kiwi.woff2` | `kiwimaru/KiwiMaru-Medium.ttf` | `kiwi-OFL.txt` |
| `klee.woff2` | `kleeone/KleeOne-SemiBold.ttf` | `klee-OFL.txt` |
| `shippori.woff2` | `shipporiminchob1/ShipporiMinchoB1-ExtraBold.ttf` | `shippori-OFL.txt` |
| `sc.woff2` | `notoserifsc/NotoSerifSC[wght].ttf` | `sc-OFL.txt` |

The six display faces retain JIS X 0208 level-one kanji, kana, common
punctuation and basic Latin. LX PV sc is a weight-600 instance of Noto
Serif SC with GB2312 level-one hanzi and traditional characters from
`src/lang/zh-tw.json`. All seven were subset to WOFF2 and renamed to
`LX PV <asset key>`. Each original license is included in `fonts/`.

LICENSE-JIZURA.txt contains the upstream MIT terms and copyright.
