# FlyBar

The planes flying over you right now, on your BUSY Bar: the airline, where the flight is from and going to,
how far along its trip it is, the aircraft, and whether it is climbing or coming down.

## Setup

Install it and open it. FlyBar finds your area from your internet connection, but that is only roughly where your
internet provider is, often a few kilometres off. For "overhead" to mean over your home, enter your postal code.

## Setting your location by postal code

1. Open FlyBar's settings, either way:
   - on the BUSY Bar: **APPS**, then **FlyBar**, then **Setup**;
   - or on the BUSY Bar's web page (its address is in the BUSY app): **Apps**, then **FlyBar**.
2. In **Address or postal code**, type one of these:

   | Where you live | Type | For example |
   | --- | --- | --- |
   | Canada | your postal code, with or without the space | `K1A 0B1` or `k1a0b1` |
   | United States | your 5-digit ZIP code (ZIP+4 works too) | `90210` or `02108-1234` |
   | Anywhere | a street address with its city | `350 5th Ave, New York` or `111 Wellington St, Ottawa` |
   | Anywhere | a nearby intersection or landmark with its city | `Granville and Georgia, Vancouver` |

3. Save. There is no autofill or list to pick from: FlyBar looks the text up when it is saved.
4. Check what it found. Within a few seconds the front display shows the neighbourhood (for example **CENTRETOWN** or
   **NEAR SEATTLE**) between **SCANNING SKY** and the other lines, and the back display says **Near ...** with
   "Is that you?" for the first few minutes.
5. If the place is wrong, type a street address instead: ZIP codes cover a wide area and a few are placed oddly in
   the map data, while a street address is exact.

To go back to automatic, empty **Address or postal code** and save. What you type stays on your BUSY Bar; it is
looked up once, with Zippopotam.us for a US ZIP code and OpenStreetMap's free address services (Photon,
Nominatim) for anything else, and nothing else is sent.

## Settings

| Setting | What it does |
| --- | --- |
| Location | Auto (default) finds you from your internet connection; or pick a place on the map |
| Address or postal code | Optional. When filled in, it wins over Location |
| Show airline badge | On: the airline's badge at the left. Off: more room for the flight number and details |
| Sky background | The sky over you behind the front display, following the time of day (on by default). Off: plain black |
| Show the live weather in the sky | Clouds, rain, snow, fog and storms as they are outside (on by default). Off: a fair sky, and the weather is never looked up |
| Planes to show | All planes, airline flights only, or everything except small planes and helicopters |
| Show planes about to pass over | A plane heading your way shows up to 2 minutes early, with a countdown |
| Tag rare and military planes | A380s, 747s, freighters like the Dreamlifter, warbirds and military flights get a colored tag |
| Chime for rare planes and emergencies | A short chime from the bar's speaker, once a plane (off by default) |
| Chime volume | Soft, Medium or Loud; the BUSY Bar's own volume applies on top |
| No chime at night, from, until | No chime between these times (on by default, 22:00 to 08:00); the screen stays as it is |
| Blink the light when a new plane arrives | The status light flashes once in the airline's color (gold for rare, red for an emergency) |
| Quiet hours, start, end | No blinking or chime and a dimmed screen during these hours (off by default; 23:00 to 07:00) |
| Overhead radius | How close a plane must be to count as overhead (4 nautical miles by default) |
| Highest altitude to show | Hide planes cruising high above, e.g. 20000 to see only arrivals and departures |
| Metric units | Metres, km/h and km instead of feet, knots and nautical miles |

## Using it

- It stays on the plane over you until that plane has passed, then shows the next one; with none overhead it shows
  the FlyBar title card, **SCANNING SKY**, now and then with the last plane and how many passed today.
- While nothing is overhead, a plane on its way shows early with a countdown (**OVER 0:45**); then it stays on screen
  as it flies over.
- **LOOK NE HIGH**, **LOOK SW LOW** or **LOOK UP**: which way to look, and how high in the sky.
- Low planes near an airport say **LANDING YYZ** or **DEPARTED YYZ**.
- Emergencies (squawk 7700 and the like) are always tagged in red; rare and military planes in gold and green.
- The marks on the right edge show the planes nearby (up to 5); amber ones are still on their way.
- The back display has a radar: you are the cross in the middle, the dotted ring is the overhead radius, and every
  plane nearby is a dot with a faint trail; the plane shown is the big one, with a line where it is heading, and the
  airport it is flying to or from is a square. Next to it: the airline, route, aircraft, and in turn where to look,
  the altitude, speed and distance.
- When the sky is quiet it shows the last plane that flew over and how many passed today; the back display shows
  today's highlights: the farthest trip, the biggest plane and the busiest airline.
- Each airline gets a badge in its livery colors with letters you can read at a glance (AC for Air Canada, WJ for WestJet, SW for Southwest, UPS), about 55 of them in
  their own colors; regional flights show the airline they fly for (Jazz as Air Canada, Envoy as American; Republic
  and SkyWest by the hub they fly to or from). Every other airline gets a badge in a color of its own.
- Behind the front display is the sky over you, as if you looked up from your window toward the sun's side of the
  sky. Its colors follow the real sun (night, dawn, golden hour, day, sunset, dusk), the sun and the moon stand
  where they really are (the moon in today's phase), and stars come out on clear nights, with a shooting star now
  and then. With the live weather on, the clouds are as thick as the real cloud cover and drift with the wind, and
  rain, drizzle, snow, fog and thunderstorms show when they happen. Along the bottom is a row of rooftops: windows
  light up in the evening and snow settles on the roofs. The plane on the screen crosses the sky as it really flies
  over you: high planes draw a contrail that fades and spreads out, and at night it blinks its lights.
- Wheel: look at another plane nearby (for 30 seconds). OK: next line of info. Start: refresh now. Back: quit.

## Where the data comes from

All free and without an account or key: live positions from [adsb.fi](https://adsb.fi) (every 15 s), routes from
[adsbdb](https://www.adsbdb.com), automatic location from [ipwho.is](https://ipwho.is) (ipapi.co as a backup),
US ZIP codes from [Zippopotam.us](https://zippopotam.us), other addresses and postal codes from
[Photon](https://photon.komoot.io) (OpenStreetMap; Nominatim as a backup), the weather for the sky from
[Open-Meteo](https://open-meteo.com) (every 15 minutes). The sun, the moon and the sky's colors are worked out on
the bar from the time and your location. Routes are looked up by flight number and are sometimes out of date;
FlyBar turns a route around when the plane is clearly flying it the other way. The badges show
airline colors and codes only, no airline's logo or mark.

## Privacy

FlyBar has no account, no server of its own and no analytics. Everything stays on your BUSY Bar, except these
requests, all over HTTPS:

- **adsb.fi** is asked for the planes around your area, rounded to about a kilometre: never your exact spot. The
  distance and direction to each plane are worked out on the bar from the exact location.
- **ipwho.is** (or ipapi.co) sees your internet address once, when the location is automatic, to find your city.
- **Zippopotam.us** (a US ZIP code) or **Photon** (or Nominatim; anything else) gets the address or postal code you
  type in settings, once, to find where it is.
- **Open-Meteo** is asked for the weather in your area, rounded to about a kilometre, every 15 minutes while the
  sky background and its live weather are on. Turn off **Show the live weather in the sky** and it is never asked.
- **adsbdb** is asked about flight numbers (ACA603), not about you.

Your settings and today's highlights are kept on the bar only.

## Why a plane looks different on other flight trackers

- **Location:** automatic location comes from your internet provider and can be a few kilometres off. Fill in your
  postal code in settings so "overhead" means over your house.
- **Different feeds:** adsb.fi shows every plane its receivers hear, including private jets and charters that some
  trackers hide on request, and shows callsigns (ACA603, HRT510) where others show flight numbers (AC603).
- **To look one up:** the back display shows the registration (C-FLMS, N655DL); search for it, or find the plane at
  https://globe.adsb.fi, which shows the same data FlyBar uses.

## Controls

| Control | What it does |
| --- | --- |
| Wheel turn | Look at another plane nearby (for 30 seconds) |
| Wheel press | Next line of information |
| Start | Look for planes again now |
| Back | Quit |

## Developing

FlyBar is written in TypeScript for the BUSY Bar's JavaScript runtime. `src/main.ts` is the app; `src/airlines.ts`,
`src/aircraft.ts` and `src/logos.ts` hold the airline colors and names, aircraft names and the regional brands.

```sh
npm install
npm run build         # builds dist/app.endlesspc.flybar.tgz
npm run app:install   # installs it on a BUSY Bar connected over USB
npm run app:run       # starts it
npm run typecheck
```

- **Airline badges** are listed in `tools/draw-logos.mjs` (code and livery colors), which writes smooth-edged 16x16
  PNGs to `src/images/logo_XXX.png` and the codes to `src/logo-list.ts`. After changing one, run
  `node tools/draw-logos.mjs` (`--sheet` also writes an enlarged `logo-sheet.png` of them all, next to the project
  folder).
- **The chime** is made by `tools/make-chime.mjs`, which writes `src/sounds/chime_soft.snd`, `chime_medium.snd` and
  `chime_loud.snd`: raw 16-bit little-endian mono samples at 44.1 kHz, as the BUSY Bar's own sound converter makes them.
