# FlyBar

The planes flying over you right now, on your BUSY Bar: the airline, where the flight is from and going to,
how far along its trip it is, the aircraft, and whether it is climbing or coming down.

## Setup

Install it and open it. That's all: FlyBar finds your location from your internet connection.

If the planes it shows aren't the ones over your house, open FlyBar's settings (on the BUSY Bar: APPS, FlyBar, Setup;
or the BUSY Bar's web page) and fill in **Address or postal code**, e.g. `90210` or `10 Downing St, London`.

| Setting | What it does |
| --- | --- |
| Location | Auto (default) finds you from your internet connection; or pick a place on the map |
| Address or postal code | Optional. When filled in, it wins over Location |
| Show airline badge | On: the airline's badge at the left. Off: more room for the flight number and details |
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
- Each airline gets a badge in its livery colors with its two-letter code (AC, DL, UA, 5X), about 55 of them in
  their own colors; regional flights show the airline they fly for (Jazz as Air Canada, Envoy as American; Republic
  and SkyWest by the hub they fly to or from). Every other airline gets a badge in a color of its own.
- Wheel: look at another plane nearby (for 30 seconds). OK: next line of info. Start: refresh now. Back: quit.

## Where the data comes from

All free and without an account or key: live positions from [adsb.fi](https://adsb.fi) (every 15 s), routes from
[adsbdb](https://www.adsbdb.com), automatic location from [ipwho.is](https://ipwho.is) (ipapi.co as a backup),
addresses from [Photon](https://photon.komoot.io) (OpenStreetMap; Nominatim as a backup). Routes are looked up by flight number and are sometimes out of date;
FlyBar turns a route around when the plane is clearly flying it the other way. The badges show
airline colors and codes only, no airline's logo or mark.

## Privacy

FlyBar has no account, no server of its own and no analytics. Everything stays on your BUSY Bar, except these
requests, all over HTTPS:

- **adsb.fi** is asked for the planes around your area, rounded to about a kilometre: never your exact spot. The
  distance and direction to each plane are worked out on the bar from the exact location.
- **ipwho.is** (or ipapi.co) sees your internet address once, when the location is automatic, to find your city.
- **Photon** (or Nominatim) gets the address or postal code you type in settings, once, to find where it is.
- **adsbdb** is asked about flight numbers (ACA603), not about you.

Your settings and today's highlights are kept on the bar only.

## Why a plane is not on Flightradar24

- **Location:** automatic location comes from your internet provider and can be a few kilometres off. Fill in your
  postal code in settings so "overhead" means over your house.
- **Different feeds:** adsb.fi shows every plane its receivers hear, including private jets and charters that
  Flightradar24 hides on request, and shows callsigns (ACA603, HRT510) where Flightradar24 shows flight numbers (AC603).
- **To look one up:** the back display shows the registration (C-FLMS, N655DL); search it on Flightradar24, or find the
  plane at https://globe.adsb.fi, which shows the same data FlyBar uses.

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
