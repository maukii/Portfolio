# Portfolio

[maukii.github.io/Portfolio](https://maukii.github.io/Portfolio/)

A late-night video shop in a PlayStation 1 kind of dark: a candle drawn live in 3D, and projects as VHS cassettes that play on a television

![The top of the page](media/social.jpg)

## Editing

Everything on the page is written in `index.html`, there is no build step

### A project on one of the two shelves

Copy one `<li class="tape-slot">` block on the Professional or the Game jam shelf and change

- `id` - `tape-` plus a short name, which also makes the link `#tape-short-name` open the page with that tape in the player
- `data-kind` - `video`, `gif` or `still`
- `data-media` - the video, GIF or picture the television shows
- `data-poster` - the picture shown until a video or GIF plays, not needed for `still`
- `data-fallback` - optional, shown if the video cannot be played
- the cover picture and the title on the cassette
- the notes inside `tape-notes`: title, date and tag, description, role and links

### A game on the itch shelf

Copy one `<li>` in the `tapes` list and change the link, the cover (315 x 250 like an itch cover), the caption and the title

The first one in the list is the one that wears the "New release" strip

### About

The text, the badges and the links are in the `about` section

## Files

- `index.html` - all the content
- `css/site.css` - the look
- `js/hero.js` - the candle, a small PS1-style WebGL renderer
- `js/shop.js` - the television, the VCR and the shelves
- `scene/` - the candle scene's geometry and its 32 px textures
- `media/` - web-sized pictures, itch covers, the fog, the cursor and the link preview picture
- `Resources/` - the original pictures and videos of the projects

## Preview

Any static server works, for example

```bash
npx serve .
```

Opened straight from disk the page shows a GIF of the candle instead of the live one, because browsers do not let a page load the scene file that way

## Good to know

- Videos only start loading when their tape is played
- The trailers in `Resources/Videos` are large, Empires & Puzzles alone is about 100 MB
- Sound is off until the visitor turns it on with the television's Sound button, which also unmutes the videos
- Clicking the candle blows it out for a moment
- The Kudzu cover is loaded from itch's image host, every other picture is in this repository
- The candle scene was made for the itch.io profile, its models and Unity scene live in the VIGIL project under `Assets/ItchProfile`

## Credits

- Fonts: [Pixelify Sans](https://fonts.google.com/specimen/Pixelify+Sans) and [Permanent Marker](https://fonts.google.com/specimen/Permanent+Marker), loaded from Google Fonts
