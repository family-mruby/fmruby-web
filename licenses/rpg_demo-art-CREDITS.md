# Art credits

Every picture in this directory is under **CC0 1.0** (public domain dedication), except `own/`,
which we drew for this game (under the app's license).
The game ships baked copies of them (screen colours, cut into sheets) in `scenario/gfx/`;
`tools/bake_gfx.rb` makes those from the files here.
Checked on 2026-12-14 against each page's license field on OpenGameArt.

| Directory | Asset | Author | Source | License |
|---|---|---|---|---|
| `world/` | 16x16 Puny World Tileset (`punyworld-overworld-tileset.png`) | Shade | https://opengameart.org/content/16x16-puny-world-tileset | CC0 |
| `dungeon/` | 16x16 Puny Dungeon Tileset (`punyworld-dungeon-tileset.png`, from `puny_dungeon_v1.zip`) | Shade | https://opengameart.org/content/16x16-puny-dungeon-tileset | CC0 |
| `characters/` | Puny Characters (the sheets from `puny-characters.zip`) | Shade | https://opengameart.org/content/puny-characters | CC0 |
| `kenney/` | Roguelike pack (`roguelikeSheet_transparent.png`) and Roguelike Indoor pack (`roguelikeIndoor_transparent.png`), each with its `License-*.txt` | Kenney (www.kenney.nl; the Roguelike pack with Lynn Evers) | https://opengameart.org/node/39320 , https://opengameart.org/content/roguelike-indoor-pack | CC0 (checked 2026-12-15: the License.txt in each zip and the OpenGameArt pages) |
| `monsters/` | 50+ Monsters Pack 2D, front views (`mNN.png` = "Monster #NN Front Normal Color Palette", `mNN_alt.png` = the alternative palette) | isaiah658 | https://opengameart.org/node/167826 | CC0 (see `monsters/Credits.txt`) |

Notes:

- `own/throne.png`: the throne in the castle, drawn for this game (Kenney's and Puny's sheets have none).
- `own/mountain.png`: a peak and a hill for the field, drawn for this game in Puny World's rock colours
  (Puny World has no mountains).
- `own/land.png`: field pieces drawn for this game on Puny World's grass and in mountain.png's rock colours:
  mounds, tall grass, flowers, and a big peak (2x2 squares).
- `own/tower.png`: the eastern watchtower on the field (16x32), drawn for this game in Puny World's
  castle-wall colours.

- The Puny zips carry no LICENSE file. The OpenGameArt pages say CC0; the author's itch.io
  page shows CC BY 4.0 in its metadata. We go by the OpenGameArt release (CC0) and credit
  Shade anyway, which satisfies either.
- Monsters #26 and #47 are isaiah658's versions of j0j0n4th4n's CC0 designs
  (https://opengameart.org/content/flute-snake-lite, https://opengameart.org/content/mollufant).
- The monster pack has no names on purpose; the names in `scenario/monsters.json` are ours.
- The game's credits screen names Shade, Kenney and isaiah658 (and j0j0n4th4n).
- Kenney's sheets have 16x16 squares 17 px apart (a 1 px gap); the `.tiles` files say so on their `art` line.
